import { describe, expect, it } from 'vitest';
import {
  CATALOG_HEADERS,
  CATALOG_TEXT_HEADERS,
  DEFAULT_CONFIG_ROWS,
  DUPLICATES_HEADERS,
  DUPLICATES_TEXT_HEADERS,
  MANUAL_TAG_HEADER,
  SHEET_NAMES,
  SHEET_SPECS,
  computeTextFormatRanges,
  computeUnprotectedTagRange,
  findMissingConfigRows,
  reconcileHeaders,
} from '../src/sheet/schema';

describe('sheet schema', () => {
  it('defines all 4 required tabs with expected columns', () => {
    expect(SHEET_SPECS.map((s) => s.name)).toEqual([
      SHEET_NAMES.CATALOG,
      SHEET_NAMES.DUPLICATES,
      SHEET_NAMES.LOG,
      SHEET_NAMES.CONFIG,
    ]);

    const catalog = SHEET_SPECS.find((s) => s.name === SHEET_NAMES.CATALOG);
    expect(catalog?.headers).toHaveLength(12);
    expect(catalog?.headers).toEqual(CATALOG_HEADERS);
    expect(catalog?.unprotectedHeader).toBe(MANUAL_TAG_HEADER);
    expect(catalog?.headers).toContain(MANUAL_TAG_HEADER);
  });

  it('documents fallback owner email in ALERT_EMAIL config note', () => {
    const alertRow = DEFAULT_CONFIG_ROWS.find(([key]) => key === 'ALERT_EMAIL');
    expect(alertRow).toBeDefined();
    expect(alertRow?.[2]).toContain('Session.getEffectiveUser().getEmail()');
  });

  describe('reconcileHeaders', () => {
    it('reports no diff when headers match exactly', () => {
      const result = reconcileHeaders(CATALOG_HEADERS, CATALOG_HEADERS);
      expect(result.hasDiff).toBe(false);
      expect(result.missingHeaders).toEqual([]);
      expect(result.extraHeaders).toEqual([]);
      expect(result.mismatchedPositions).toEqual([]);
      expect(result.existingLength).toBe(CATALOG_HEADERS.length);
    });

    it('detects missing headers to append at the end without shifting existing ones', () => {
      const existing = ['Drive ID', 'Tên', 'Loại', '', ''];
      const expected = ['Drive ID', 'Tên', 'Loại', 'Thư mục', 'Tag thêm'];
      const result = reconcileHeaders(existing, expected);

      expect(result.hasDiff).toBe(true);
      expect(result.existingLength).toBe(3);
      expect(result.missingHeaders).toEqual(['Thư mục', 'Tag thêm']);
      expect(result.extraHeaders).toEqual([]);
      expect(result.mismatchedPositions).toEqual([]);
    });

    it('detects renamed and extra headers without overwriting row 1', () => {
      const existing = ['Drive ID', 'Tên file', 'Loại', 'Cột riêng'];
      const expected = ['Drive ID', 'Tên', 'Loại'];
      const result = reconcileHeaders(existing, expected);

      expect(result.hasDiff).toBe(true);
      expect(result.existingLength).toBe(4);
      expect(result.missingHeaders).toEqual(['Tên']);
      expect(result.extraHeaders).toEqual(['Tên file', 'Cột riêng']);
      expect(result.mismatchedPositions).toEqual([
        { index: 1, expected: 'Tên', actual: 'Tên file' },
      ]);
    });

    it('detects reordered headers as mismatched positions with no missing headers', () => {
      const existing = ['Tên', 'Drive ID'];
      const expected = ['Drive ID', 'Tên'];
      const result = reconcileHeaders(existing, expected);

      expect(result.hasDiff).toBe(true);
      expect(result.missingHeaders).toEqual([]);
      expect(result.extraHeaders).toEqual([]);
      expect(result.mismatchedPositions).toHaveLength(2);
    });
  });

  describe('findMissingConfigRows', () => {
    it('returns only config rows whose keys do not exist yet', () => {
      const missing = findMissingConfigRows(['ROOT_FOLDER_ID', 'ALERT_EMAIL'], DEFAULT_CONFIG_ROWS);
      expect(missing.map(([key]) => key)).toEqual([
        'DELETE_THRESHOLD_PERCENT',
        'DELETE_THRESHOLD_COUNT',
      ]);
    });

    it('returns empty array when all keys already exist', () => {
      const allKeys = DEFAULT_CONFIG_ROWS.map(([key]) => key);
      expect(findMissingConfigRows(allKeys, DEFAULT_CONFIG_ROWS)).toEqual([]);
    });
  });

  describe('computeUnprotectedTagRange', () => {
    it('computes row 2..totalRows for "Tag thêm" when rows grow beyond initial maxRows', () => {
      const range = computeUnprotectedTagRange(CATALOG_HEADERS, 20_001);
      expect(range).toEqual({
        startRow: 2,
        startCol: 6,
        numRows: 20_000,
        numCols: 1,
      });
    });

    it('finds "Tag thêm" dynamically if columns were reordered and returns null if missing', () => {
      expect(computeUnprotectedTagRange(['Drive ID', 'Tag thêm', 'Tên'], 10)).toEqual({
        startRow: 2,
        startCol: 2,
        numRows: 9,
        numCols: 1,
      });
      expect(computeUnprotectedTagRange(['Drive ID', 'Tên'], 10)).toBeNull();
    });
  });

  describe('computeTextFormatRanges', () => {
    it('groups contiguous text columns on Danh mục and skips numeric/date columns', () => {
      const ranges = computeTextFormatRanges(CATALOG_HEADERS, CATALOG_TEXT_HEADERS, 500);
      // Cols 1..6 (Drive ID..Tag thêm), col 8 (MD5), col 10 (Trạng thái), col 12 (Link)
      expect(ranges).toEqual([
        { startRow: 2, startCol: 1, numRows: 499, numCols: 6 },
        { startRow: 2, startCol: 8, numRows: 499, numCols: 1 },
        { startRow: 2, startCol: 10, numRows: 499, numCols: 1 },
        { startRow: 2, startCol: 12, numRows: 499, numCols: 1 },
      ]);
    });

    it('groups contiguous text columns on Trùng lặp', () => {
      const ranges = computeTextFormatRanges(DUPLICATES_HEADERS, DUPLICATES_TEXT_HEADERS, 50);
      // Col 1 (Nhóm MD5) and cols 5..8 (Drive ID..Link)
      expect(ranges).toEqual([
        { startRow: 2, startCol: 1, numRows: 49, numCols: 1 },
        { startRow: 2, startCol: 5, numRows: 49, numCols: 4 },
      ]);
    });
  });
});
