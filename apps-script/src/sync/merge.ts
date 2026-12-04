import { ITEM_STATUS, MANUAL_TAG_HEADER, fromSheetText, toSheetText } from '../sheet/schema';
import { formatVietnamTime } from './state';
import type { CellValue, MergeOptions, MergeResult, MergeStats, ScannedFile } from './types';

export function buildDriveViewLink(fileId: string): string {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

export function bytesToMB(sizeBytes: number): number | '' {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return '';
  }
  return Number((sizeBytes / (1024 * 1024)).toFixed(2));
}

export function isCatalogUnchanged(stats: MergeStats): boolean {
  return (
    stats.added === 0 && stats.updated === 0 && stats.markedDeleted === 0 && stats.restored === 0
  );
}

export interface SplitColumnsInfo {
  manualTagColIndex: number;
  leftCount: number;
  rightStartColIndex: number;
  rightCount: number;
}

/**
 * Splits catalog columns into a left block (before "Tag thêm") and a right block
 * (after "Tag thêm") by matching the header name in row 1.
 */
export function splitCatalogColumns(
  headers: readonly string[],
  manualTagHeader: string = MANUAL_TAG_HEADER,
): SplitColumnsInfo {
  const idx = headers.findIndex((h) => String(h ?? '').trim() === manualTagHeader);
  if (idx < 0) {
    throw new Error(`Không tìm thấy cột "${manualTagHeader}" trên tab Danh mục.`);
  }
  return {
    manualTagColIndex: idx,
    leftCount: idx,
    rightStartColIndex: idx + 1,
    rightCount: headers.length - idx - 1,
  };
}

function buildManagedFieldMap(
  file: ScannedFile,
  status: string,
  scanTimeStr: string,
): Record<string, CellValue> {
  return {
    'Drive ID': toSheetText(file.id),
    Tên: toSheetText(file.name),
    Loại: toSheetText(file.kind),
    'Thư mục': toSheetText(file.folder),
    'Tag tự động': toSheetText(file.autoTags),
    'Kích thước (MB)': bytesToMB(file.sizeBytes),
    MD5: toSheetText(file.md5),
    'Sửa lần cuối': toSheetText(file.modifiedTime),
    'Trạng thái': toSheetText(status),
    'Lần quét': toSheetText(scanTimeStr),
    Link: toSheetText(buildDriveViewLink(file.id)),
  };
}

const COMPARE_HEADERS = [
  'Tên',
  'Loại',
  'Thư mục',
  'Tag tự động',
  'Kích thước (MB)',
  'MD5',
  'Sửa lần cuối',
  'Trạng thái',
] as const;

const DATE_HEADERS = new Set<string>(['Sửa lần cuối', 'Lần quét']);
const VN_DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

/**
 * Converts a cell read from Google Sheets into a clean CellValue:
 * - Date objects (e.g. from previously unformatted timestamp cells) -> yyyy-MM-dd HH:mm (UTC+7)
 * - Previously corrupted JS Date.toString() strings in date columns -> yyyy-MM-dd HH:mm (UTC+7)
 * - Formula-prefixed strings -> escaped via toSheetText() when written back
 */
export function coerceExistingCell(value: unknown, header: string): CellValue {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  if (value instanceof Date) {
    return formatVietnamTime(value);
  }
  if (typeof value === 'number') {
    return value;
  }
  const str = fromSheetText(value);
  if (DATE_HEADERS.has(header) && str && !VN_DATETIME_RE.test(str.trim())) {
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
      return formatVietnamTime(parsed);
    }
  }
  return toSheetText(str);
}

/**
 * Normalizes a cell value for change detection so equivalent representations
 * (e.g. number 11.06 vs "11,06" vs "11.06", Date object vs "2026-12-03 15:22",
 * or "'=test.txt" vs "=test.txt") are not falsely counted as updates.
 */
export function normalizeCellForCompare(value: unknown, header: string): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  if (header === 'Kích thước (MB)') {
    const num = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.'));
    return Number.isFinite(num) ? String(Number(num.toFixed(2))) : String(value).trim();
  }
  if (DATE_HEADERS.has(header)) {
    if (value instanceof Date) {
      return formatVietnamTime(value);
    }
    const str = fromSheetText(value).trim();
    if (VN_DATETIME_RE.test(str)) {
      return str;
    }
    return str;
  }
  return fromSheetText(value).trim();
}

export function isMassDeleteTriggered(
  missingCount: number,
  previousActiveCount: number,
  thresholdPercent: number,
  thresholdCount: number,
  confirmMassDelete: boolean,
): boolean {
  if (confirmMassDelete || missingCount <= 0 || previousActiveCount <= 0) {
    return false;
  }
  if (missingCount > thresholdCount) {
    return true;
  }
  const percent = (missingCount / previousActiveCount) * 100;
  return percent > thresholdPercent;
}

function buildPathNameKey(folder: string, name: string): string {
  return `${folder.normalize('NFC').trim().toLowerCase()}\0${name.normalize('NFC').trim().toLowerCase()}`;
}

/**
 * Pure merge of scanned Drive files into existing Catalog rows.
 * - Keyed by "Drive ID"
 * - Existing rows are emitted as leftBlock + rightBlock, NEVER touching the "Tag thêm" column
 * - New files are appended at the end; if a new file replaces a missing/deleted file with the
 *   exact same (folder + name) or (MD5 + sizeMB) that had "Tag thêm", the manual tag is inherited
 * - Missing files are marked "Đã xóa" unless mass-delete safety threshold is exceeded
 * - Reappearing files are restored to "Đang có"
 */
export function mergeCatalog(
  headers: readonly string[],
  existingRows: readonly (readonly unknown[])[],
  scannedFiles: readonly ScannedFile[],
  options: MergeOptions,
): MergeResult {
  const trimmedHeaders = headers.map((h) => String(h ?? '').trim());
  const split = splitCatalogColumns(trimmedHeaders, MANUAL_TAG_HEADER);
  const idColIdx = trimmedHeaders.indexOf('Drive ID');
  const nameColIdx = trimmedHeaders.indexOf('Tên');
  const folderColIdx = trimmedHeaders.indexOf('Thư mục');
  const statusColIdx = trimmedHeaders.indexOf('Trạng thái');

  if (idColIdx < 0) {
    throw new Error('Không tìm thấy cột "Drive ID" trên tab Danh mục.');
  }

  // Deduplicate scanned files by Drive ID (last wins if Drive returned duplicates across pages)
  const scannedById = new Map<string, ScannedFile>();
  for (const file of scannedFiles) {
    scannedById.set(file.id, file);
  }

  let previousActiveCount = 0;
  let missingCount = 0;

  // Collect manual tags from missing/deleted rows keyed by exact (folder + name)
  // so re-uploading an updated version of a file in the same folder preserves "Tag thêm".
  const inheritByPathName = new Map<string, string>();

  for (const row of existingRows) {
    const id = fromSheetText(row[idColIdx]).trim();
    if (!id) {
      continue;
    }
    const status = statusColIdx >= 0 ? fromSheetText(row[statusColIdx]).trim() : ITEM_STATUS.ACTIVE;
    const isPresentOnDrive = scannedById.has(id);

    if (status !== ITEM_STATUS.DELETED) {
      previousActiveCount++;
      if (!isPresentOnDrive) {
        missingCount++;
      }
    }

    if (!isPresentOnDrive) {
      const manualTag = fromSheetText(row[split.manualTagColIndex]).trim();
      if (manualTag) {
        const prevName = nameColIdx >= 0 ? fromSheetText(row[nameColIdx]).trim() : '';
        const prevFolder = folderColIdx >= 0 ? fromSheetText(row[folderColIdx]).trim() : '';
        if (prevName) {
          inheritByPathName.set(buildPathNameKey(prevFolder, prevName), manualTag);
        }
      }
    }
  }

  const massDeleteBlocked = isMassDeleteTriggered(
    missingCount,
    previousActiveCount,
    options.deleteThresholdPercent,
    options.deleteThresholdCount,
    options.confirmMassDelete,
  );

  const percentMissing =
    previousActiveCount > 0 ? ((missingCount / previousActiveCount) * 100).toFixed(1) : '0.0';
  const warning = massDeleteBlocked
    ? `CHẶN XÓA HÀNG LOẠT: phát hiện ${missingCount}/${previousActiveCount} file (${percentMissing}%) không còn trên Drive (ngưỡng > ${options.deleteThresholdPercent}% hoặc > ${options.deleteThresholdCount} file). Đã giữ nguyên trạng thái "Đang có"; nếu đúng ý, hãy chạy menu "CTN → Đồng bộ và chấp nhận xóa hàng loạt".`
    : '';

  const seenExistingIds = new Set<string>();
  const leftBlock: CellValue[][] = [];
  const rightBlock: CellValue[][] = [];

  let updated = 0;
  let markedDeleted = 0;
  let restored = 0;

  for (const row of existingRows) {
    const id = fromSheetText(row[idColIdx]).trim();
    const currentRowCells: CellValue[] = trimmedHeaders.map((header, colIdx) =>
      coerceExistingCell(row[colIdx], header),
    );

    if (!id) {
      leftBlock.push(currentRowCells.slice(0, split.leftCount));
      rightBlock.push(currentRowCells.slice(split.rightStartColIndex));
      continue;
    }

    seenExistingIds.add(id);
    const scanned = scannedById.get(id);
    const prevStatus =
      statusColIdx >= 0 ? fromSheetText(row[statusColIdx]).trim() : ITEM_STATUS.ACTIVE;

    if (scanned) {
      const fieldMap = buildManagedFieldMap(scanned, ITEM_STATUS.ACTIVE, options.scanTimeStr);
      let rowChanged = false;

      for (let colIdx = 0; colIdx < trimmedHeaders.length; colIdx++) {
        const header = trimmedHeaders[colIdx] ?? '';
        if (header === MANUAL_TAG_HEADER) {
          continue;
        }
        if (Object.prototype.hasOwnProperty.call(fieldMap, header)) {
          const nextVal = fieldMap[header]!;
          if (
            (COMPARE_HEADERS as readonly string[]).includes(header) &&
            normalizeCellForCompare(row[colIdx], header) !==
              normalizeCellForCompare(nextVal, header)
          ) {
            rowChanged = true;
          }
          currentRowCells[colIdx] = nextVal;
        }
      }

      if (prevStatus === ITEM_STATUS.DELETED) {
        restored++;
      }
      if (rowChanged) {
        updated++;
      }
    } else if (prevStatus !== ITEM_STATUS.DELETED && !massDeleteBlocked) {
      if (statusColIdx >= 0) {
        currentRowCells[statusColIdx] = ITEM_STATUS.DELETED;
      }
      const scanTimeIdx = trimmedHeaders.indexOf('Lần quét');
      if (scanTimeIdx >= 0) {
        currentRowCells[scanTimeIdx] = options.scanTimeStr;
      }
      markedDeleted++;
    }

    leftBlock.push(currentRowCells.slice(0, split.leftCount));
    rightBlock.push(currentRowCells.slice(split.rightStartColIndex));
  }

  const appendedRows: CellValue[][] = [];
  const newlyAddedIds = new Set<string>();
  let inheritedTags = 0;

  for (const file of scannedById.values()) {
    if (seenExistingIds.has(file.id)) {
      continue;
    }
    newlyAddedIds.add(file.id);

    const inheritedManualTag =
      inheritByPathName.get(buildPathNameKey(file.folder, file.name)) ?? '';

    if (inheritedManualTag) {
      inheritedTags++;
    }

    const fieldMap = buildManagedFieldMap(file, ITEM_STATUS.ACTIVE, options.scanTimeStr);
    const newRow: CellValue[] = trimmedHeaders.map((header) => {
      if (header === MANUAL_TAG_HEADER) {
        return inheritedManualTag ? toSheetText(inheritedManualTag) : '';
      }
      return Object.prototype.hasOwnProperty.call(fieldMap, header) ? fieldMap[header]! : '';
    });
    appendedRows.push(newRow);
  }

  return {
    manualTagColIndex: split.manualTagColIndex,
    leftBlock,
    rightBlock,
    appendedRows,
    stats: {
      added: appendedRows.length,
      updated,
      markedDeleted,
      restored,
      inheritedTags,
      missingCount,
      previousActiveCount,
    },
    massDeleteBlocked,
    warning,
    activeFiles: Array.from(scannedById.values()),
    newlyAddedIds,
  };
}
