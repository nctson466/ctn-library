import { describe, expect, it } from 'vitest';
import { CATALOG_HEADERS, ITEM_STATUS } from '../src/sheet/schema';
import {
  CACHE_CHUNKS_PER_RPC,
  CATALOG_PAYLOAD_VERSION,
  DEFAULT_CACHE_CHUNK_BYTES,
  buildCacheChunkKey,
  buildCacheMetaKey,
  computeCatalogContentHash,
  createBootstrapResponseFromCacheChunks,
  deserializeCatalogPayload,
  extractActiveCatalogRows,
  isValidDriveId,
  joinUtf8Chunks,
  parseBootstrapResponse,
  serializeCatalogPayload,
  sliceCacheChunksForRpc,
  splitUtf8Chunks,
  utf8ByteLength,
  type CatalogTuple,
} from '../src/web/catalog-data';
import {
  readCatalogSnapshot,
  writeCatalogSnapshot,
  type CachedCatalogSnapshot,
} from '../src/web/client-cache';

function createMemoryIdbFactory(initial?: Record<string, unknown>, hangOpen = false): IDBFactory {
  const storeMap = new Map<string, unknown>(Object.entries(initial ?? {}));

  return {
    open() {
      const req: Record<string, unknown> = {
        result: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
        onupgradeneeded: null,
      };

      if (!hangOpen) {
        queueMicrotask(() => {
          const fakeDb = {
            objectStoreNames: {
              contains: () => true,
            },
            createObjectStore: () => ({}),
            close() {},
            transaction(_name: string, _mode: string) {
              const tx: Record<string, unknown> = {
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore() {
                  return {
                    get(key: string) {
                      const getReq: Record<string, unknown> = { onsuccess: null, onerror: null };
                      queueMicrotask(() => {
                        getReq.result = storeMap.get(key);
                        if (typeof getReq.onsuccess === 'function') {
                          (getReq.onsuccess as () => void)();
                        }
                      });
                      return getReq;
                    },
                    put(val: unknown, key: string) {
                      storeMap.set(key, val);
                      queueMicrotask(() => {
                        if (typeof tx.oncomplete === 'function') {
                          (tx.oncomplete as () => void)();
                        }
                      });
                      return {};
                    },
                  };
                },
              };
              return tx;
            },
          };
          req.result = fakeDb;
          if (typeof req.onsuccess === 'function') {
            (req.onsuccess as () => void)();
          }
        });
      }

      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

describe('catalog-data (v3 compression, content hash, bootstrap/chunking & IndexedDB cache)', () => {
  it('extracts active rows, compresses folders/autoTags into v3 dictionary tables, and decodes losslessly', () => {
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
    const decoded = deserializeCatalogPayload(json);
    expect(decoded.v).toBe(CATALOG_PAYLOAD_VERSION);
    expect(decoded.updatedAt).toBe('2026-12-03 15:00');
    expect(decoded.rows).toEqual(extracted);

    // Also backward-compatible with legacy v2 raw row payloads
    const legacyV2 = JSON.stringify({ v: 2, updatedAt: '2026-12-03 14:00', rows: extracted });
    expect(deserializeCatalogPayload(legacyV2).rows).toEqual(extracted);

    expect(buildCacheMetaKey('123')).toBe(`catalog:p${CATALOG_PAYLOAD_VERSION}:123:meta`);
    expect(buildCacheChunkKey('123', 0)).toBe(`catalog:p${CATALOG_PAYLOAD_VERSION}:123:0`);
  });

  it('computes deterministic content hash that stays stable across idle hours and changes on any Tag thêm edit', () => {
    const base: CatalogTuple[] = [
      ['id1', 'Kinh.pdf', 'pdf', '00. Common', 'Common', 'Phật Đản', 2.5, '2026-12-04 08:00'],
    ];
    const editedTag: CatalogTuple[] = [
      [
        'id1',
        'Kinh.pdf',
        'pdf',
        '00. Common',
        'Common',
        'Phật Đản, Vu Lan',
        2.5,
        '2026-12-04 08:00',
      ],
    ];

    const hA = computeCatalogContentHash(base);
    const hB = computeCatalogContentHash([...base]);
    const hEdited = computeCatalogContentHash(editedTag);

    expect(hA).toBe(hB);
    expect(hEdited).not.toBe(hA);
  });

  it('reduces payload UTF-8 byte size by > 60% on 5,000 realistic library items across 50 folders', () => {
    const tuples: CatalogTuple[] = [];
    for (let i = 0; i < 5000; i++) {
      const fIdx = i % 50;
      tuples.push([
        `drive_file_id_${i}`,
        `0${(i % 9) + 1}. Ảnh Lễ Phật Đản Chùa Linh Quang (${i}).JPG`,
        'image',
        `01. Ảnh giới thiệu CTN - Chùa - SP/[24.05.2026] Lễ Phật Đản Chùa Linh Quang đợt ${fIdx}`,
        `Ảnh giới thiệu CTN - Chùa - SP, [24.05.2026] Lễ Phật Đản Chùa Linh Quang đợt ${fIdx}`,
        '',
        4.5,
        '2026-12-03 10:00',
      ]);
    }

    const uncompressedBytes = utf8ByteLength(
      JSON.stringify({ v: 2, updatedAt: '2026-12-04 08:00', rows: tuples }),
    );
    const compressedJson = serializeCatalogPayload(tuples, '2026-12-04 08:00');
    const compressedBytes = utf8ByteLength(compressedJson);
    const savingsRatio = 1 - compressedBytes / uncompressedBytes;

    expect(savingsRatio).toBeGreaterThan(0.6);
    expect(deserializeCatalogPayload(compressedJson).rows).toEqual(tuples);
  });

  it('handles not_modified, single-RPC full, and multi-chunk >1.8 MB catalog assembly losslessly', () => {
    const tuples: CatalogTuple[] = [];
    for (let i = 0; i < 30_000; i++) {
      tuples.push([
        `id_${i}_abcdef123456`,
        `Bài giảng Pháp thoại Khóa tu mùa hè số ${i} – Đạo tràng Chân Tình Nguyện.mp3`,
        'audio',
        `04. Đạo lý hay/Khóa tu mùa hè đợt ${i % 80}`,
        `Đạo lý hay, Khóa tu mùa hè đợt ${i % 80}`,
        i % 5 === 0 ? 'Hay dùng, Phật Đản' : '',
        28.4,
        '2026-12-04 09:00',
      ]);
    }

    const bigJson = serializeCatalogPayload(tuples, '2026-12-04 09:30');
    const totalBytes = utf8ByteLength(bigJson);
    expect(totalBytes).toBeGreaterThan(1_800_000);

    const cacheChunks = splitUtf8Chunks(bigJson, DEFAULT_CACHE_CHUNK_BYTES);
    expect(cacheChunks.length).toBeGreaterThan(20);

    // 1. Repeat visit with matching version -> ~80-byte not_modified response
    const notMod = createBootstrapResponseFromCacheChunks({
      cacheVersion: 'v3_hash_30000',
      updatedAt: '2026-12-04 09:30',
      cacheChunks,
      totalBytes,
      knownCacheVersion: 'v3_hash_30000',
    });
    expect(notMod).toEqual({
      status: 'not_modified',
      cacheVersion: 'v3_hash_30000',
      updatedAt: '2026-12-04 09:30',
    });

    // 2. Cold or outdated visit on >1.8 MB catalog -> chunked response + getCatalogChunk slices
    const chunkedBoot = parseBootstrapResponse(
      JSON.stringify(
        createBootstrapResponseFromCacheChunks({
          cacheVersion: 'v3_hash_30000',
          updatedAt: '2026-12-04 09:30',
          cacheChunks,
          totalBytes,
          knownCacheVersion: 'v3_old_hash',
        }),
      ),
    );
    expect(chunkedBoot.status).toBe('chunked');
    if (chunkedBoot.status === 'chunked') {
      expect(chunkedBoot.chunkCount).toBeGreaterThanOrEqual(3);
      const assembledParts = [chunkedBoot.firstChunk];
      for (let idx = 1; idx < chunkedBoot.chunkCount; idx++) {
        const rpcPiece = sliceCacheChunksForRpc(cacheChunks, idx, CACHE_CHUNKS_PER_RPC);
        expect(utf8ByteLength(rpcPiece)).toBeLessThanOrEqual(
          CACHE_CHUNKS_PER_RPC * DEFAULT_CACHE_CHUNK_BYTES,
        );
        assembledParts.push(rpcPiece);
      }
      const reassembled = joinUtf8Chunks(assembledParts);
      expect(reassembled).toBe(bigJson);
      expect(deserializeCatalogPayload(reassembled).rows).toHaveLength(30_000);
    }
  });

  it('persists snapshots in IndexedDB and times out safely if IndexedDB hangs', async () => {
    const g = globalThis as unknown as { window?: unknown };
    const prevWindow = g.window;
    g.window = globalThis;
    try {
      const idb = createMemoryIdbFactory();
      expect(await readCatalogSnapshot(idb)).toBeNull();

      const snap: CachedCatalogSnapshot = {
        cacheVersion: 'v3_abc_2',
        updatedAt: '2026-12-04 10:00',
        rawJson: '{"v":3,"updatedAt":"2026-12-04 10:00","folders":[],"autoTags":[],"rows":[]}',
        savedAtMs: 123456,
      };
      expect(await writeCatalogSnapshot(snap, idb)).toBe(true);
      expect(await readCatalogSnapshot(idb)).toEqual(snap);

      // Hanging IDB resolves null rapidly via timeout guard
      const hangingIdb = createMemoryIdbFactory({}, true);
      const t0 = performance.now();
      const timedOut = await readCatalogSnapshot(hangingIdb, 60);
      expect(timedOut).toBeNull();
      expect(performance.now() - t0).toBeLessThan(400);
    } finally {
      g.window = prevWindow;
    }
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
    const bigText = sampleUnit.repeat(3000);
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
