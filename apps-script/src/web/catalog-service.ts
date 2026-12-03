import { SHEET_NAMES, SPREADSHEET_ID_PROPERTY } from '../sheet/schema';
import { formatVietnamTime } from '../sync/state';
import {
  DEFAULT_CACHE_CHUNK_BYTES,
  buildCacheChunkKey,
  buildCacheMetaKey,
  extractActiveCatalogRows,
  joinUtf8Chunks,
  serializeCatalogPayload,
  splitUtf8Chunks,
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

function getCacheVersion(): string {
  const props = PropertiesService.getScriptProperties();
  let ver = props.getProperty(CATALOG_CACHE_VERSION_PROPERTY);
  if (!ver) {
    ver = String(Date.now());
    props.setProperty(CATALOG_CACHE_VERSION_PROPERTY, ver);
  }
  return ver;
}

function readCachedCatalogJson(version: string): string | null {
  try {
    const cache = CacheService.getScriptCache();
    const metaRaw = cache.get(buildCacheMetaKey(version));
    if (!metaRaw) {
      return null;
    }
    const meta = JSON.parse(metaRaw) as CacheMeta;
    if (!meta || typeof meta.chunks !== 'number' || meta.chunks <= 0) {
      return null;
    }

    const keys: string[] = [];
    for (let i = 0; i < meta.chunks; i++) {
      keys.push(buildCacheChunkKey(version, i));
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
    return joinUtf8Chunks(parts);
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
): void {
  try {
    const cache = CacheService.getScriptCache();
    const chunks = splitUtf8Chunks(jsonStr, DEFAULT_CACHE_CHUNK_BYTES);
    const entries: Record<string, string> = {};
    for (let i = 0; i < chunks.length; i++) {
      entries[buildCacheChunkKey(version, i)] = chunks[i] ?? '';
    }
    const meta: CacheMeta = {
      chunks: chunks.length,
      updatedAt,
      total,
    };
    entries[buildCacheMetaKey(version)] = JSON.stringify(meta);
    cache.putAll(entries, CACHE_TTL_SECONDS);
  } catch (err) {
    console.warn('[CTN web] Không thể ghi CacheService (không ảnh hưởng dữ liệu):', err);
  }
}

function buildCatalogFromSheet(existingSs?: GoogleAppsScript.Spreadsheet.Spreadsheet): {
  jsonStr: string;
  updatedAt: string;
  total: number;
} {
  const ss = openCatalogSpreadsheetForWeb(existingSs);
  const sheet = ss.getSheetByName(SHEET_NAMES.CATALOG);
  const updatedAt = formatVietnamTime(new Date());

  if (!sheet || sheet.getLastRow() <= 1) {
    return {
      jsonStr: serializeCatalogPayload([], updatedAt),
      updatedAt,
      total: 0,
    };
  }

  const values = sheet.getDataRange().getValues();
  const headers = (values[0] ?? []).map((cell) => String(cell ?? '').trim());
  const dataRows = values.slice(1);
  const tuples = extractActiveCatalogRows(headers, dataRows);
  return {
    jsonStr: serializeCatalogPayload(tuples, updatedAt),
    updatedAt,
    total: tuples.length,
  };
}

/**
 * Returns the compact catalog JSON string for the web app (using chunked CacheService).
 * Returning a JSON string avoids google.script.run's slow nested-array serialization.
 */
export function getCatalogImpl(): string {
  const version = getCacheVersion();
  const cached = readCachedCatalogJson(version);
  if (cached !== null) {
    return cached;
  }

  const built = buildCatalogFromSheet();
  writeCatalogCache(version, built.jsonStr, built.updatedAt, built.total);
  return built.jsonStr;
}

/**
 * Bumps CATALOG_CACHE_VERSION and warms the new cache immediately from the Catalog sheet.
 * Called after sync merge and from menu "CTN → Làm mới trang web".
 */
export function refreshCatalogCacheImpl(
  existingSs?: GoogleAppsScript.Spreadsheet.Spreadsheet,
): number {
  const nextVersion = String(Date.now());
  PropertiesService.getScriptProperties().setProperty(CATALOG_CACHE_VERSION_PROPERTY, nextVersion);
  const built = buildCatalogFromSheet(existingSs);
  writeCatalogCache(nextVersion, built.jsonStr, built.updatedAt, built.total);
  return built.total;
}
