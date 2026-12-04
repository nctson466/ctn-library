import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import { ITEM_STATUS, fromSheetText } from '../sheet/schema';

export const CATALOG_PAYLOAD_VERSION = 2;
export const DEFAULT_CACHE_CHUNK_BYTES = 90_000;
export const DRIVE_ID_RE = /^[A-Za-z0-9_-]+$/;

/**
 * Compact tuple transmitted to the web client:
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

export interface CatalogPayload {
  v: number;
  updatedAt: string;
  rows: CatalogTuple[];
}

export interface CacheMeta {
  chunks: number;
  updatedAt: string;
  total: number;
}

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
 * Extracts active ("Đang có") rows from the Catalog sheet into compact tuples.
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

export function serializeCatalogPayload(rows: CatalogTuple[], updatedAt: string): string {
  const payload: CatalogPayload = {
    v: CATALOG_PAYLOAD_VERSION,
    updatedAt,
    rows,
  };
  return JSON.stringify(payload);
}

/**
 * Computes UTF-8 byte length of a JS string without depending on Node Buffer or TextEncoder
 * (works identically in Apps Script V8 and Node/Vitest).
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
      // Surrogate pair (4 UTF-8 bytes)
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Splits a JSON string into chunks whose UTF-8 byte size never exceeds maxBytes
 * (respecting Apps Script CacheService's 100 KB per-key limit without splitting surrogate pairs).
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
