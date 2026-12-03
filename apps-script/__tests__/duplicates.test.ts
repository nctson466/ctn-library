import { describe, expect, it } from 'vitest';
import { buildDuplicateRows, duplicateRowsToSheetValues } from '../src/sync/duplicates';
import type { ScannedFile } from '../src/sync/types';

function makeFile(overrides: Partial<ScannedFile>): ScannedFile {
  return {
    id: 'f',
    name: 'file.mp3',
    kind: 'audio',
    folder: '00. Common',
    autoTags: 'Common',
    sizeBytes: 1024 * 1024,
    md5: 'md5-default',
    modifiedTime: '2026-12-03 10:00',
    ...overrides,
  };
}

describe('buildDuplicateRows', () => {
  it('groups by md5 + size, skips files without md5/size, and sorts by wasted storage descending', () => {
    const MB = 1024 * 1024;
    const files: ScannedFile[] = [
      // Small duplicate group: 2 copies of 2 MB => 2 MB wasted
      makeFile({ id: 's1', name: 'small.mp3', md5: 'aaa', sizeBytes: 2 * MB, folder: 'B' }),
      makeFile({ id: 's2', name: 'small.mp3', md5: 'aaa', sizeBytes: 2 * MB, folder: 'A' }),
      // Large duplicate group: 3 copies of 5 MB => 10 MB wasted
      makeFile({ id: 'l1', name: 'big.mp4', md5: 'bbb', sizeBytes: 5 * MB, folder: 'Z' }),
      makeFile({ id: 'l2', name: 'big.mp4', md5: 'bbb', sizeBytes: 5 * MB, folder: 'A' }),
      makeFile({ id: 'l3', name: 'big.mp4', md5: 'bbb', sizeBytes: 5 * MB, folder: 'M' }),
      // Unique file
      makeFile({ id: 'u1', name: 'unique.mp3', md5: 'ccc', sizeBytes: 10 * MB }),
      // Google Docs (no md5, size 0) should be ignored
      makeFile({ id: 'g1', name: 'doc1', md5: '', sizeBytes: 0, kind: 'doc' }),
      makeFile({ id: 'g2', name: 'doc2', md5: '', sizeBytes: 0, kind: 'doc' }),
    ];

    const rows = buildDuplicateRows(files);
    expect(rows).toHaveLength(5);

    // First 3 rows are the 10 MB wasted group
    expect(rows.slice(0, 3).map((r) => r.id)).toEqual(['l2', 'l3', 'l1']);
    expect(rows[0]?.wastedMB).toBe(10);
    expect(rows[0]?.count).toBe(3);

    // Next 2 rows are the 2 MB wasted group
    expect(rows.slice(3, 5).map((r) => r.id)).toEqual(['s2', 's1']);
    expect(rows[3]?.wastedMB).toBe(2);
    expect(rows[3]?.count).toBe(2);

    const sheetValues = duplicateRowsToSheetValues(rows);
    expect(sheetValues).toHaveLength(5);
    expect(sheetValues[0]).toHaveLength(8);
  });
});
