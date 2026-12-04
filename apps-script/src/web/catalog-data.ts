import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import { ITEM_STATUS, fromSheetText } from '../sheet/schema';

export const CATALOG_PAYLOAD_VERSION = 3;
export const DEFAULT_CACHE_CHUNK_BYTES = 90_000;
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
