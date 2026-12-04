export const SHEET_NAMES = {
  OVERVIEW: 'Tổng quan',
  CATALOG: 'Danh mục',
  DUPLICATES: 'Trùng lặp',
  LOG: 'Nhật ký',
  CONFIG: 'Cấu hình',
} as const;

export const HIDDEN_SCAN_SHEET = '_scan';
export const SCAN_COL_COUNT = 10;
export const MAX_LOG_ROWS = 1000;

export const ITEM_STATUS = {
  ACTIVE: 'Đang có',
  DELETED: 'Đã xóa',
} as const;

export const MANUAL_TAG_HEADER = 'Tag thêm';
export const SPREADSHEET_ID_PROPERTY = 'SPREADSHEET_ID';
export const CTN_PROTECTION_PREFIX = 'CTN-PROTECT:';

export type ConfigRow = readonly [key: string, value: string | number, note: string];

export interface SheetTabSpec {
  name: string;
  headers: readonly string[];
  unprotectedHeader?: string;
  textHeaders?: readonly string[];
  defaultRows?: readonly ConfigRow[];
}

export const OVERVIEW_HEADERS = [
  'Chỉ mục',
  'Giá trị',
  'Chi tiết',
  'Tỷ lệ / Phụ chú',
  'Link',
] as const;

export const CATALOG_HEADERS = [
  'Drive ID',
  'Tên',
  'Loại',
  'Thư mục',
  'Tag tự động',
  MANUAL_TAG_HEADER,
  'Kích thước (MB)',
  'MD5',
  'Sửa lần cuối',
  'Trạng thái',
  'Lần quét',
  'Link',
] as const;

export const CATALOG_TEXT_HEADERS = [
  'Drive ID',
  'Tên',
  'Loại',
  'Thư mục',
  'Tag tự động',
  MANUAL_TAG_HEADER,
  'MD5',
  'Sửa lần cuối',
  'Trạng thái',
  'Lần quét',
  'Link',
] as const;

export const DUPLICATES_HEADERS = [
  'Mã nhóm',
  'Nhóm MD5',
  'Kích thước (MB)',
  'Số bản',
  'Dung lượng dư (MB)',
  'Gợi ý kiểm tra',
  'Drive ID',
  'Tên',
  'Thư mục',
  'Link',
  'Link thư mục',
] as const;

export const DUPLICATES_TEXT_HEADERS = [
  'Mã nhóm',
  'Nhóm MD5',
  'Gợi ý kiểm tra',
  'Drive ID',
  'Tên',
  'Thư mục',
  'Link',
  'Link thư mục',
] as const;

export const LOG_HEADERS = [
  'Bắt đầu',
  'Kết thúc',
  'Số thư mục',
  'Thêm',
  'Sửa',
  'Đánh dấu xóa',
  'Cảnh báo',
  'Ghi chú',
] as const;

export const CONFIG_HEADERS = ['Khóa', 'Giá trị', 'Ghi chú'] as const;

export const DEFAULT_CONFIG_ROWS: readonly ConfigRow[] = [
  ['ROOT_FOLDER_ID', '', 'ID thư mục gốc CTN-Library trên Google Drive'],
  ['DELETE_THRESHOLD_PERCENT', 20, 'Ngưỡng cảnh báo xóa tối đa (% số file đang có)'],
  ['DELETE_THRESHOLD_COUNT', 200, 'Ngưỡng cảnh báo xóa tối đa (số file mỗi lượt)'],
  [
    'ALERT_EMAIL',
    '',
    'Email nhận cảnh báo. Để trống sẽ dùng email chủ sở hữu script (Session.getEffectiveUser().getEmail())',
  ],
];

export const SHEET_SPECS: readonly SheetTabSpec[] = [
  {
    name: SHEET_NAMES.OVERVIEW,
    headers: OVERVIEW_HEADERS,
  },
  {
    name: SHEET_NAMES.CATALOG,
    headers: CATALOG_HEADERS,
    unprotectedHeader: MANUAL_TAG_HEADER,
    textHeaders: CATALOG_TEXT_HEADERS,
  },
  {
    name: SHEET_NAMES.DUPLICATES,
    headers: DUPLICATES_HEADERS,
    textHeaders: DUPLICATES_TEXT_HEADERS,
  },
  {
    name: SHEET_NAMES.LOG,
    headers: LOG_HEADERS,
  },
  {
    name: SHEET_NAMES.CONFIG,
    headers: CONFIG_HEADERS,
    defaultRows: DEFAULT_CONFIG_ROWS,
  },
];

export interface HeaderMismatch {
  index: number;
  expected: string;
  actual: string;
}

export interface HeaderReconcileResult {
  existingLength: number;
  missingHeaders: string[];
  extraHeaders: string[];
  mismatchedPositions: HeaderMismatch[];
  hasDiff: boolean;
}

export interface SheetRangeSpec {
  startRow: number;
  startCol: number;
  numRows: number;
  numCols: number;
}

/**
 * Compares existing row-1 headers of an already-populated sheet against expected headers.
 * Never proposes overwriting or shifting existing columns; only identifies missing headers
 * to append at the end and differences to log as warnings.
 */
export function reconcileHeaders(
  existingHeaders: readonly string[],
  expectedHeaders: readonly string[],
): HeaderReconcileResult {
  const trimmed = existingHeaders.map((cell) => String(cell ?? '').trim());
  let lastNonEmpty = trimmed.length - 1;
  while (lastNonEmpty >= 0 && trimmed[lastNonEmpty] === '') {
    lastNonEmpty--;
  }
  const activeExisting = trimmed.slice(0, lastNonEmpty + 1);
  const existingSet = new Set(activeExisting.filter((h) => h.length > 0));
  const expectedSet = new Set(expectedHeaders);

  const missingHeaders = expectedHeaders.filter((h) => !existingSet.has(h));
  const extraHeaders = activeExisting.filter((h) => h.length > 0 && !expectedSet.has(h));

  const mismatchedPositions: HeaderMismatch[] = [];
  const compareLen = Math.min(activeExisting.length, expectedHeaders.length);
  for (let i = 0; i < compareLen; i++) {
    const actual = activeExisting[i] ?? '';
    const expected = expectedHeaders[i] ?? '';
    if (actual !== expected) {
      mismatchedPositions.push({ index: i, expected, actual });
    }
  }

  const hasDiff =
    missingHeaders.length > 0 || extraHeaders.length > 0 || mismatchedPositions.length > 0;

  return {
    existingLength: activeExisting.length,
    missingHeaders,
    extraHeaders,
    mismatchedPositions,
    hasDiff,
  };
}

/**
 * Returns default config rows whose keys are not yet present in the Config sheet.
 */
export function findMissingConfigRows(
  existingKeys: readonly string[],
  defaultRows: readonly ConfigRow[],
): ConfigRow[] {
  const existingSet = new Set(existingKeys.map((k) => String(k ?? '').trim()).filter(Boolean));
  return defaultRows.filter(([key]) => !existingSet.has(key));
}

const FORMULA_PREFIX_RE = /^[=+\-@]/;

/**
 * Escapes strings starting with '=', '+', '-', or '@' with a leading apostrophe so
 * Google Sheets setValues() stores them as literal text instead of evaluating formulas.
 */
export function toSheetText(value: string): string {
  if (!value) {
    return '';
  }
  return FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
}

/**
 * Reverses toSheetText() when reading back in-memory/mocked values (Google Sheets
 * itself strips the display apostrophe when returning values from getValues()).
 */
export function fromSheetText(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  return str.startsWith("'") && FORMULA_PREFIX_RE.test(str.slice(1)) ? str.slice(1) : str;
}

/**
 * Computes the 1-based range for the unprotected "Tag thêm" column (from row 2 to totalRows).
 * Returns null if the target header is not found in row 1.
 */
export function computeUnprotectedTagRange(
  headers: readonly string[],
  totalRows: number,
  targetHeader: string = MANUAL_TAG_HEADER,
): SheetRangeSpec | null {
  const colIdx = headers.findIndex((h) => String(h ?? '').trim() === targetHeader);
  if (colIdx < 0) {
    return null;
  }
  const numRows = Math.max(1, totalRows - 1);
  return {
    startRow: 2,
    startCol: colIdx + 1,
    numRows,
    numCols: 1,
  };
}

/**
 * Computes contiguous 1-based column ranges (rows 2..totalRows) that must be formatted as
 * plain text ('@') so Google Sheets does not coerce filenames, numeric MD5s, or group codes.
 */
export function computeTextFormatRanges(
  headers: readonly string[],
  textHeaders: readonly string[],
  totalRows: number,
): SheetRangeSpec[] {
  const textSet = new Set(textHeaders);
  const cols: number[] = [];
  for (let i = 0; i < headers.length; i++) {
    if (textSet.has(String(headers[i] ?? '').trim())) {
      cols.push(i + 1);
    }
  }
  if (cols.length === 0) {
    return [];
  }

  const numRows = Math.max(1, totalRows - 1);
  const ranges: SheetRangeSpec[] = [];
  let startCol = cols[0] ?? 1;
  let prevCol = startCol;

  for (let i = 1; i < cols.length; i++) {
    const col = cols[i] ?? prevCol;
    if (col === prevCol + 1) {
      prevCol = col;
    } else {
      ranges.push({
        startRow: 2,
        startCol,
        numRows,
        numCols: prevCol - startCol + 1,
      });
      startCol = col;
      prevCol = col;
    }
  }
  ranges.push({
    startRow: 2,
    startCol,
    numRows,
    numCols: prevCol - startCol + 1,
  });

  return ranges;
}

/**
 * Computes how many oldest log rows (starting at row 2) should be deleted after appending
 * a new log entry so the Log sheet never grows past maxDataRows.
 */
export function computeLogRowsToDelete(
  lastRowAfterAppend: number,
  maxDataRows: number = MAX_LOG_ROWS,
): number {
  const currentDataRows = Math.max(0, lastRowAfterAppend - 1);
  if (currentDataRows <= maxDataRows) {
    return 0;
  }
  return currentDataRows - maxDataRows;
}
