import { ITEM_STATUS, MANUAL_TAG_HEADER } from '../sheet/schema';
import type { CellValue, MergeOptions, MergeResult, ScannedFile } from './types';

export function buildDriveViewLink(fileId: string): string {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

export function bytesToMB(sizeBytes: number): number | '' {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return '';
  }
  return Number((sizeBytes / (1024 * 1024)).toFixed(2));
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
    'Drive ID': file.id,
    Tên: file.name,
    Loại: file.kind,
    'Thư mục': file.folder,
    'Tag tự động': file.autoTags,
    'Kích thước (MB)': bytesToMB(file.sizeBytes),
    MD5: file.md5,
    'Sửa lần cuối': file.modifiedTime,
    'Trạng thái': status,
    'Lần quét': scanTimeStr,
    Link: buildDriveViewLink(file.id),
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

function normalizeCellForCompare(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).trim();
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

/**
 * Pure merge of scanned Drive files into existing Catalog rows.
 * - Keyed by "Drive ID"
 * - Existing rows are emitted as leftBlock + rightBlock, NEVER touching the "Tag thêm" column
 * - New files are appended at the end with "Tag thêm" left empty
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

  for (const row of existingRows) {
    const id = String(row[idColIdx] ?? '').trim();
    if (!id) {
      continue;
    }
    const status = statusColIdx >= 0 ? String(row[statusColIdx] ?? '').trim() : ITEM_STATUS.ACTIVE;
    if (status !== ITEM_STATUS.DELETED) {
      previousActiveCount++;
      if (!scannedById.has(id)) {
        missingCount++;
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
    const id = String(row[idColIdx] ?? '').trim();
    const currentRowCells: CellValue[] = trimmedHeaders.map((_, colIdx) => {
      const val = row[colIdx];
      return typeof val === 'number' ? val : String(val ?? '');
    });

    if (!id) {
      leftBlock.push(currentRowCells.slice(0, split.leftCount));
      rightBlock.push(currentRowCells.slice(split.rightStartColIndex));
      continue;
    }

    seenExistingIds.add(id);
    const scanned = scannedById.get(id);
    const prevStatus =
      statusColIdx >= 0 ? String(row[statusColIdx] ?? '').trim() : ITEM_STATUS.ACTIVE;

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
            normalizeCellForCompare(row[colIdx]) !== normalizeCellForCompare(nextVal)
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
  for (const file of scannedById.values()) {
    if (seenExistingIds.has(file.id)) {
      continue;
    }
    const fieldMap = buildManagedFieldMap(file, ITEM_STATUS.ACTIVE, options.scanTimeStr);
    const newRow: CellValue[] = trimmedHeaders.map((header) => {
      if (header === MANUAL_TAG_HEADER) {
        return '';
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
      missingCount,
      previousActiveCount,
    },
    massDeleteBlocked,
    warning,
    activeFiles: Array.from(scannedById.values()),
  };
}
