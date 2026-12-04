import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import { normalize } from '../../../src/shared/normalize';
import { buildDriveFolderLink, buildDuplicateRows } from '../sync/duplicates';
import { detectHygieneIssues, type HygieneIssue } from '../sync/hygiene';
import { buildDriveViewLink, bytesToMB } from '../sync/merge';
import { formatVietnamTime } from '../sync/state';
import type { CellValue, DuplicateGroupRow, ScannedFile } from '../sync/types';
import { KIND_LABELS } from '../web/search-engine';
import {
  ITEM_STATUS,
  MANUAL_TAG_HEADER,
  OVERVIEW_HEADERS,
  SHEET_NAMES,
  SHEET_SPECS,
  fromSheetText,
  toSheetText,
} from './schema';
import { applySheetProtection } from './setup';

export interface TagVariantSpelling {
  label: string;
  count: number;
}

export interface InconsistentTagGroup {
  normalizedKey: string;
  totalCount: number;
  recommendedLabel: string;
  variants: TagVariantSpelling[];
}

export interface ManualTagAuditResult {
  totalTaggedRows: number;
  uniqueNormalizedTags: number;
  inconsistentGroups: InconsistentTagGroup[];
}

export interface OverviewInput {
  updatedAtStr: string;
  activeFiles: readonly ScannedFile[];
  deletedRowCount: number;
  manualTagCells: readonly string[];
  untaggedActiveCount: number;
  duplicateRows: readonly DuplicateGroupRow[];
  hygieneIssues: readonly HygieneIssue[];
}

const OVERVIEW_COL_COUNT = OVERVIEW_HEADERS.length;
const MAX_HYGIENE_ROWS = 25;
const MAX_TAG_AUDIT_ROWS = 30;

function padOverviewRow(cells: readonly CellValue[]): CellValue[] {
  if (cells.length >= OVERVIEW_COL_COUNT) {
    return cells.slice(0, OVERVIEW_COL_COUNT);
  }
  return [...cells, ...new Array<CellValue>(OVERVIEW_COL_COUNT - cells.length).fill('')];
}

/**
 * Audits manual "Tag thêm" values (read-only) to find tag groups whose spellings differ
 * in accents or casing (e.g. "Phật Đản" vs "Phật đản" vs "phat dan").
 */
export function auditManualTags(manualTagCells: readonly string[]): ManualTagAuditResult {
  let totalTaggedRows = 0;
  const groups = new Map<string, Map<string, number>>();

  for (const rawCell of manualTagCells) {
    const trimmedCell = rawCell.trim();
    if (!trimmedCell) continue;

    const parts = trimmedCell
      .split(/[,;\n]+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length === 0) continue;

    totalTaggedRows++;
    const seenInRow = new Set<string>();

    for (const rawTag of parts) {
      const key = normalize(rawTag);
      if (!key) continue;
      const dedupRowKey = `${key}\0${rawTag}`;
      if (seenInRow.has(dedupRowKey)) continue;
      seenInRow.add(dedupRowKey);

      let variantMap = groups.get(key);
      if (!variantMap) {
        variantMap = new Map<string, number>();
        groups.set(key, variantMap);
      }
      variantMap.set(rawTag, (variantMap.get(rawTag) ?? 0) + 1);
    }
  }

  const inconsistentGroups: InconsistentTagGroup[] = [];
  for (const [normalizedKey, variantMap] of groups.entries()) {
    if (variantMap.size < 2) continue;

    const variants: TagVariantSpelling[] = Array.from(variantMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'));

    const totalCount = variants.reduce((sum, v) => sum + v.count, 0);
    // Prefer the most frequent variant that contains non-ASCII accents if tied
    const recommendedLabel = variants[0]?.label ?? normalizedKey;

    inconsistentGroups.push({
      normalizedKey,
      totalCount,
      recommendedLabel,
      variants,
    });
  }

  inconsistentGroups.sort(
    (a, b) => b.totalCount - a.totalCount || a.normalizedKey.localeCompare(b.normalizedKey),
  );

  return {
    totalTaggedRows,
    uniqueNormalizedTags: groups.size,
    inconsistentGroups,
  };
}

function formatGBAndMB(totalBytes: number): string {
  const mb = totalBytes / (1024 * 1024);
  if (mb >= 1024) {
    const gb = (mb / 1024).toFixed(2).replace('.', ',');
    return `${gb} GB (${Math.round(mb)} MB)`;
  }
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

/**
 * Pure builder for the "Tổng quan" dashboard sheet matrix (OVERVIEW_COL_COUNT columns wide).
 */
export function buildOverviewMatrix(input: OverviewInput): {
  rows: CellValue[][];
  sectionHeaderRowIndices: number[];
  audit: ManualTagAuditResult;
} {
  const audit = auditManualTags(input.manualTagCells);
  const rows: CellValue[][] = [];
  const sectionHeaderRowIndices: number[] = [];

  const pushSection = (title: string, col2 = '', col3 = '', col4 = '', col5 = '') => {
    rows.push(padOverviewRow([title, col2, col3, col4, col5]));
    // +2 because row 1 on the Sheet is OVERVIEW_HEADERS
    sectionHeaderRowIndices.push(rows.length + 1);
  };

  let totalBytes = 0;
  const kindCounts: Record<FileKind, number> = {
    audio: 0,
    video: 0,
    image: 0,
    pdf: 0,
    doc: 0,
    other: 0,
  };
  const kindBytes: Record<FileKind, number> = {
    audio: 0,
    video: 0,
    image: 0,
    pdf: 0,
    doc: 0,
    other: 0,
  };

  for (const f of input.activeFiles) {
    totalBytes += f.sizeBytes;
    kindCounts[f.kind] += 1;
    kindBytes[f.kind] += f.sizeBytes;
  }

  const seenDupGroups = new Set<number>();
  let totalWastedMB = 0;
  for (const d of input.duplicateRows) {
    if (!seenDupGroups.has(d.groupIndex)) {
      seenDupGroups.add(d.groupIndex);
      totalWastedMB += d.wastedMB;
    }
  }

  pushSection('1. TÌNH TRẠNG CHUNG CỦA KHO', 'Số liệu', 'Chi tiết', 'Ghi chú');
  rows.push(
    padOverviewRow([
      'Cập nhật lần cuối',
      toSheetText(input.updatedAtStr),
      'Giờ Việt Nam (UTC+7)',
      '',
    ]),
  );
  rows.push(
    padOverviewRow([
      'Tổng số file đang có',
      input.activeFiles.length,
      formatGBAndMB(totalBytes),
      input.deletedRowCount > 0 ? `${input.deletedRowCount} dòng đã đánh dấu xóa` : '',
    ]),
  );
  rows.push(
    padOverviewRow([
      'Số file đã gán Tag thêm',
      audit.totalTaggedRows,
      `${audit.uniqueNormalizedTags} tag thêm phân biệt`,
      audit.inconsistentGroups.length > 0
        ? `${audit.inconsistentGroups.length} nhóm tag lệch cách viết`
        : 'Đồng nhất',
    ]),
  );
  rows.push(
    padOverviewRow([
      'File trùng lặp (MD5 + kích thước)',
      `${seenDupGroups.size} nhóm`,
      `Dư ${totalWastedMB.toFixed(1).replace('.', ',')} MB`,
      seenDupGroups.size > 0 ? 'Xem chi tiết ở tab Trùng lặp' : 'Không có file trùng',
    ]),
  );
  rows.push(
    padOverviewRow([
      'File chưa có tag nào (nằm ngay gốc)',
      input.untaggedActiveCount,
      input.untaggedActiveCount > 0
        ? 'Nên đưa vào thư mục chủ đề hoặc gán Tag thêm'
        : 'Tất cả file đều có ít nhất 1 tag',
      '',
    ]),
  );

  rows.push(padOverviewRow(['']));
  pushSection(
    '2. PHÂN BỔ THEO LOẠI TÀI NGUYÊN',
    'Số lượng file',
    'Dung lượng (MB)',
    'Tỷ trọng (%)',
  );
  const totalActive = input.activeFiles.length;
  for (const kind of FILE_KINDS) {
    const count = kindCounts[kind];
    const mb = Number((kindBytes[kind] / (1024 * 1024)).toFixed(2));
    const pct = totalActive > 0 ? `${((count / totalActive) * 100).toFixed(1)}%` : '0.0%';
    rows.push(padOverviewRow([KIND_LABELS[kind], count, mb, pct]));
  }

  rows.push(padOverviewRow(['']));
  pushSection(
    '3. FILE CẦN LƯU Ý (FILE NÉN .ZIP/.RAR/.7Z, THỰC THI, 0 BYTE)',
    'Tên file',
    'Thư mục',
    'Kích thước (MB)',
    'Link kiểm tra',
  );
  if (input.hygieneIssues.length === 0) {
    rows.push(
      padOverviewRow([
        'Tốt',
        'Không phát hiện file nén (.zip/.rar/.7z), file thực thi hay file 0 byte nào.',
      ]),
    );
  } else {
    const shown = input.hygieneIssues.slice(0, MAX_HYGIENE_ROWS);
    for (const issue of shown) {
      const f = issue.file;
      const link = buildDriveFolderLink(f.parentFolderId) || buildDriveViewLink(f.id);
      const sizeVal = bytesToMB(f.sizeBytes);
      rows.push(
        padOverviewRow([
          toSheetText(issue.label),
          toSheetText(f.name),
          toSheetText(f.folder || '(Thư mục gốc)'),
          sizeVal === '' ? 0 : sizeVal,
          toSheetText(link),
        ]),
      );
    }
    if (input.hygieneIssues.length > MAX_HYGIENE_ROWS) {
      rows.push(
        padOverviewRow([
          '...',
          `Còn ${input.hygieneIssues.length - MAX_HYGIENE_ROWS} file cần lưu ý khác trên kho.`,
        ]),
      );
    }
  }

  rows.push(padOverviewRow(['']));
  pushSection(
    '4. RÀ SOÁT TAG THÊM LỆCH DẤU / HOA THƯỜNG',
    'Các cách viết đang dùng',
    'Tổng số dòng',
    'Gợi ý chuẩn hóa',
  );
  if (audit.inconsistentGroups.length === 0) {
    rows.push(padOverviewRow(['Tốt', 'Tất cả Tag thêm hiện tại đều đang được viết đồng nhất.']));
  } else {
    const shownGroups = audit.inconsistentGroups.slice(0, MAX_TAG_AUDIT_ROWS);
    for (const g of shownGroups) {
      const variantsText = g.variants.map((v) => `${v.label} (${v.count})`).join(' · ');
      rows.push(
        padOverviewRow([
          toSheetText(g.normalizedKey),
          toSheetText(variantsText),
          g.totalCount,
          toSheetText(g.recommendedLabel),
        ]),
      );
    }
  }

  return { rows, sectionHeaderRowIndices, audit };
}

/**
 * Extracts OverviewInput directly from the current Danh mục sheet (used both after sync
 * and when the owner runs menu "CTN → Làm mới Tổng quan & Rà soát Tag").
 */
export function extractOverviewInputFromCatalog(
  headers: readonly string[],
  dataRows: readonly (readonly unknown[])[],
  updatedAtStr: string,
  scannedFilesWithParent?: readonly ScannedFile[],
): OverviewInput {
  const trimmedHeaders = headers.map((h) => String(h ?? '').trim());
  const idxId = trimmedHeaders.indexOf('Drive ID');
  const idxName = trimmedHeaders.indexOf('Tên');
  const idxKind = trimmedHeaders.indexOf('Loại');
  const idxFolder = trimmedHeaders.indexOf('Thư mục');
  const idxAutoTags = trimmedHeaders.indexOf('Tag tự động');
  const idxManualTags = trimmedHeaders.indexOf(MANUAL_TAG_HEADER);
  const idxSize = trimmedHeaders.indexOf('Kích thước (MB)');
  const idxMd5 = trimmedHeaders.indexOf('MD5');
  const idxModified = trimmedHeaders.indexOf('Sửa lần cuối');
  const idxStatus = trimmedHeaders.indexOf('Trạng thái');

  const parentById = new Map<string, string>();
  if (scannedFilesWithParent) {
    for (const sf of scannedFilesWithParent) {
      if (sf.parentFolderId) {
        parentById.set(sf.id, sf.parentFolderId);
      }
    }
  }

  const activeFiles: ScannedFile[] = [];
  const manualTagCells: string[] = [];
  let deletedRowCount = 0;
  let untaggedActiveCount = 0;

  for (const row of dataRows) {
    const id = idxId >= 0 ? fromSheetText(row[idxId]).trim() : '';
    if (!id) continue;

    const status = idxStatus >= 0 ? fromSheetText(row[idxStatus]).trim() : ITEM_STATUS.ACTIVE;
    if (status === ITEM_STATUS.DELETED) {
      deletedRowCount++;
      continue;
    }

    const name = idxName >= 0 ? fromSheetText(row[idxName]).trim() : '';
    const kindRaw = idxKind >= 0 ? fromSheetText(row[idxKind]).trim() : 'other';
    const kind: FileKind = (FILE_KINDS as readonly string[]).includes(kindRaw)
      ? (kindRaw as FileKind)
      : 'other';
    const folder = idxFolder >= 0 ? fromSheetText(row[idxFolder]).trim() : '';
    const autoTags = idxAutoTags >= 0 ? fromSheetText(row[idxAutoTags]).trim() : '';
    const manualTag = idxManualTags >= 0 ? fromSheetText(row[idxManualTags]).trim() : '';
    const rawSize = idxSize >= 0 ? row[idxSize] : '';
    const sizeMBNum =
      typeof rawSize === 'number' ? rawSize : Number(String(rawSize ?? '').replace(',', '.'));
    const sizeBytes =
      Number.isFinite(sizeMBNum) && sizeMBNum > 0 ? Math.round(sizeMBNum * 1024 * 1024) : 0;
    const md5 = idxMd5 >= 0 ? fromSheetText(row[idxMd5]).trim() : '';
    const modifiedTime = idxModified >= 0 ? fromSheetText(row[idxModified]).trim() : '';

    manualTagCells.push(manualTag);
    if (!autoTags && !manualTag) {
      untaggedActiveCount++;
    }

    activeFiles.push({
      id,
      name,
      kind,
      folder,
      autoTags,
      sizeBytes,
      md5,
      modifiedTime,
      parentFolderId: parentById.get(id),
    });
  }

  const duplicateRows = buildDuplicateRows(activeFiles);
  const hygiene = detectHygieneIssues(activeFiles);

  return {
    updatedAtStr,
    activeFiles,
    deletedRowCount,
    manualTagCells,
    untaggedActiveCount,
    duplicateRows,
    hygieneIssues: hygiene.allIssues,
  };
}

/**
 * Rebuilds the "Tổng quan" tab from the current Catalog sheet in one batch write.
 */
export function refreshOverviewSheetImpl(
  ss: GoogleAppsScript.Spreadsheet.Spreadsheet,
  scannedFilesWithParent?: readonly ScannedFile[],
): ManualTagAuditResult {
  const overviewSpec = SHEET_SPECS.find((s) => s.name === SHEET_NAMES.OVERVIEW)!;
  let overviewSheet = ss.getSheetByName(SHEET_NAMES.OVERVIEW);
  if (!overviewSheet) {
    overviewSheet = ss.insertSheet(SHEET_NAMES.OVERVIEW, 0);
  }

  const catalogSheet = ss.getSheetByName(SHEET_NAMES.CATALOG);
  const catalogValues =
    catalogSheet && catalogSheet.getLastRow() > 0 ? catalogSheet.getDataRange().getValues() : [];
  const catalogHeaders = (catalogValues[0] ?? []).map((c) => String(c ?? '').trim());
  const catalogDataRows = catalogValues.slice(1);

  const nowStr = formatVietnamTime(new Date());
  const input = extractOverviewInputFromCatalog(
    catalogHeaders,
    catalogDataRows,
    nowStr,
    scannedFilesWithParent,
  );
  const built = buildOverviewMatrix(input);

  overviewSheet.clearContents();
  overviewSheet.clearFormats();

  const allSheetRows: CellValue[][] = [[...OVERVIEW_HEADERS], ...built.rows];
  const range = overviewSheet.getRange(1, 1, allSheetRows.length, OVERVIEW_COL_COUNT);
  range.setValues(allSheetRows);

  overviewSheet.getRange(1, 1, 1, OVERVIEW_COL_COUNT).setFontWeight('bold');
  overviewSheet.setFrozenRows(1);

  for (const rowIdx of built.sectionHeaderRowIndices) {
    overviewSheet
      .getRange(rowIdx, 1, 1, OVERVIEW_COL_COUNT)
      .setFontWeight('bold')
      .setBackground('#efe9dd');
  }

  applySheetProtection(overviewSheet, overviewSpec, OVERVIEW_HEADERS, allSheetRows.length);
  return built.audit;
}
