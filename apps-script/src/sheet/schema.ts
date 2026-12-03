export const SHEET_NAMES = {
  CATALOG: 'Danh mục',
  DUPLICATES: 'Trùng lặp',
  LOG: 'Nhật ký',
  CONFIG: 'Cấu hình',
} as const;

export const MANUAL_TAG_HEADER = 'Tag thêm';
export const SPREADSHEET_ID_PROPERTY = 'SPREADSHEET_ID';
export const CTN_PROTECTION_PREFIX = 'CTN-PROTECT:';

export type ConfigRow = readonly [key: string, value: string | number, note: string];

export interface SheetTabSpec {
  name: string;
  headers: readonly string[];
  unprotectedHeader?: string;
  defaultRows?: readonly ConfigRow[];
}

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

export const DUPLICATES_HEADERS = [
  'Nhóm MD5',
  'Kích thước (MB)',
  'Số bản',
  'Dung lượng dư (MB)',
  'Drive ID',
  'Tên',
  'Thư mục',
  'Link',
] as const;

export const LOG_HEADERS = [
  'Bắt đầu',
  'Kết thúc',
  'Số thư mục',
  'Thêm',
  'Sửa',
  'Đánh dấu xóa',
  'Cảnh báo',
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
    name: SHEET_NAMES.CATALOG,
    headers: CATALOG_HEADERS,
    unprotectedHeader: MANUAL_TAG_HEADER,
  },
  {
    name: SHEET_NAMES.DUPLICATES,
    headers: DUPLICATES_HEADERS,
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
