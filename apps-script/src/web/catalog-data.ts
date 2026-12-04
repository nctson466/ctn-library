import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import { ITEM_STATUS, fromSheetText } from '../sheet/schema';

export const CATALOG_PAYLOAD_VERSION = 3;
export const DEFAULT_CACHE_CHUNK_BYTES = 90_000;
export const DIRECT_RPC_MAX_BYTES = 1_800_000;
export const CACHE_CHUNKS_PER_RPC = 10;
export const CATALOG_VERSION_CHANGED_CODE = 'CATALOG_VERSION_CHANGED';
export const DRIVE_ID_RE = /^[A-Za-z0-9_-]+$/;

/**
 * Logical tuple used in-memory by server extraction and client indexing:
 * [id, name, kind, folder, autoTags, manualTags, sizeMB, modifiedTime?]
 */
export type CatalogTuple = [
  id: string,
  name: string,
  kind: FileKind,
  folder: string,
  autoTags: string,
  manualTags: string,
  sizeMB: number | '',
  modifiedTime?: string,
];

/**
 * Dictionary-compressed wire tuple (v3): replaces repeated folder and autoTags strings
 * with integer indices into payload.folders[] and payload.autoTags[], cutting JSON size ~65-75%.
 */
export type CompactWireTuple = [
  id: string,
  name: string,
  kind: FileKind,
  folderIdx: number,
  autoTagsIdx: number,
  manualTags: string,
  sizeMB: number | '',
  modifiedTime: string,
];

export interface CatalogPayloadV3 {
  v: 3;
  updatedAt: string;
  folders: string[];
  autoTags: string[];
  rows: CompactWireTuple[];
}

export interface LegacyCatalogPayload {
  v: 1 | 2;
  updatedAt: string;
  rows: CatalogTuple[];
}

export type CatalogPayload = CatalogPayloadV3 | LegacyCatalogPayload;

export interface DecodedCatalogPayload {
  v: number;
  updatedAt: string;
  rows: CatalogTuple[];
}

export interface CacheMeta {
  chunks: number;
  updatedAt: string;
  total: number;
  totalBytes?: number;
}

export type CatalogBootstrapResponse =
  | {
      status: 'not_modified';
      cacheVersion: string;
      updatedAt: string;
    }
  | {
      status: 'full';
      cacheVersion: string;
      updatedAt: string;
      payload: string;
    }
  | {
      status: 'chunked';
      cacheVersion: string;
      updatedAt: string;
      chunkCount: number;
      firstChunk: string;
    };

const VALID_KINDS = new Set<string>(FILE_KINDS);

export function isValidDriveId(id: string): boolean {
  return DRIVE_ID_RE.test(id);
}

function parseKind(raw: string): FileKind {
  return VALID_KINDS.has(raw) ? (raw as FileKind) : 'other';
}

function parseSizeMB(raw: unknown): number | '' {
  if (raw === null || raw === undefined || raw === '') {
    return '';
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? Number(num.toFixed(2)) : '';
}

/**
 * Extracts active ("Đang có") rows from the Catalog sheet into logical tuples.
 * Skips deleted rows and rows with missing/invalid Drive IDs.
 */
export function extractActiveCatalogRows(
  headers: readonly string[],
  dataRows: readonly (readonly unknown[])[],
): CatalogTuple[] {
  const trimmedHeaders = headers.map((h) => String(h ?? '').trim());
  const idxId = trimmedHeaders.indexOf('Drive ID');
  const idxName = trimmedHeaders.indexOf('Tên');
  const idxKind = trimmedHeaders.indexOf('Loại');
  const idxFolder = trimmedHeaders.indexOf('Thư mục');
  const idxAutoTags = trimmedHeaders.indexOf('Tag tự động');
  const idxManualTags = trimmedHeaders.indexOf('Tag thêm');
  const idxSize = trimmedHeaders.indexOf('Kích thước (MB)');
  const idxModified = trimmedHeaders.indexOf('Sửa lần cuối');
  const idxStatus = trimmedHeaders.indexOf('Trạng thái');

  if (idxId < 0 || idxName < 0) {
    return [];
  }

  const tuples: CatalogTuple[] = [];
  for (const row of dataRows) {
    const id = fromSheetText(row[idxId]).trim();
    if (!id || !isValidDriveId(id)) {
      continue;
    }
    const status = idxStatus >= 0 ? fromSheetText(row[idxStatus]).trim() : ITEM_STATUS.ACTIVE;
    if (status === ITEM_STATUS.DELETED) {
      continue;
    }

    const name = fromSheetText(row[idxName]).trim();
    if (!name) {
      continue;
    }

    const modifiedTime = idxModified >= 0 ? fromSheetText(row[idxModified]).trim() : '';

    tuples.push([
      id,
      name,
      idxKind >= 0 ? parseKind(fromSheetText(row[idxKind]).trim()) : 'other',
      idxFolder >= 0 ? fromSheetText(row[idxFolder]).trim() : '',
      idxAutoTags >= 0 ? fromSheetText(row[idxAutoTags]).trim() : '',
      idxManualTags >= 0 ? fromSheetText(row[idxManualTags]).trim() : '',
      idxSize >= 0 ? parseSizeMB(row[idxSize]) : '',
      modifiedTime,
    ]);
  }

  return tuples;
}

/**
 * Computes a fast, deterministic 64-bit content version (`v3_<h1>_<h2>_<count>`) over active tuples
 * (excluding wall-clock `updatedAt`), so hourly no-op checks keep client IndexedDB caches warm!
 */
export function computeCatalogContentHash(rows: readonly CatalogTuple[]): string {
  let h1 = 0xdeadbeef ^ rows.length;
  let h2 = 0x41c6ce57 ^ rows.length;

  const feedString = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ 0x1f, 2654435761);
    h2 = Math.imul(h2 ^ 0x1f, 1597334677);
  };

  for (const row of rows) {
    feedString(row[0]);
    feedString(row[1]);
    feedString(row[2]);
    feedString(row[3]);
    feedString(row[4]);
    feedString(row[5]);
    feedString(String(row[6]));
    feedString(row[7] ?? '');
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `v${CATALOG_PAYLOAD_VERSION}_${hex1}${hex2}_${rows.length}`;
}

/**
 * Serializes logical CatalogTuples into a dictionary-compressed v3 JSON string.
 */
export function serializeCatalogPayload(rows: CatalogTuple[], updatedAt: string): string {
  const folders: string[] = [];
  const folderIndexMap = new Map<string, number>();

  const autoTags: string[] = [];
  const autoTagIndexMap = new Map<string, number>();

  const internString = (val: string, list: string[], map: Map<string, number>): number => {
    const existing = map.get(val);
    if (existing !== undefined) {
      return existing;
    }
    const idx = list.length;
    list.push(val);
    map.set(val, idx);
    return idx;
  };

  const wireRows: CompactWireTuple[] = rows.map(
    ([id, name, kind, folder, autoTagsRaw, manualTags, sizeMB, modifiedTime]) => [
      id,
      name,
      kind,
      internString(folder, folders, folderIndexMap),
      internString(autoTagsRaw, autoTags, autoTagIndexMap),
      manualTags,
      sizeMB,
      modifiedTime ?? '',
    ],
  );

  const payload: CatalogPayloadV3 = {
    v: CATALOG_PAYLOAD_VERSION,
    updatedAt,
    folders,
    autoTags,
    rows: wireRows,
  };
  return JSON.stringify(payload);
}

/**
 * Decodes either a v3 dictionary-compressed JSON payload or a legacy v1/v2 payload
 * back into logical CatalogTuples.
 */
export function deserializeCatalogPayload(rawJson: string): DecodedCatalogPayload {
  const parsed = JSON.parse(rawJson) as Partial<CatalogPayloadV3> & { rows?: unknown[] };
  const v = typeof parsed?.v === 'number' ? parsed.v : 1;
  const updatedAt = typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : '';
  const rawRows = Array.isArray(parsed?.rows) ? parsed.rows : [];

  if (v >= 3 && Array.isArray(parsed.folders) && Array.isArray(parsed.autoTags)) {
    const folders = parsed.folders;
    const autoTags = parsed.autoTags;
    const expanded: CatalogTuple[] = [];

    for (const entry of rawRows) {
      if (!Array.isArray(entry)) continue;
      const [id, name, kind, folderIdx, autoTagsIdx, manualTags, sizeMB, modifiedTime] =
        entry as CompactWireTuple;
      expanded.push([
        String(id ?? ''),
        String(name ?? ''),
        parseKind(String(kind ?? 'other')),
        typeof folderIdx === 'number' ? (folders[folderIdx] ?? '') : String(folderIdx ?? ''),
        typeof autoTagsIdx === 'number' ? (autoTags[autoTagsIdx] ?? '') : String(autoTagsIdx ?? ''),
        String(manualTags ?? ''),
        sizeMB === '' || typeof sizeMB === 'number' ? sizeMB : '',
        modifiedTime ? String(modifiedTime) : '',
      ]);
    }

    return { v, updatedAt, rows: expanded };
  }

  return {
    v,
    updatedAt,
    rows: rawRows as CatalogTuple[],
  };
}

/**
 * Computes UTF-8 byte length of a JS string without depending on Node Buffer or TextEncoder.
 */
export function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Splits a JSON string into chunks whose UTF-8 byte size never exceeds maxBytes.
 */
export function splitUtf8Chunks(
  text: string,
  maxBytes: number = DEFAULT_CACHE_CHUNK_BYTES,
): string[] {
  if (!text) {
    return [''];
  }
  const chunks: string[] = [];
  let start = 0;
  let currentBytes = 0;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let charLen = 1;
    let charBytes = 1;

    if (code < 0x80) {
      charBytes = 1;
    } else if (code < 0x800) {
      charBytes = 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      charLen = 2;
      charBytes = 4;
    } else {
      charBytes = 3;
    }

    if (currentBytes + charBytes > maxBytes && i > start) {
      chunks.push(text.slice(start, i));
      start = i;
      currentBytes = 0;
    }

    currentBytes += charBytes;
    if (charLen === 2) {
      i++;
    }
  }

  if (start < text.length) {
    chunks.push(text.slice(start));
  }

  return chunks;
}

export function joinUtf8Chunks(chunks: readonly string[]): string {
  return chunks.join('');
}

export function buildCacheMetaKey(version: string): string {
  return `catalog:p${CATALOG_PAYLOAD_VERSION}:${version}:meta`;
}

export function buildCacheChunkKey(version: string, index: number): string {
  return `catalog:p${CATALOG_PAYLOAD_VERSION}:${version}:${index}`;
}

export function computeRpcChunkCount(
  cacheChunkCount: number,
  cacheChunksPerRpc: number = CACHE_CHUNKS_PER_RPC,
): number {
  if (cacheChunkCount <= 0) {
    return 1;
  }
  return Math.max(1, Math.ceil(cacheChunkCount / Math.max(1, cacheChunksPerRpc)));
}

export function sliceCacheChunksForRpc(
  cacheChunks: readonly string[],
  rpcIndex: number,
  cacheChunksPerRpc: number = CACHE_CHUNKS_PER_RPC,
): string {
  const step = Math.max(1, cacheChunksPerRpc);
  const start = rpcIndex * step;
  if (start < 0 || start >= cacheChunks.length) {
    return '';
  }
  return cacheChunks.slice(start, start + step).join('');
}

/**
 * Pure builder for the `getCatalogBootstrap` RPC response:
 * - Returns `not_modified` (~80 bytes) when `knownCacheVersion` matches `cacheVersion`.
 * - Returns `full` in a single round-trip when total UTF-8 byte length <= `maxDirectBytes` (~1.8 MB).
 * - Returns `chunked` (with `firstChunk` inline) when total size exceeds `maxDirectBytes`,
 *   preventing large 50,000+ file libraries from hitting Apps Script's 6 MB RPC ceiling.
 */
export function createBootstrapResponseFromCacheChunks(params: {
  cacheVersion: string;
  updatedAt: string;
  cacheChunks: readonly string[];
  totalBytes?: number;
  knownCacheVersion?: string;
  maxDirectBytes?: number;
  cacheChunksPerRpc?: number;
}): CatalogBootstrapResponse {
  const {
    cacheVersion,
    updatedAt,
    cacheChunks,
    knownCacheVersion,
    maxDirectBytes = DIRECT_RPC_MAX_BYTES,
    cacheChunksPerRpc = CACHE_CHUNKS_PER_RPC,
  } = params;

  if (knownCacheVersion && cacheVersion && knownCacheVersion === cacheVersion) {
    return {
      status: 'not_modified',
      cacheVersion,
      updatedAt,
    };
  }

  const computedBytes =
    params.totalBytes ?? cacheChunks.reduce((sum, part) => sum + utf8ByteLength(part), 0);

  if (computedBytes <= maxDirectBytes || cacheChunks.length <= 1) {
    return {
      status: 'full',
      cacheVersion,
      updatedAt,
      payload: joinUtf8Chunks(cacheChunks),
    };
  }

  const chunkCount = computeRpcChunkCount(cacheChunks.length, cacheChunksPerRpc);
  if (chunkCount <= 1) {
    return {
      status: 'full',
      cacheVersion,
      updatedAt,
      payload: joinUtf8Chunks(cacheChunks),
    };
  }

  return {
    status: 'chunked',
    cacheVersion,
    updatedAt,
    chunkCount,
    firstChunk: sliceCacheChunksForRpc(cacheChunks, 0, cacheChunksPerRpc),
  };
}

/**
 * Decodes a server bootstrap JSON string (or falls back gracefully if given a legacy raw v1-v3 catalog JSON).
 */
export function parseBootstrapResponse(rawResponse: string): CatalogBootstrapResponse {
  const parsed = JSON.parse(rawResponse) as Partial<CatalogBootstrapResponse> & {
    v?: number;
    rows?: unknown[];
    updatedAt?: string;
  };

  if (parsed && parsed.status === 'not_modified') {
    return {
      status: 'not_modified',
      cacheVersion: typeof parsed.cacheVersion === 'string' ? parsed.cacheVersion : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  }

  if (parsed && parsed.status === 'full' && typeof parsed.payload === 'string') {
    return {
      status: 'full',
      cacheVersion: typeof parsed.cacheVersion === 'string' ? parsed.cacheVersion : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      payload: parsed.payload,
    };
  }

  if (
    parsed &&
    parsed.status === 'chunked' &&
    typeof parsed.chunkCount === 'number' &&
    typeof parsed.firstChunk === 'string'
  ) {
    return {
      status: 'chunked',
      cacheVersion: typeof parsed.cacheVersion === 'string' ? parsed.cacheVersion : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      chunkCount: parsed.chunkCount,
      firstChunk: parsed.firstChunk,
    };
  }

  /* Legacy getCatalog() raw CatalogPayload string fallback */
  return {
    status: 'full',
    cacheVersion: '',
    updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : '',
    payload: rawResponse,
  };
}
