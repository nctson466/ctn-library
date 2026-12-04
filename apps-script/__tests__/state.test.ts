import { describe, expect, it } from 'vitest';
import {
  SCAN_ROW_FILE,
  SCAN_ROW_QUEUE,
  deserializeQueueRows,
  deserializeScanFiles,
  isValidScanBoundary,
  serializeScanBatch,
} from '../src/sync/scan-sheet';
import {
  FULL_SCAN_MAX_INTERVAL_MS,
  STALE_SYNC_MS,
  SyncConfigError,
  canAttemptIncrementalCheck,
  classifyRetryOutcome,
  decideStart,
  formatVietnamTime,
  isConfigOrPermissionError,
  isTransientDriveError,
  shouldDeferMerge,
  shouldSkipFullScan,
  withRetry,
} from '../src/sync/state';
import type { SyncState } from '../src/sync/types';

function makeState(overrides: Partial<SyncState> = {}): SyncState {
  return {
    runId: 'run_1',
    startedAtMs: 1_000_000,
    startedAtStr: '2026-12-03 10:00',
    updatedAtMs: 1_000_000,
    phase: 'scan',
    confirmMassDelete: false,
    foldersScanned: 5,
    fileRowCount: 100,
    errorCount: 0,
    elapsedMs: 10_000,
    turns: 1,
    ...overrides,
  };
}

describe('sync state & resilience logic', () => {
  describe('decideStart', () => {
    it('starts fresh when no previous state exists', () => {
      expect(decideStart(null, 2_000_000)).toBe('fresh');
    });

    it('resumes when in-progress state is within 6 hours', () => {
      const state = makeState({ startedAtMs: 1_000_000 });
      expect(decideStart(state, 1_000_000 + STALE_SYNC_MS - 1000)).toBe('resume');
      expect(decideStart(state, 1_000_000 + STALE_SYNC_MS)).toBe('resume');
    });

    it('restarts stale run when older than 6 hours', () => {
      const state = makeState({ startedAtMs: 1_000_000 });
      expect(decideStart(state, 1_000_000 + STALE_SYNC_MS + 1)).toBe('restartStale');
    });
  });

  describe('canAttemptIncrementalCheck & shouldSkipFullScan', () => {
    const baseParams = {
      isScheduledTrigger: true,
      confirmMassDelete: false,
      isContinuation: false,
      existingState: null,
      savedChangeToken: 'tok_123',
      lastFullScanMs: 10_000_000,
      nowMs: 10_000_000 + 3_600_000, // 1 hour later
    };

    it('allows incremental Drive.Changes check ONLY on scheduled triggers within 24h when idle', () => {
      expect(canAttemptIncrementalCheck(baseParams)).toBe(true);
      expect(canAttemptIncrementalCheck({ ...baseParams, isScheduledTrigger: false })).toBe(false);
      expect(canAttemptIncrementalCheck({ ...baseParams, confirmMassDelete: true })).toBe(false);
      expect(canAttemptIncrementalCheck({ ...baseParams, isContinuation: true })).toBe(false);
      expect(canAttemptIncrementalCheck({ ...baseParams, existingState: makeState() })).toBe(false);
      expect(canAttemptIncrementalCheck({ ...baseParams, savedChangeToken: '' })).toBe(false);
      expect(
        canAttemptIncrementalCheck({
          ...baseParams,
          nowMs: baseParams.lastFullScanMs + FULL_SCAN_MAX_INTERVAL_MS,
        }),
      ).toBe(false);
    });

    it('skips full BFS scan only when Drive.Changes confirms zero changes', () => {
      expect(shouldSkipFullScan({ hasChanges: false, nextToken: 'tok_124' })).toBe(true);
      expect(shouldSkipFullScan({ hasChanges: true, nextToken: 'tok_125' })).toBe(false);
      expect(shouldSkipFullScan(null)).toBe(false);
    });
  });

  describe('shouldDeferMerge', () => {
    it('defers merge when less than 120s remain before the 6-minute limit', () => {
      expect(shouldDeferMerge(250_000)).toBe(true);
      expect(shouldDeferMerge(240_001)).toBe(true);
    });

    it('runs merge in the same turn when at least 120s remain', () => {
      expect(shouldDeferMerge(240_000)).toBe(false);
      expect(shouldDeferMerge(60_000)).toBe(false);
    });
  });

  describe('withRetry & classifyRetryOutcome', () => {
    it('retries transient errors with 1s, 2s, 4s backoff and succeeds on attempt 3', () => {
      const sleeps: number[] = [];
      let attempts = 0;
      const value = withRetry(
        () => {
          attempts++;
          if (attempts < 3) {
            throw new Error('503 Service Unavailable');
          }
          return 'ok';
        },
        [1000, 2000, 4000],
        (ms) => sleeps.push(ms),
      );
      expect(value).toBe('ok');
      expect(attempts).toBe(3);
      expect(sleeps).toEqual([1000, 2000]);
    });

    it('retries 403 User rate limit exceeded and treats rate/quota/5xx as transient', () => {
      const rateLimitErr = new Error(
        'API call to drive.files.list failed with error: 403 User rate limit exceeded',
      );
      expect(isTransientDriveError(rateLimitErr)).toBe(true);
      expect(isConfigOrPermissionError(rateLimitErr)).toBe(false);

      expect(isTransientDriveError(new Error('403 rateLimitExceeded'))).toBe(true);
      expect(isTransientDriveError(new Error('403 userRateLimitExceeded'))).toBe(true);
      expect(isTransientDriveError(new Error('Quota exceeded'))).toBe(true);
      expect(isTransientDriveError(new Error('500 backendError'))).toBe(true);
      expect(isTransientDriveError(new Error('Internal error encountered'))).toBe(true);
      expect(isTransientDriveError(new Error('429 Too Many Requests'))).toBe(true);
    });

    it('fails fast without retrying on SyncConfigError', () => {
      const sleeps: number[] = [];
      expect(() =>
        withRetry(
          () => {
            throw new SyncConfigError('Missing ROOT_FOLDER_ID');
          },
          [1000, 2000, 4000],
          (ms) => sleeps.push(ms),
        ),
      ).toThrow(SyncConfigError);
      expect(sleeps).toEqual([]);
    });

    it('retries unknown errors and non-config API errors up to all configured delays', () => {
      const sleeps: number[] = [];
      let attempts = 0;
      expect(() =>
        withRetry(
          () => {
            attempts++;
            throw new Error('Unexpected transient failure');
          },
          [1000, 2000, 4000],
          (ms) => sleeps.push(ms),
        ),
      ).toThrow('Unexpected transient failure');
      expect(attempts).toBe(4);
      expect(sleeps).toEqual([1000, 2000, 4000]);
    });

    it('classifies errorCount 1-2 as retry and >= 3 as abort', () => {
      expect(classifyRetryOutcome(1)).toBe('retry');
      expect(classifyRetryOutcome(2)).toBe('retry');
      expect(classifyRetryOutcome(3)).toBe('abort');
    });
  });

  describe('_scan serialization and boundary check', () => {
    it('serializes formula-prefixed names and parentFolderId safely into 10-col _scan and deserializes back', () => {
      const dangerousNames = ['=test.txt', '+84912345678', '- bài 1', '@abc'];
      const files = dangerousNames.map((name, idx) => ({
        id: `f${idx}`,
        name,
        kind: 'doc' as const,
        folder: '00. Common',
        autoTags: 'Common',
        sizeBytes: 1234,
        md5: '12345678901234567890123456789012',
        modifiedTime: '2026-12-03 10:00',
        parentFolderId: `parent_${idx}`,
      }));

      const batch = serializeScanBatch(files, [
        { folderId: 'dir2', folderPath: '- Thư mục', pageToken: 'tok_2' },
      ]);

      expect(batch).toHaveLength(5);
      expect(batch[0]).toHaveLength(10);
      expect(batch[4]).toHaveLength(10);
      expect(batch[0]?.[0]).toBe(SCAN_ROW_FILE);
      expect(batch[4]?.[0]).toBe(SCAN_ROW_QUEUE);

      expect(batch[0]?.[2]).toBe("'=test.txt");
      expect(batch[1]?.[2]).toBe("'+84912345678");
      expect(batch[2]?.[2]).toBe("'- bài 1");
      expect(batch[3]?.[2]).toBe("'@abc");
      expect(batch[4]?.[2]).toBe("'- Thư mục");

      expect(deserializeScanFiles(batch)).toEqual(files);
      expect(deserializeQueueRows(batch)).toEqual([
        { folderId: 'dir2', folderPath: '- Thư mục', pageToken: 'tok_2' },
      ]);
    });

    it('validates resume boundary row at fileRowCount + 1', () => {
      expect(isValidScanBoundary(undefined)).toBe(true);
      expect(isValidScanBoundary(['', '', ''])).toBe(true);
      expect(isValidScanBoundary(['Q', 'dir2', '01. Nhạc', ''])).toBe(true);
      expect(isValidScanBoundary(['F', 'f1', 'song.mp3'])).toBe(false);
    });
  });

  it('formats UTC ISO timestamps in Asia/Ho_Chi_Minh (UTC+7)', () => {
    expect(formatVietnamTime('2026-05-24T01:30:00.000Z')).toBe('2026-05-24 08:30');
  });
});
