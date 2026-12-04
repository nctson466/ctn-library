import { normalize } from '../../../src/shared/normalize';
import { toSheetText } from '../sheet/schema';
import { buildDriveViewLink, bytesToMB } from './merge';
import type { CellValue, DuplicateGroupRow, ScannedFile } from './types';

export const DUPLICATE_EVEN_BG = '#f5f1e8';
export const DUPLICATE_ODD_BG = '#ffffff';

const TEMP_FOLDER_KEYS = new Set(['cu', 'tam', 'backup', 'old', 'nhap']);
const COPY_SUFFIX_RE = /\(\d+\)(\.[^.]+)?$|(\bcopy\b|bản sao)/i;

export function buildDriveFolderLink(folderId?: string): string {
  if (!folderId || !folderId.trim()) {
    return '';
  }
  return `https://drive.google.com/drive/folders/${folderId.trim()}`;
}

/**
 * Generates a human-friendly review hint for duplicate candidates (e.g. inside Cũ/New folder
 * or bearing a "(1)" / "Copy" filename suffix). Never modifies or deletes files.
 */
export function suggestDuplicateHint(file: ScannedFile): string {
  const segments = file.folder.split(/[\\/]+/).filter(Boolean);
  for (const seg of segments) {
    const norm = normalize(seg);
    if (TEMP_FOLDER_KEYS.has(norm) || /^new folder( \d+)?$/.test(norm)) {
      return 'Nằm trong thư mục Cũ / tạm';
    }
  }
  if (COPY_SUFFIX_RE.test(file.name)) {
    return 'Tên có dấu hiệu bản sao';
  }
  return '';
}

/**
 * Groups active files by (md5 + sizeBytes), keeps groups with >= 2 copies,
 * assigns sequential group codes (#1, #2...), review hints, and folder links,
 * sorted by wasted storage (descending), then file name (ascending).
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
  duplicateGroups.forEach((group, idx) => {
    const groupIndex = idx + 1;
    const groupCode = `#${groupIndex}`;
    const count = group.files.length;
    const first = group.files[0]!;
    const sizeMBVal = bytesToMB(first.sizeBytes);
    const sizeMB = typeof sizeMBVal === 'number' ? sizeMBVal : 0;
    const wastedMB = Number((group.wastedBytes / (1024 * 1024)).toFixed(2));

    for (const file of group.files) {
      rows.push({
        groupIndex,
        groupCode,
        md5: file.md5,
        sizeMB,
        count,
        wastedMB,
        hint: suggestDuplicateHint(file),
        id: file.id,
        name: file.name,
        folder: file.folder,
        link: buildDriveViewLink(file.id),
        folderLink: buildDriveFolderLink(file.parentFolderId),
      });
    }
  });

  return rows;
}

export function duplicateRowsToSheetValues(rows: readonly DuplicateGroupRow[]): CellValue[][] {
  return rows.map((r) => [
    toSheetText(r.groupCode),
    toSheetText(r.md5),
    r.sizeMB,
    r.count,
    r.wastedMB,
    toSheetText(r.hint),
    toSheetText(r.id),
    toSheetText(r.name),
    toSheetText(r.folder),
    toSheetText(r.link),
    toSheetText(r.folderLink),
  ]);
}

/**
 * Builds a row-by-column background color matrix alternating by duplicate groupIndex
 * so adjacent duplicate groups are immediately distinguishable on the Sheet.
 */
export function buildDuplicateBackgrounds(
  rows: readonly DuplicateGroupRow[],
  colCount: number,
): string[][] {
  return rows.map((r) => {
    const color = r.groupIndex % 2 === 0 ? DUPLICATE_EVEN_BG : DUPLICATE_ODD_BG;
    return new Array<string>(colCount).fill(color);
  });
}
