import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import { normalize } from '../../../src/shared/normalize';
import { matchesTokens, parseQuery, toSearchText } from '../../../src/shared/search';
import { isValidDriveId, type CatalogTuple } from './catalog-data';

export const KIND_LABELS: Readonly<Record<FileKind, string>> = {
  audio: 'Nhạc',
  video: 'Video',
  image: 'Ảnh',
  pdf: 'PDF',
  doc: 'Tài liệu',
  other: 'Khác',
};

export const SORT_MODES = ['default', 'newest', 'name', 'size'] as const;
export type SortMode = (typeof SORT_MODES)[number];

export const LARGE_FILE_THRESHOLD_MB = 100;

export interface IndexedItem {
  id: string;
  name: string;
  kind: FileKind;
  folder: string;
  autoTags: string[];
  manualTags: string[];
  sizeMB: number | '';
  modifiedTime: string;
  searchText: string;
  nameSearchText: string;
  tagKeys: Set<string>;
}

export interface ClientCatalogIndex {
  items: IndexedItem[];
  kindCounts: Record<FileKind, number>;
}

export interface CatalogFilter {
  query: string;
  kind: FileKind | '';
  tag: string;
  folder: string;
  sort?: SortMode;
}

export interface ContextualKindCounts {
  total: number;
  byKind: Record<FileKind, number>;
}

export interface ChildFolderInfo {
  name: string;
  fullPath: string;
  count: number;
}

export interface TagCountInfo {
  label: string;
  key: string;
  count: number;
  isManual: boolean;
}

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

export interface DriveUrls {
  viewUrl: string;
  downloadUrl: string;
  thumbnailUrl: string;
  previewLargeUrl: string;
}

export function splitTagString(raw: string): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Builds the in-memory search index once after loading the catalog.
 * Drops rows with invalid Drive IDs and pre-sorts items by folder then name (Vietnamese).
 */
export function buildClientIndex(rows: readonly CatalogTuple[]): ClientCatalogIndex {
  const kindCounts: Record<FileKind, number> = {
    audio: 0,
    video: 0,
    image: 0,
    pdf: 0,
    doc: 0,
    other: 0,
  };

  const items: IndexedItem[] = [];
  for (const row of rows) {
    const [id, name, kind, folder, autoTagsRaw, manualTagsRaw, sizeMB, modifiedTime] = row;
    if (!id || !isValidDriveId(id) || !name) {
      continue;
    }

    const autoTags = splitTagString(autoTagsRaw);
    const manualTags = splitTagString(manualTagsRaw);
    const tagKeys = new Set<string>();
    for (const tag of autoTags) {
      const k = normalize(tag);
      if (k) tagKeys.add(k);
    }
    for (const tag of manualTags) {
      const k = normalize(tag);
      if (k) tagKeys.add(k);
    }

    const safeKind: FileKind = (FILE_KINDS as readonly string[]).includes(kind) ? kind : 'other';
    kindCounts[safeKind] += 1;

    items.push({
      id,
      name,
      kind: safeKind,
      folder: folder || '',
      autoTags,
      manualTags,
      sizeMB,
      modifiedTime: modifiedTime ? String(modifiedTime).trim() : '',
      searchText: toSearchText({
        name,
        folder,
        autoTags: autoTagsRaw,
        manualTags: manualTagsRaw,
      }),
      nameSearchText: normalize(name),
      tagKeys,
    });
  }

  // Pre-sort once by folder then name in Vietnamese locale so empty-query browsing needs no sort.
  const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });
  items.sort((a, b) => collator.compare(a.folder, b.folder) || collator.compare(a.name, b.name));

  return { items, kindCounts };
}

function applySortMode(items: IndexedItem[], sort: SortMode): IndexedItem[] {
  if (sort === 'default' || items.length <= 1) {
    return items;
  }

  const copy = items.slice();
  if (sort === 'newest') {
    copy.sort((a, b) => {
      if (a.modifiedTime && b.modifiedTime) {
        if (b.modifiedTime !== a.modifiedTime) {
          return b.modifiedTime > a.modifiedTime ? 1 : -1;
        }
        return 0;
      }
      if (a.modifiedTime) return -1;
      if (b.modifiedTime) return 1;
      return 0;
    });
    return copy;
  }

  if (sort === 'size') {
    copy.sort((a, b) => {
      const sizeA = typeof a.sizeMB === 'number' ? a.sizeMB : -1;
      const sizeB = typeof b.sizeMB === 'number' ? b.sizeMB : -1;
      if (sizeB !== sizeA) {
        return sizeB - sizeA;
      }
      return 0;
    });
    return copy;
  }

  // sort === 'name'
  const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });
  copy.sort((a, b) => collator.compare(a.name, b.name));
  return copy;
}

/**
 * Filters pre-indexed catalog items by query (prefix tokens), kind, tag, folder prefix,
 * and optional sort mode.
 * When sort is 'default' and a query is present, items matching all tokens in their file name
 * are ranked before items matching only via folder or tags (single O(N) pass).
 */
export function filterCatalog(index: ClientCatalogIndex, filter: CatalogFilter): IndexedItem[] {
  const tokens = parseQuery(filter.query);
  const wantKind = filter.kind;
  const wantTagKey = filter.tag ? normalize(filter.tag) : '';
  const wantFolder = filter.folder.trim();
  const folderPrefix = wantFolder ? `${wantFolder}/` : '';
  const sortMode: SortMode = filter.sort ?? 'default';

  if (tokens.length === 0) {
    const result: IndexedItem[] = [];
    for (const item of index.items) {
      if (wantKind && item.kind !== wantKind) continue;
      if (wantFolder && item.folder !== wantFolder && !item.folder.startsWith(folderPrefix)) {
        continue;
      }
      if (wantTagKey && !item.tagKeys.has(wantTagKey)) continue;
      result.push(item);
    }
    return applySortMode(result, sortMode);
  }

  const nameMatches: IndexedItem[] = [];
  const otherMatches: IndexedItem[] = [];

  for (const item of index.items) {
    if (wantKind && item.kind !== wantKind) continue;
    if (wantFolder && item.folder !== wantFolder && !item.folder.startsWith(folderPrefix)) {
      continue;
    }
    if (wantTagKey && !item.tagKeys.has(wantTagKey)) continue;
    if (!matchesTokens(item.searchText, tokens)) continue;

    if (matchesTokens(item.nameSearchText, tokens)) {
      nameMatches.push(item);
    } else {
      otherMatches.push(item);
    }
  }

  const combined = [...nameMatches, ...otherMatches];
  return applySortMode(combined, sortMode);
}

/**
 * Computes live item counts per FileKind matching the active query, tag, and folder
 * (ignoring filter.kind so all Bento tiles show contextual counts simultaneously).
 */
export function computeContextualKindCounts(
  index: ClientCatalogIndex,
  filter: Pick<CatalogFilter, 'query' | 'tag' | 'folder'>,
): ContextualKindCounts {
  const tokens = parseQuery(filter.query);
  const wantTagKey = filter.tag ? normalize(filter.tag) : '';
  const wantFolder = filter.folder.trim();
  const folderPrefix = wantFolder ? `${wantFolder}/` : '';

  const byKind: Record<FileKind, number> = {
    audio: 0,
    video: 0,
    image: 0,
    pdf: 0,
    doc: 0,
    other: 0,
  };
  let total = 0;

  for (const item of index.items) {
    if (wantFolder && item.folder !== wantFolder && !item.folder.startsWith(folderPrefix)) {
      continue;
    }
    if (wantTagKey && !item.tagKeys.has(wantTagKey)) continue;
    if (tokens.length > 0 && !matchesTokens(item.searchText, tokens)) continue;

    byKind[item.kind] += 1;
    total += 1;
  }

  return { total, byKind };
}

const COMBINING_MARK_RE = /^[\u0300-\u036f]+$/;
const ASCII_ALNUM_RE = /^[a-z0-9]+$/;

/**
 * Computes XSS-safe highlight segments for a Vietnamese string given normalized prefix tokens.
 * Handles both NFC and NFD Unicode strings without splitting base characters from combining marks.
 */
export function computeHighlightSegments(
  text: string,
  tokens: readonly string[],
): HighlightSegment[] {
  if (!text) {
    return [];
  }
  if (tokens.length === 0) {
    return [{ text, highlight: false }];
  }

  let normChars = '';
  const mapStart: number[] = [];
  const mapEnd: number[] = [];
  let prevSpace = true;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (COMBINING_MARK_RE.test(ch)) {
      if (mapEnd.length > 0 && !prevSpace) {
        mapEnd[mapEnd.length - 1] = i + 1;
      }
      continue;
    }

    const clean = ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase();

    if (ASCII_ALNUM_RE.test(clean)) {
      for (let k = 0; k < clean.length; k++) {
        normChars += clean[k]!;
        mapStart.push(i);
        mapEnd.push(i + 1);
      }
      prevSpace = false;
    } else if (!prevSpace) {
      normChars += ' ';
      mapStart.push(i);
      mapEnd.push(i + 1);
      prevSpace = true;
    }
  }

  if (!normChars) {
    return [{ text, highlight: false }];
  }

  const mask = new Uint8Array(text.length);
  let anyMatch = false;

  for (const tok of tokens) {
    if (!tok) continue;
    let pos = 0;
    while (pos <= normChars.length - tok.length) {
      const idx = normChars.indexOf(tok, pos);
      if (idx < 0) break;
      if (idx === 0 || normChars[idx - 1] === ' ') {
        const origFrom = mapStart[idx]!;
        const origTo = mapEnd[idx + tok.length - 1]!;
        for (let m = origFrom; m < origTo; m++) {
          mask[m] = 1;
          anyMatch = true;
        }
      }
      pos = idx + 1;
    }
  }

  if (!anyMatch) {
    return [{ text, highlight: false }];
  }

  const segments: HighlightSegment[] = [];
  let idx = 0;
  while (idx < text.length) {
    const isHighlighted = mask[idx] === 1;
    let end = idx + 1;
    while (end < text.length && (mask[end] === 1) === isHighlighted) {
      end++;
    }
    segments.push({
      text: text.slice(idx, end),
      highlight: isHighlighted,
    });
    idx = end;
  }

  return segments;
}

/**
 * Lists immediate child folders under currentFolder along with item counts inside each subtree.
 */
export function listChildFolders(
  items: readonly IndexedItem[],
  currentFolder: string,
): ChildFolderInfo[] {
  const prefix = currentFolder ? `${currentFolder}/` : '';
  const counts = new Map<string, number>();

  for (const item of items) {
    if (!item.folder) continue;
    if (prefix) {
      if (!item.folder.startsWith(prefix)) continue;
    }
    const rest = prefix ? item.folder.slice(prefix.length) : item.folder;
    if (!rest) continue;
    const slashIdx = rest.indexOf('/');
    const childName = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
    if (!childName) continue;
    counts.set(childName, (counts.get(childName) ?? 0) + 1);
  }

  const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });
  return Array.from(counts.entries())
    .map(([name, count]) => ({
      name,
      fullPath: currentFolder ? `${currentFolder}/${name}` : name,
      count,
    }))
    .sort((a, b) => collator.compare(a.name, b.name));
}

/**
 * Collects the most frequent tags across items (combining autoTags + manualTags),
 * deduplicated by normalized form, preserving first display spelling and whether it is manual.
 */
export function collectTopTags(items: readonly IndexedItem[], limit: number = 150): TagCountInfo[] {
  const map = new Map<string, { label: string; count: number; isManual: boolean }>();

  for (const item of items) {
    const seenInItem = new Set<string>();
    for (const label of item.autoTags) {
      const key = normalize(label);
      if (!key || seenInItem.has(key)) continue;
      seenInItem.add(key);
      const entry = map.get(key);
      if (entry) {
        entry.count += 1;
        entry.isManual = false;
      } else {
        map.set(key, { label, count: 1, isManual: false });
      }
    }
    for (const label of item.manualTags) {
      const key = normalize(label);
      if (!key || seenInItem.has(key)) continue;
      seenInItem.add(key);
      const entry = map.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        map.set(key, { label, count: 1, isManual: true });
      }
    }
  }

  const collator = new Intl.Collator('vi', { sensitivity: 'base' });
  return Array.from(map.entries())
    .map(([key, info]) => ({
      key,
      label: info.label,
      count: info.count,
      isManual: info.isManual,
    }))
    .sort((a, b) => b.count - a.count || collator.compare(a.label, b.label))
    .slice(0, limit);
}

/**
 * Filters a precomputed tag list by an unaccented user query string.
 */
export function filterTagList(tags: readonly TagCountInfo[], query: string): TagCountInfo[] {
  const tokens = parseQuery(query);
  if (tokens.length === 0) {
    return [...tags];
  }
  return tags.filter((t) => matchesTokens(t.key, tokens));
}

// Avoid literal "//" in client bundle because Apps Script HtmlService strips "//..." even inside strings.
const DRIVE_ORIGIN = ['https:', '', 'drive.google.com'].join('/');

export function buildDriveUrls(id: string): DriveUrls {
  if (!isValidDriveId(id)) {
    throw new Error(`Invalid Drive ID: ${id}`);
  }
  return {
    viewUrl: `${DRIVE_ORIGIN}/file/d/${id}/view`,
    downloadUrl: `${DRIVE_ORIGIN}/uc?export=download&id=${id}`,
    thumbnailUrl: `${DRIVE_ORIGIN}/thumbnail?id=${id}&sz=w320`,
    previewLargeUrl: `${DRIVE_ORIGIN}/thumbnail?id=${id}&sz=w1200`,
  };
}

export function shouldLoadThumbnail(kind: FileKind): boolean {
  return kind === 'image' || kind === 'video' || kind === 'pdf' || kind === 'doc';
}

export function formatSavedItemsForShare(items: readonly IndexedItem[]): string {
  if (items.length === 0) {
    return '';
  }
  const lines: string[] = ['DANH SÁCH TÀI LIỆU CHUẨN BỊ LỄ (KHO CTN):'];
  items.forEach((item, idx) => {
    const urls = buildDriveUrls(item.id);
    lines.push(`${idx + 1}. ${item.name}\n   ${urls.viewUrl}`);
  });
  return lines.join('\n');
}

export function formatSizeVN(sizeMB: number | ''): string {
  if (typeof sizeMB !== 'number' || !Number.isFinite(sizeMB) || sizeMB <= 0) {
    return '';
  }
  return `${sizeMB.toFixed(1).replace('.', ',')} MB`;
}

export function isLargeFile(sizeMB: number | ''): boolean {
  return typeof sizeMB === 'number' && sizeMB > LARGE_FILE_THRESHOLD_MB;
}

export function encodeFilterHash(filter: CatalogFilter): string {
  const params = new URLSearchParams();
  const q = filter.query.trim();
  if (q) params.set('q', q);
  if (filter.kind) params.set('k', filter.kind);
  if (filter.tag) params.set('t', filter.tag);
  if (filter.folder) params.set('f', filter.folder);
  if (filter.sort && filter.sort !== 'default') {
    params.set('s', filter.sort);
  }
  return params.toString();
}

export function decodeFilterHash(rawHash: string): CatalogFilter {
  const cleaned = rawHash.replace(/^#/, '').trim();
  const params = new URLSearchParams(cleaned);
  const rawKind = params.get('k') ?? '';
  const kind: FileKind | '' = (FILE_KINDS as readonly string[]).includes(rawKind)
    ? (rawKind as FileKind)
    : '';
  const rawSort = params.get('s') ?? '';
  const sort: SortMode = (SORT_MODES as readonly string[]).includes(rawSort)
    ? (rawSort as SortMode)
    : 'default';

  const decoded: CatalogFilter = {
    query: params.get('q') ?? '',
    kind,
    tag: params.get('t') ?? '',
    folder: params.get('f') ?? '',
  };
  if (sort !== 'default') {
    decoded.sort = sort;
  }
  return decoded;
}
