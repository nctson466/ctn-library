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

export const LARGE_FILE_THRESHOLD_MB = 100;

export interface IndexedItem {
  id: string;
  name: string;
  kind: FileKind;
  folder: string;
  autoTags: string[];
  manualTags: string[];
  sizeMB: number | '';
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
  tag: string; // display or normalized tag
  folder: string;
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
}

export interface DriveUrls {
  viewUrl: string;
  downloadUrl: string;
  thumbnailUrl: string;
}

function splitTagString(raw: string): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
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
    const [id, name, kind, folder, autoTagsRaw, manualTagsRaw, sizeMB] = row;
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

/**
 * Filters pre-indexed catalog items by query (prefix tokens), kind, tag, and folder prefix.
 * When a query is present, items matching all tokens in their file name are ranked before
 * items matching only via folder or tags (single O(N) pass, no per-keystroke sort).
 */
export function filterCatalog(index: ClientCatalogIndex, filter: CatalogFilter): IndexedItem[] {
  const tokens = parseQuery(filter.query);
  const wantKind = filter.kind;
  const wantTagKey = filter.tag ? normalize(filter.tag) : '';
  const wantFolder = filter.folder.trim();
  const folderPrefix = wantFolder ? `${wantFolder}/` : '';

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
    return result;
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

  return [...nameMatches, ...otherMatches];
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
 * deduplicated by normalized form and keeping first display spelling.
 */
export function collectTopTags(items: readonly IndexedItem[], limit: number = 80): TagCountInfo[] {
  const map = new Map<string, { label: string; count: number }>();

  for (const item of items) {
    const seenInItem = new Set<string>();
    const combined = [...item.autoTags, ...item.manualTags];
    for (const label of combined) {
      const key = normalize(label);
      if (!key || seenInItem.has(key)) continue;
      seenInItem.add(key);
      const entry = map.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        map.set(key, { label, count: 1 });
      }
    }
  }

  const collator = new Intl.Collator('vi', { sensitivity: 'base' });
  return Array.from(map.entries())
    .map(([key, info]) => ({ key, label: info.label, count: info.count }))
    .sort((a, b) => b.count - a.count || collator.compare(a.label, b.label))
    .slice(0, limit);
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
  };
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
  return params.toString();
}

export function decodeFilterHash(rawHash: string): CatalogFilter {
  const cleaned = rawHash.replace(/^#/, '').trim();
  const params = new URLSearchParams(cleaned);
  const rawKind = params.get('k') ?? '';
  const kind: FileKind | '' = (FILE_KINDS as readonly string[]).includes(rawKind)
    ? (rawKind as FileKind)
    : '';

  return {
    query: params.get('q') ?? '',
    kind,
    tag: params.get('t') ?? '',
    folder: params.get('f') ?? '',
  };
}
