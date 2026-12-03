import { describe, expect, it } from 'vitest';
import {
  CATALOG_HEADERS,
  DEFAULT_CONFIG_ROWS,
  MANUAL_TAG_HEADER,
  SHEET_NAMES,
  SHEET_SPECS,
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
});
