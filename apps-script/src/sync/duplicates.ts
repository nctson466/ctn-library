import { toSheetText } from '../sheet/schema';
import { buildDriveViewLink, bytesToMB } from './merge';
import type { CellValue, DuplicateGroupRow, ScannedFile } from './types';

/**
 * Groups active files by (md5 + sizeBytes), keeps groups with >= 2 copies,
 * and sorts by wasted storage (descending), then file name (ascending).
 */
export function buildDuplicateRows(files: readonly ScannedFile[]): DuplicateGroupRow[] {
  const groups = new Map<string, ScannedFile[]>();

  for (const file of files) {
    if (!file.md5 || file.sizeBytes <= 0) {
      continue;
    }
    const key = `${file.md5}:${file.sizeBytes}`;
    const list = groups.get(key);
    if (list) {
      list.push(file);
    } else {
      groups.set(key, [file]);
    }
  }

  const duplicateGroups: Array<{ wastedBytes: number; files: ScannedFile[] }> = [];
  for (const groupFiles of groups.values()) {
    if (groupFiles.length < 2) {
      continue;
    }
    const sizeBytes = groupFiles[0]?.sizeBytes ?? 0;
    const wastedBytes = (groupFiles.length - 1) * sizeBytes;
    groupFiles.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
    duplicateGroups.push({ wastedBytes, files: groupFiles });
  }

  duplicateGroups.sort((a, b) => {
    if (b.wastedBytes !== a.wastedBytes) {
      return b.wastedBytes - a.wastedBytes;
    }
    const nameA = a.files[0]?.name ?? '';
    const nameB = b.files[0]?.name ?? '';
    return nameA.localeCompare(nameB);
  });

  const rows: DuplicateGroupRow[] = [];
  for (const group of duplicateGroups) {
    const count = group.files.length;
    const first = group.files[0]!;
    const sizeMBVal = bytesToMB(first.sizeBytes);
    const sizeMB = typeof sizeMBVal === 'number' ? sizeMBVal : 0;
    const wastedMB = Number((group.wastedBytes / (1024 * 1024)).toFixed(2));

    for (const file of group.files) {
      rows.push({
        md5: file.md5,
        sizeMB,
        count,
        wastedMB,
        id: file.id,
        name: file.name,
        folder: file.folder,
        link: buildDriveViewLink(file.id),
      });
    }
  }

  return rows;
}

export function duplicateRowsToSheetValues(rows: readonly DuplicateGroupRow[]): CellValue[][] {
  return rows.map((r) => [
    toSheetText(r.md5),
    r.sizeMB,
    r.count,
    r.wastedMB,
    toSheetText(r.id),
    toSheetText(r.name),
    toSheetText(r.folder),
    toSheetText(r.link),
  ]);
}
