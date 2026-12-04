import { describe, expect, it } from 'vitest';
import { CATALOG_HEADERS, ITEM_STATUS } from '../src/sheet/schema';
import {
  CATALOG_PAYLOAD_VERSION,
  DEFAULT_CACHE_CHUNK_BYTES,
  buildCacheChunkKey,
  buildCacheMetaKey,
  extractActiveCatalogRows,
  isValidDriveId,
  joinUtf8Chunks,
  serializeCatalogPayload,
  splitUtf8Chunks,
  utf8ByteLength,
} from '../src/web/catalog-data';

describe('catalog-data (server extraction & UTF-8 cache chunking)', () => {
  it('extracts only active rows with valid Drive IDs, modifiedTime, and unescapes formula prefixes', () => {
    const rows = [
      [
        'abc_123-XYZ',
        "'=test.txt",
        'doc',
        '00. Common',
        'Common',
        'Phật Đản',
        '11,06',
        'md5a',
        '2026-12-03 10:00',
        ITEM_STATUS.ACTIVE,
        '2026-12-03 10:00',
        'https://drive.google.com/file/d/abc_123-XYZ/view',
      ],
      [
        'deleted_id',
        'Old.mp3',
        'audio',
        '00. Common',
        'Common',
        '',
        2,
        'md5b',
        '2026-12-03 10:00',
        ITEM_STATUS.DELETED,
        '2026-12-03 10:00',
        'https://drive.google.com/file/d/deleted_id/view',
      ],
      [
        'bad/id?x=1',
        'Injected.mp3',
        'audio',
        '00. Common',
        'Common',
        '',
        1,
        'md5c',
        '2026-12-03 10:00',
        ITEM_STATUS.ACTIVE,
        '2026-12-03 10:00',
        '',
      ],
    ];

    const extracted = extractActiveCatalogRows(CATALOG_HEADERS, rows);
    expect(extracted).toEqual([
      [
        'abc_123-XYZ',
        '=test.txt',
        'doc',
        '00. Common',
        'Common',
        'Phật Đản',
        11.06,
        '2026-12-03 10:00',
      ],
    ]);

    const json = serializeCatalogPayload(extracted, '2026-12-03 15:00');
    const parsed = JSON.parse(json) as { v: number; updatedAt: string; rows: unknown[] };
    expect(parsed.v).toBe(CATALOG_PAYLOAD_VERSION);
    expect(parsed.updatedAt).toBe('2026-12-03 15:00');
    expect(parsed.rows).toEqual(extracted);

    expect(buildCacheMetaKey('123')).toBe(`catalog:p${CATALOG_PAYLOAD_VERSION}:123:meta`);
    expect(buildCacheChunkKey('123', 0)).toBe(`catalog:p${CATALOG_PAYLOAD_VERSION}:123:0`);
  });

  it('validates Drive IDs strictly against /^[A-Za-z0-9_-]+$/', () => {
    expect(isValidDriveId('1aBcDeFgHiJkLmNoPqRsTuVwXyZ_09-')).toBe(true);
    expect(isValidDriveId('')).toBe(false);
    expect(isValidDriveId('abc/def')).toBe(false);
    expect(isValidDriveId('abc" onclick="alert(1)')).toBe(false);
    expect(isValidDriveId('abc?id=1')).toBe(false);
  });

  it('splits large Vietnamese JSON into <= 90 KB UTF-8 chunks and joins losslessly', () => {
    const sampleUnit = '["id_1","01. Kinh Hòa Bình – Rung Chuông Chùa.mp3","audio","02. Nhạc SP"],';
    const bigText = sampleUnit.repeat(3000); // > 200 KB UTF-8
    expect(utf8ByteLength(bigText)).toBeGreaterThan(200_000);

    const chunks = splitUtf8Chunks(bigText, DEFAULT_CACHE_CHUNK_BYTES);
    expect(chunks.length).toBeGreaterThanOrEqual(3);

    for (const chunk of chunks) {
      const byteLen = Buffer.byteLength(chunk, 'utf8');
      expect(utf8ByteLength(chunk)).toBe(byteLen);
      expect(byteLen).toBeLessThanOrEqual(DEFAULT_CACHE_CHUNK_BYTES);
    }

    expect(joinUtf8Chunks(chunks)).toBe(bigText);
  });
});
