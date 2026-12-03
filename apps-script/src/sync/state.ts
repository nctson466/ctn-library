import type { SyncState } from './types';

export const SYNC_STATE_PROPERTY = 'SYNC_STATE';

export const STALE_SYNC_MS = 6 * 60 * 60 * 1000; // 6 hours
export const RUN_BUDGET_MS = 270_000; // 4.5 minutes
export const HARD_LIMIT_MS = 360_000; // 6 minutes
export const MERGE_RESERVE_MS = 120_000; // 2 minutes reserved for merge phase
export const MAX_TRANSIENT_ERRORS = 3;
export const RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000];

export type StartDecision = 'fresh' | 'resume' | 'restartStale';

export class SyncConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncConfigError';
  }
}

/**
 * Decides whether a sync invocation should start fresh, resume an in-progress run,
 * or discard a stale run (> 6 hours old) and restart.
 */
export function decideStart(state: SyncState | null, nowMs: number): StartDecision {
  if (!state) {
    return 'fresh';
  }
  const ageMs = nowMs - state.startedAtMs;
  if (ageMs > STALE_SYNC_MS) {
    return 'restartStale';
  }
  return 'resume';
}

/**
 * Determines whether the merge phase should be deferred to a separate continueSync turn
 * because remaining time under the 6-minute Apps Script limit is below MERGE_RESERVE_MS.
 */
export function shouldDeferMerge(
  turnElapsedMs: number,
  hardLimitMs: number = HARD_LIMIT_MS,
  reserveMs: number = MERGE_RESERVE_MS,
): boolean {
  return hardLimitMs - turnElapsedMs < reserveMs;
}

/**
 * Classifies whether a transient turn-level error should schedule another continueSync
 * or abort the run after reaching MAX_TRANSIENT_ERRORS.
 */
export function classifyRetryOutcome(
  nextErrorCount: number,
  maxErrors: number = MAX_TRANSIENT_ERRORS,
): 'retry' | 'abort' {
  return nextErrorCount >= maxErrors ? 'abort' : 'retry';
}

const TRANSIENT_ERROR_RE =
  /rate\s*limit|userratelimitexceeded|ratelimitexceeded|quota|backenderror|internal\s*error|\b(429|500|503)\b/i;

const CONFIG_PERMISSION_ERROR_RE =
  /\b(403|404)\b|file not found|not found|insufficient permission|access denied/i;

/**
 * Returns true for known transient Drive API errors (rate limit, quota, 429/500/503,
 * backend/internal errors), even when the HTTP status code is 403.
 */
export function isTransientDriveError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return TRANSIENT_ERROR_RE.test(msg);
}

/**
 * Detects configuration/permission errors when verifying ROOT_FOLDER_ID.
 * Transient errors (such as 403 User rate limit exceeded) are explicitly excluded.
 */
export function isConfigOrPermissionError(err: unknown): boolean {
  if (err instanceof SyncConfigError) {
    return true;
  }
  if (isTransientDriveError(err)) {
    return false;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return CONFIG_PERMISSION_ERROR_RE.test(msg);
}

/**
 * Retries a synchronous operation with exponential backoff delays.
 * Only SyncConfigError bypasses retries; all other API/unknown errors are retried.
 */
export function withRetry<T>(
  operation: () => T,
  delaysMs: readonly number[] = RETRY_DELAYS_MS,
  sleepFn: (ms: number) => void = () => {},
): T {
  let lastError: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
    try {
      return operation();
    } catch (err) {
      if (err instanceof SyncConfigError) {
        throw err;
      }
      lastError = err;
      const delay = delaysMs[attempt];
      if (delay !== undefined) {
        sleepFn(delay);
      }
    }
  }
  throw lastError;
}

/**
 * Formats a Date or ISO timestamp in Asia/Ho_Chi_Minh (fixed UTC+7, no DST) as yyyy-MM-dd HH:mm.
 */
export function formatVietnamTime(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return typeof input === 'string' ? input : '';
  }
  const utcPlus7 = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = utcPlus7.getUTCFullYear();
  const mm = String(utcPlus7.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utcPlus7.getUTCDate()).padStart(2, '0');
  const hh = String(utcPlus7.getUTCHours()).padStart(2, '0');
  const min = String(utcPlus7.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}
