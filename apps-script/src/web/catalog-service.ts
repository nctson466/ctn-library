import { SHEET_NAMES, SPREADSHEET_ID_PROPERTY } from '../sheet/schema';
import { formatVietnamTime } from '../sync/state';
import {
  CACHE_CHUNKS_PER_RPC,
  CATALOG_VERSION_CHANGED_CODE,
  DEFAULT_CACHE_CHUNK_BYTES,
  DIRECT_RPC_MAX_BYTES,
  buildCacheChunkKey,
  buildCacheMetaKey,
  computeCatalogContentHash,
  computeRpcChunkCount,
  createBootstrapResponseFromCacheChunks,
  extractActiveCatalogRows,
  joinUtf8Chunks,
  serializeCatalogPayload,
  sliceCacheChunksForRpc,
  splitUtf8Chunks,
  utf8ByteLength,
  type CacheMeta,
} from './catalog-data';

export const CATALOG_CACHE_VERSION_PROPERTY = 'CATALOG_CACHE_VERSION';
const CACHE_TTL_SECONDS = 21_600; // 6 hours (Apps Script max)

function openCatalogSpreadsheetForWeb(
  existingSs?: GoogleAppsScript.Spreadsheet.Spreadsheet,
): GoogleAppsScript.Spreadsheet.Spreadsheet {
  if (existingSs) {
    return existingSs;
  }
  const savedId = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_PROPERTY);
  if (savedId) {
    return SpreadsheetApp.openById(savedId);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    PropertiesService.getScriptProperties().setProperty(SPREADSHEET_ID_PROPERTY, active.getId());
    return active;
  }
  throw new Error(
    'Chưa cấu hình ID Google Sheet. Chủ dự án hãy chạy "CTN → Tạo cấu trúc Sheet" trước.',
  );
}

function readSavedCacheVersion(): string | null {
  return PropertiesService.getScriptProperties().getProperty(CATALOG_CACHE_VERSION_PROPERTY);
}

function readCachedMeta(version: string): CacheMeta | null {
  try {
    const metaRaw = CacheService.getScriptCache().get(buildCacheMetaKey(version));
    if (!metaRaw) {
      return null;
    }
    const meta = JSON.parse(metaRaw) as CacheMeta;
    if (!meta || typeof meta.chunks !== 'number' || meta.chunks <= 0) {
      return null;
    }
    return meta;
  } catch {
    return null;
  }
}

function readCacheChunkRange(
  version: string,
  startChunkIdx: number,
  endChunkExclusive: number,
): string[] | null {
  try {
    const cache = CacheService.getScriptCache();
    const keys: string[] = [];
    for (let i = startChunkIdx; i < endChunkExclusive; i++) {
      keys.push(buildCacheChunkKey(version, i));
    }
    if (keys.length === 0) {
      return [];
    }
    const fetched = cache.getAll(keys);
    const parts: string[] = [];
    for (const key of keys) {
      const part = fetched[key];
      if (part === undefined || part === null) {
        return null;
      }
      parts.push(part);
    }
    return parts;
  } catch (err) {
    console.warn('[CTN web] Lỗi đọc CacheService, sẽ đọc lại từ Sheet:', err);
    return null;
  }
}

function writeCatalogCache(
  version: string,
  jsonStr: string,
  updatedAt: string,
  total: number,
): { chunks: string[]; totalBytes: number } {
  const chunks = splitUtf8Chunks(jsonStr, DEFAULT_CACHE_CHUNK_BYTES);
  const totalBytes = utf8ByteLength(jsonStr);
  try {
    const cache = CacheService.getScriptCache();
    const entries: Record<string, string> = {};
    for (let i = 0; i < chunks.length; i++) {
      entries[buildCacheChunkKey(version, i)] = chunks[i] ?? '';
    }
    const meta: CacheMeta = {
      chunks: chunks.length,
      updatedAt,
      total,
      totalBytes,
    };
    entries[buildCacheMetaKey(version)] = JSON.stringify(meta);
    cache.putAll(entries, CACHE_TTL_SECONDS);
  } catch (err) {
    console.warn('[CTN web] Không thể ghi CacheService (không ảnh hưởng dữ liệu):', err);
  }
  return { chunks, totalBytes };
}

function buildCatalogFromSheet(existingSs?: GoogleAppsScript.Spreadsheet.Spreadsheet): {
  version: string;
  jsonStr: string;
  updatedAt: string;
  total: number;
} {
  const ss = openCatalogSpreadsheetForWeb(existingSs);
  const sheet = ss.getSheetByName(SHEET_NAMES.CATALOG);
  const updatedAt = formatVietnamTime(new Date());

  if (!sheet || sheet.getLastRow() <= 1) {
    const emptyVersion = computeCatalogContentHash([]);
    return {
      version: emptyVersion,
      jsonStr: serializeCatalogPayload([], updatedAt),
      updatedAt,
      total: 0,
    };
  }

  const values = sheet.getDataRange().getValues();
  const headers = (values[0] ?? []).map((cell) => String(cell ?? '').trim());
  const dataRows = values.slice(1);
  const tuples = extractActiveCatalogRows(headers, dataRows);
  const version = computeCatalogContentHash(tuples);
  return {
    version,
    jsonStr: serializeCatalogPayload(tuples, updatedAt),
    updatedAt,
    total: tuples.length,
  };
}

function rebuildAndPersistCache(existingSs?: GoogleAppsScript.Spreadsheet.Spreadsheet): {
  version: string;
  jsonStr: string;
  updatedAt: string;
  total: number;
  chunks: string[];
  totalBytes: number;
} {
  const built = buildCatalogFromSheet(existingSs);
  PropertiesService.getScriptProperties().setProperty(
    CATALOG_CACHE_VERSION_PROPERTY,
    built.version,
  );
  const written = writeCatalogCache(built.version, built.jsonStr, built.updatedAt, built.total);
  return {
    ...built,
    chunks: written.chunks,
    totalBytes: written.totalBytes,
  };
}

/**
 * Legacy single-string endpoint kept for 100% backward compatibility.
 */
export function getCatalogImpl(): string {
  const savedVersion = readSavedCacheVersion();
  if (savedVersion) {
    const meta = readCachedMeta(savedVersion);
    if (meta) {
      const parts = readCacheChunkRange(savedVersion, 0, meta.chunks);
      if (parts !== null) {
        return joinUtf8Chunks(parts);
      }
    }
  }
  return rebuildAndPersistCache().jsonStr;
}

/**
 * Smart bootstrap endpoint for Instant IndexedDB (`Stale-While-Revalidate`) + Chunked RPC fallback:
 * 1. If `knownCacheVersion` matches `CATALOG_CACHE_VERSION`, returns `{ status: 'not_modified' }` (~80 bytes)
 *    without reading Sheet rows or full CacheService chunks.
 * 2. If catalog UTF-8 byte size <= 1.8 MB, returns `{ status: 'full', payload }` in 1 round-trip.
 * 3. If catalog UTF-8 byte size > 1.8 MB (e.g. 40,000–80,000+ files), returns `{ status: 'chunked', firstChunk }`
 *    so subsequent `getCatalogChunk` calls safely stay well below Apps Script's 6 MB RPC limit.
 */
export function getCatalogBootstrapImpl(knownCacheVersion?: string): string {
  const cleanKnown = typeof knownCacheVersion === 'string' ? knownCacheVersion.trim() : '';
  const savedVersion = readSavedCacheVersion();

  if (savedVersion) {
    if (cleanKnown && cleanKnown === savedVersion) {
      const meta = readCachedMeta(savedVersion);
      return JSON.stringify({
        status: 'not_modified',
        cacheVersion: savedVersion,
        updatedAt: meta?.updatedAt ?? '',
      });
    }

    const meta = readCachedMeta(savedVersion);
    if (meta) {
      const totalBytes = meta.totalBytes ?? meta.chunks * DEFAULT_CACHE_CHUNK_BYTES;
      const rpcChunkCount = computeRpcChunkCount(meta.chunks, CACHE_CHUNKS_PER_RPC);

      if (totalBytes > DIRECT_RPC_MAX_BYTES && rpcChunkCount > 1) {
        const firstSlice = readCacheChunkRange(
          savedVersion,
          0,
          Math.min(meta.chunks, CACHE_CHUNKS_PER_RPC),
        );
        if (firstSlice !== null) {
          return JSON.stringify({
            status: 'chunked',
            cacheVersion: savedVersion,
            updatedAt: meta.updatedAt,
            chunkCount: rpcChunkCount,
            firstChunk: joinUtf8Chunks(firstSlice),
          });
        }
      } else {
        const allParts = readCacheChunkRange(savedVersion, 0, meta.chunks);
        if (allParts !== null) {
          const resp = createBootstrapResponseFromCacheChunks({
            cacheVersion: savedVersion,
            updatedAt: meta.updatedAt,
            cacheChunks: allParts,
            totalBytes: meta.totalBytes,
            knownCacheVersion: cleanKnown,
          });
          return JSON.stringify(resp);
        }
      }
    }
  }

  const rebuilt = rebuildAndPersistCache();
  const resp = createBootstrapResponseFromCacheChunks({
    cacheVersion: rebuilt.version,
    updatedAt: rebuilt.updatedAt,
    cacheChunks: rebuilt.chunks,
    totalBytes: rebuilt.totalBytes,
    knownCacheVersion: cleanKnown,
  });
  return JSON.stringify(resp);
}

/**
 * Fetches RPC transport chunk `rpcChunkIndex` (0-based, ~900 KB each) for a large catalog.
 * Verifies `requestedVersion` so torn reads across concurrent sync updates are impossible.
 */
export function getCatalogChunkImpl(requestedVersion: string, rpcChunkIndex: number): string {
  const cleanVer = String(requestedVersion ?? '').trim();
  const idx = Number(rpcChunkIndex);
  if (!cleanVer || !Number.isInteger(idx) || idx < 0) {
    throw new Error('Tham số getCatalogChunk không hợp lệ.');
  }

  const meta = readCachedMeta(cleanVer);
  if (meta) {
    const start = idx * CACHE_CHUNKS_PER_RPC;
    const end = Math.min(meta.chunks, start + CACHE_CHUNKS_PER_RPC);
    if (start >= meta.chunks) {
      return '';
    }
    const parts = readCacheChunkRange(cleanVer, start, end);
    if (parts !== null) {
      return joinUtf8Chunks(parts);
    }
  }

  const rebuilt = rebuildAndPersistCache();
  if (rebuilt.version !== cleanVer) {
    throw new Error(CATALOG_VERSION_CHANGED_CODE);
  }
  return sliceCacheChunksForRpc(rebuilt.chunks, idx, CACHE_CHUNKS_PER_RPC);
}

/**
 * Recomputes deterministic content hash and warms CacheService from the Catalog sheet.
 * Called after sync merge, hourly fast-check, and from menu "CTN → Làm mới trang web".
 */
export function refreshCatalogCacheImpl(
  existingSs?: GoogleAppsScript.Spreadsheet.Spreadsheet,
): number {
  const rebuilt = rebuildAndPersistCache(existingSs);
  return rebuilt.total;
}
