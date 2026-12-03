import type { FileKind } from '../../../src/shared/files';
import { SCAN_COL_COUNT } from '../sheet/schema';
import type { QueueEntry, ScannedFile } from './types';

export const SCAN_ROW_FILE = 'F';
export const SCAN_ROW_QUEUE = 'Q';

function padRow(cells: string[]): string[] {
  if (cells.length >= SCAN_COL_COUNT) {
    return cells.slice(0, SCAN_COL_COUNT);
  }
  return [...cells, ...new Array<string>(SCAN_COL_COUNT - cells.length).fill('')];
}

/**
 * Serializes newly scanned file rows ('F') followed by remaining queue rows ('Q')
 * into a single rectangular matrix (SCAN_COL_COUNT wide) for one atomic setValues() call.
 */
export function serializeScanBatch(
  files: readonly ScannedFile[],
  queue: readonly QueueEntry[],
): string[][] {
  const rows: string[][] = [];
  for (const f of files) {
    rows.push(
      padRow([
        SCAN_ROW_FILE,
        f.id,
        f.name,
        f.kind,
        f.folder,
        f.autoTags,
        String(f.sizeBytes),
        f.md5,
        f.modifiedTime,
      ]),
    );
  }
  for (const q of queue) {
    rows.push(padRow([SCAN_ROW_QUEUE, q.folderId, q.folderPath, q.pageToken]));
  }
  return rows;
}

/**
 * Checks whether the first row at `fileRowCount + 1` in `_scan` is a valid resume boundary
 * (either empty/missing when queue is empty, or marked 'Q').
 * If it is 'F' or anything else, `_scan` is considered inconsistent with SYNC_STATE.
 */
export function isValidScanBoundary(firstTailRow: readonly unknown[] | undefined): boolean {
  if (!firstTailRow || firstTailRow.length === 0) {
    return true;
  }
  const tag = String(firstTailRow[0] ?? '').trim();
  return tag === '' || tag === SCAN_ROW_QUEUE;
}

export function deserializeQueueRows(rows: readonly (readonly unknown[])[]): QueueEntry[] {
  const queue: QueueEntry[] = [];
  for (const row of rows) {
    const tag = String(row[0] ?? '').trim();
    if (tag !== SCAN_ROW_QUEUE) {
      continue;
    }
    const folderId = String(row[1] ?? '').trim();
    if (!folderId) {
      continue;
    }
    queue.push({
      folderId,
      folderPath: String(row[2] ?? ''),
      pageToken: String(row[3] ?? ''),
    });
  }
  return queue;
}

export function deserializeScanFiles(rows: readonly (readonly unknown[])[]): ScannedFile[] {
  const files: ScannedFile[] = [];
  for (const row of rows) {
    const tag = String(row[0] ?? '').trim();
    if (tag !== SCAN_ROW_FILE) {
      continue;
    }
    const id = String(row[1] ?? '').trim();
    if (!id) {
      continue;
    }
    const sizeNum = Number(row[6] ?? 0);
    files.push({
      id,
      name: String(row[2] ?? ''),
      kind: (String(row[3] ?? 'other') as FileKind) || 'other',
      folder: String(row[4] ?? ''),
      autoTags: String(row[5] ?? ''),
      sizeBytes: Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : 0,
      md5: String(row[7] ?? ''),
      modifiedTime: String(row[8] ?? ''),
    });
  }
  return files;
}
