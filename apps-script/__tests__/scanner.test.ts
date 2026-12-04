import { describe, expect, it } from 'vitest';
import { CATALOG_HEADERS } from '../src/sheet/schema';
import { mergeCatalog } from '../src/sync/merge';
import {
  deserializeQueueRows,
  deserializeScanFiles,
  serializeScanBatch,
} from '../src/sync/scan-sheet';
import { DRIVE_FOLDER_MIME, DRIVE_SHORTCUT_MIME, runScanStep } from '../src/sync/scanner';
import type { DriveItem, ListChildrenFn, QueueEntry, ScannedFile } from '../src/sync/types';

function createFakeDrive(
  tree: Record<string, DriveItem[]>,
  pageSize: number = 1000,
): ListChildrenFn {
  return (folderId: string, pageToken?: string) => {
    const items = tree[folderId] ?? [];
    const offset = pageToken ? Number(pageToken) : 0;
    const slice = items.slice(offset, offset + pageSize);
    const nextOffset = offset + pageSize;
    return {
      files: slice,
      nextPageToken: nextOffset < items.length ? String(nextOffset) : undefined,
    };
  };
}

describe('scanner', () => {
  it('derives folder paths and autoTags matching brief-d-test-cases, skips ignored/shortcuts, and keeps Google Docs', () => {
    const tree: Record<string, DriveItem[]> = {
      root: [
        { id: 'd1', name: '00. Common', mimeType: DRIVE_FOLDER_MIME },
        { id: 'd2', name: '02. Nhạc SP - CTN', mimeType: DRIVE_FOLDER_MIME },
        { id: 'ign1', name: 'Thumbs.db', mimeType: 'application/octet-stream' },
        { id: 'sc1', name: 'Link to folder', mimeType: DRIVE_SHORTCUT_MIME },
        {
          id: 'gdoc1',
          name: 'Kế hoạch tu tập',
          mimeType: 'application/vnd.google-apps.document',
          modifiedTime: '2026-05-24T01:30:00.000Z',
        },
      ],
      d1: [
        { id: 'd1a', name: '6 NhacDangHoa', mimeType: DRIVE_FOLDER_MIME },
        { id: 'ign2', name: 'abc.mp3.ctn-partial', mimeType: 'audio/mpeg' },
      ],
      d1a: [
        {
          id: 'f1',
          name: '01. DÂNG HOA 2026.mp3',
          mimeType: 'audio/mpeg',
          size: '3145728',
          md5Checksum: 'md5-f1',
          modifiedTime: '2026-05-24T02:00:00.000Z',
        },
      ],
      d2: [{ id: 'd2a', name: '03. Nhạc Chờ', mimeType: DRIVE_FOLDER_MIME }],
      d2a: [
        {
          id: 'f2',
          name: 'Bat dau Once Upon A Time.wav',
          mimeType: 'audio/wav',
          size: '1048576',
          md5Checksum: 'md5-f2',
        },
      ],
    };

    const result = runScanStep(
      [{ folderId: 'root', folderPath: '', pageToken: '' }],
      createFakeDrive(tree),
      () => false,
    );

    expect(result.done).toBe(true);
    expect(result.foldersScannedDelta).toBe(5);
    expect(result.collectedFiles).toEqual([
      {
        id: 'gdoc1',
        name: 'Kế hoạch tu tập',
        kind: 'doc',
        folder: '',
        autoTags: '',
        sizeBytes: 0,
        md5: '',
        modifiedTime: '2026-05-24 08:30',
        parentFolderId: 'root',
      },
      {
        id: 'f1',
        name: '01. DÂNG HOA 2026.mp3',
        kind: 'audio',
        folder: '00. Common/6 NhacDangHoa',
        autoTags: 'Common, NhacDangHoa',
        sizeBytes: 3145728,
        md5: 'md5-f1',
        modifiedTime: '2026-05-24 09:00',
        parentFolderId: 'd1a',
      },
      {
        id: 'f2',
        name: 'Bat dau Once Upon A Time.wav',
        kind: 'audio',
        folder: '02. Nhạc SP - CTN/03. Nhạc Chờ',
        autoTags: 'Nhạc SP - CTN, Nhạc Chờ',
        sizeBytes: 1048576,
        md5: 'md5-f2',
        modifiedTime: '',
        parentFolderId: 'd2a',
      },
    ]);
  });

  it('produces identical results for 20,000 fake files across random multi-turn checkpoints vs single pass', () => {
    const TOTAL_FILES = 20_000;
    const NUM_FOLDERS = 40;
    const FILES_PER_FOLDER = TOTAL_FILES / NUM_FOLDERS; // 500 files/folder

    const tree: Record<string, DriveItem[]> = { root: [] };
    for (let d = 0; d < NUM_FOLDERS; d++) {
      const folderId = `dir-${d}`;
      tree.root!.push({
        id: folderId,
        name: `${String(d + 1).padStart(2, '0')}. Thư mục ${d + 1}`,
        mimeType: DRIVE_FOLDER_MIME,
      });
      const children: DriveItem[] = [];
      for (let f = 0; f < FILES_PER_FOLDER; f++) {
        const globalIdx = d * FILES_PER_FOLDER + f;
        children.push({
          id: `file-${globalIdx}`,
          name: `Bai ${globalIdx}.mp3`,
          mimeType: 'audio/mpeg',
          size: String(100_000 + (globalIdx % 5000)),
          md5Checksum: `md5_${globalIdx}`,
          modifiedTime: '2026-05-24T01:00:00.000Z',
        });
      }
      tree[folderId] = children;
    }

    // Use pageSize=250 so each folder requires 2 API pages (tests mid-folder pagination checkpoints too)
    const listChildren = createFakeDrive(tree, 250);

    // 1. Single uninterrupted pass
    const singlePass = runScanStep(
      [{ folderId: 'root', folderPath: '', pageToken: '' }],
      listChildren,
      () => false,
    );
    expect(singlePass.done).toBe(true);
    expect(singlePass.collectedFiles).toHaveLength(TOTAL_FILES);

    // 2. Multi-turn checkpointed pass with deterministic pseudo-random cuts (1..5 pages per turn)
    //    and full _scan serialization/deserialization round-trip on every turn.
    let seed = 42;
    const nextPagesBudget = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed % 5) + 1;
    };

    const scanSheetRows: string[][] = [];
    let fileRowCount = 0;
    let queue: QueueEntry[] = [{ folderId: 'root', folderPath: '', pageToken: '' }];
    let turns = 0;

    while (queue.length > 0) {
      turns++;
      const maxPagesThisTurn = nextPagesBudget();
      let pagesCalled = 0;

      const countingList: ListChildrenFn = (folderId, pageToken) => {
        pagesCalled++;
        return listChildren(folderId, pageToken);
      };

      const step = runScanStep(queue, countingList, () => pagesCalled >= maxPagesThisTurn);
      const batch = serializeScanBatch(step.collectedFiles, step.remainingQueue);

      // Write batch starting at fileRowCount (overwriting old tail) and trim excess
      scanSheetRows.splice(fileRowCount, scanSheetRows.length - fileRowCount, ...batch);
      fileRowCount += step.collectedFiles.length;

      // Read queue back from _scan tail for the next turn
      const tailRows = scanSheetRows.slice(fileRowCount);
      queue = deserializeQueueRows(tailRows);
    }

    expect(turns).toBeGreaterThan(10);
    expect(fileRowCount).toBe(TOTAL_FILES);

    const checkpointedFiles: ScannedFile[] = deserializeScanFiles(
      scanSheetRows.slice(0, fileRowCount),
    );
    expect(checkpointedFiles).toEqual(singlePass.collectedFiles);

    // Also verify mergeCatalog produces identical appended rows
    const mergeOpts = {
      scanTimeStr: '2026-12-03 12:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    };
    const mergedSingle = mergeCatalog(CATALOG_HEADERS, [], singlePass.collectedFiles, mergeOpts);
    const mergedCheckpointed = mergeCatalog(CATALOG_HEADERS, [], checkpointedFiles, mergeOpts);
    expect(mergedCheckpointed.stats).toEqual(mergedSingle.stats);
    expect(mergedCheckpointed.appendedRows).toEqual(mergedSingle.appendedRows);
  });
});
