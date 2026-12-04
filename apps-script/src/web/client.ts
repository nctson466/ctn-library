import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import { normalize } from '../../../src/shared/normalize';
import { parseQuery } from '../../../src/shared/search';
import { callOnceWithTimeout, callWithDeadline } from './async-guard';
import {
  CATALOG_VERSION_CHANGED_CODE,
  deserializeCatalogPayload,
  isValidDriveId,
  joinUtf8Chunks,
  parseBootstrapResponse,
} from './catalog-data';
import { readCatalogSnapshot, writeCatalogSnapshot } from './client-cache';
import {
  KIND_LABELS,
  SORT_MODES,
  buildClientIndex,
  buildDriveUrls,
  collectTopTags,
  computeContextualKindCounts,
  computeHighlightSegments,
  decodeFilterHash,
  encodeFilterHash,
  filterCatalog,
  filterTagList,
  formatSavedItemsForShare,
  formatSizeVN,
  isLargeFile,
  listChildFolders,
  shouldLoadThumbnail,
  type CatalogFilter,
  type ClientCatalogIndex,
  type IndexedItem,
  type SortMode,
  type TagCountInfo,
} from './search-engine';

interface GasRunnerMethods {
  getCatalog(): void;
  getCatalogBootstrap?(knownCacheVersion: string): void;
  getCatalogChunk?(cacheVersion: string, index: number): void;
}

declare const google:
  | {
      script?: {
        run?: {
          withSuccessHandler(fn: (res: string) => void): {
            withFailureHandler(fn: (err: unknown) => void): GasRunnerMethods;
          };
        };
        url?: {
          getLocation(fn: (loc: { hash?: string }) => void): void;
        };
        history?: {
          replace(state: unknown, params: Record<string, string>, hash?: string): void;
        };
      };
    }
  | undefined;

const PAGE_SIZE = 50;
const DEBOUNCE_MS = 120;
const LOCATION_TIMEOUT_MS = 1500;
const CATALOG_TIMEOUT_MS = 25_000;
const MAX_CONCURRENT_CHUNKS = 3;
const SAVED_STORAGE_KEY = 'ctn_saved_ids_v1';
const RECENT_STORAGE_KEY = 'ctn_recent_ids_v1';
const MAX_SAVED_IDS = 100;
const MAX_RECENT_IDS = 5;

/* Avoid literal "//" so Apps Script HtmlService never strips anything */
const SVG_NS = ['http:', '', 'www.w3.org', '2000', 'svg'].join('/');

type SvgChildSpec = readonly [tag: string, attrs: Readonly<Record<string, string>>];

export type IconName = FileKind | 'folder' | 'download' | 'bookmarkOutline' | 'bookmarkFilled';

const ICON_SPECS: Readonly<
  Record<IconName, { filled?: boolean; children: readonly SvgChildSpec[] }>
> = {
  audio: {
    children: [
      ['path', { d: 'M9 18V5l12-2v13' }],
      ['circle', { cx: '6', cy: '18', r: '3' }],
      ['circle', { cx: '18', cy: '16', r: '3' }],
    ],
  },
  video: {
    children: [
      ['rect', { x: '2', y: '5', width: '15', height: '14', rx: '2' }],
      ['polygon', { points: '23 7 17 12 23 17 23 7' }],
    ],
  },
  image: {
    children: [
      ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }],
      ['circle', { cx: '8.5', cy: '8.5', r: '1.5' }],
      ['path', { d: 'M21 15l-5-5L5 21' }],
    ],
  },
  pdf: {
    children: [
      ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
      ['polyline', { points: '14 2 14 8 20 8' }],
      ['line', { x1: '8', y1: '13', x2: '16', y2: '13' }],
      ['line', { x1: '8', y1: '17', x2: '16', y2: '17' }],
    ],
  },
  doc: {
    children: [
      ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
      ['polyline', { points: '14 2 14 8 20 8' }],
      ['line', { x1: '8', y1: '13', x2: '16', y2: '13' }],
    ],
  },
  other: {
    children: [
      ['path', { d: 'M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z' }],
      ['polyline', { points: '13 2 13 9 20 9' }],
    ],
  },
  folder: {
    children: [
      ['path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }],
    ],
  },
  download: {
    children: [
      ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
      ['polyline', { points: '7 10 12 15 17 10' }],
      ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }],
    ],
  },
  bookmarkOutline: {
    children: [['path', { d: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' }]],
  },
  bookmarkFilled: {
    filled: true,
    children: [['path', { d: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' }]],
  },
};

/**
 * Creates a static vector icon element using DOM APIs only (zero innerHTML).
 * Falls back cleanly to an aria-hidden <span> in minimal unit-test fake Documents.
 */
function createSvgIcon(name: IconName, doc: Document): HTMLElement {
  const wrap = doc.createElement('span');
  wrap.setAttribute('aria-hidden', 'true');

  if (typeof doc.createElementNS !== 'function') {
    return wrap;
  }

  const spec = ICON_SPECS[name];
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', spec.filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const [childTag, attrs] of spec.children) {
    const child = doc.createElementNS(SVG_NS, childTag);
    for (const key of Object.keys(attrs)) {
      child.setAttribute(key, attrs[key]!);
    }
    svg.appendChild(child);
  }

  wrap.appendChild(svg as unknown as HTMLElement);
  return wrap;
}

function appendHighlightedText(
  target: HTMLElement,
  text: string,
  tokens: readonly string[],
  doc: Document,
): void {
  if (tokens.length === 0) {
    target.textContent = text;
    return;
  }

  const segments = computeHighlightSegments(text, tokens);
  if (segments.length <= 1 && !segments[0]?.highlight) {
    target.textContent = text;
    return;
  }

  for (const seg of segments) {
    const el = doc.createElement(seg.highlight ? 'mark' : 'span');
    if (seg.highlight) {
      el.className = 'hl-mark';
    }
    el.textContent = seg.text;
    target.appendChild(el);
  }
}

export interface RenderRowOptions {
  onTagClick?: (tag: string) => void;
  onFolderClick?: (folder: string) => void;
  onOpenItem?: (item: IndexedItem) => void;
  onPreviewImage?: (item: IndexedItem, opener: HTMLElement) => void;
  onToggleSave?: (item: IndexedItem) => void;
  isSaved?: boolean;
  queryTokens?: readonly string[];
}

/**
 * Safely creates a Unified Compact Row DOM element using createElement / textContent / setAttribute only.
 * User-controlled strings (name, folder, tags, modifiedTime) are NEVER passed to innerHTML.
 */
export function renderResultRow(
  item: IndexedItem,
  optionsOrTagHandler: RenderRowOptions | ((tag: string) => void) = {},
  doc: Document = document,
): HTMLElement {
  const opts: RenderRowOptions =
    typeof optionsOrTagHandler === 'function'
      ? { onTagClick: optionsOrTagHandler }
      : optionsOrTagHandler;

  const urls = buildDriveUrls(item.id);
  const tokens = opts.queryTokens ?? [];
  const isSaved = Boolean(opts.isSaved);

  const row = doc.createElement('article');
  row.className = 'row-item';

  const content = doc.createElement('div');
  content.className = 'row-content';

  const isImage = item.kind === 'image';
  const thumb = doc.createElement(isImage ? 'button' : 'div');
  thumb.className = isImage
    ? `row-thumb row-thumb-btn kind-${item.kind}`
    : `row-thumb kind-${item.kind}`;

  if (isImage) {
    (thumb as HTMLButtonElement).type = 'button';
    thumb.setAttribute('aria-label', `Xem ảnh lớn: ${item.name}`);
    thumb.addEventListener('click', () => {
      opts.onPreviewImage?.(item, thumb);
    });
  }

  if (shouldLoadThumbnail(item.kind)) {
    const img = doc.createElement('img');
    img.setAttribute('src', urls.thumbnailUrl);
    img.setAttribute('alt', '');
    img.setAttribute('loading', 'lazy');
    img.addEventListener('error', () => {
      thumb.textContent = '';
      thumb.appendChild(createSvgIcon(item.kind, doc));
    });
    thumb.appendChild(img);
  } else {
    thumb.appendChild(createSvgIcon(item.kind, doc));
  }
  content.appendChild(thumb);

  const body = doc.createElement('div');
  body.className = 'row-body';

  const titleLink = doc.createElement('a');
  titleLink.className = 'row-title';
  titleLink.setAttribute('href', urls.viewUrl);
  titleLink.setAttribute('target', '_blank');
  titleLink.setAttribute('rel', 'noopener');
  appendHighlightedText(titleLink, item.name, tokens, doc);
  titleLink.addEventListener('click', () => {
    opts.onOpenItem?.(item);
  });
  body.appendChild(titleLink);

  const meta = doc.createElement('div');
  meta.className = 'row-meta';

  const kindPill = doc.createElement('span');
  kindPill.className = `kind-pill kind-${item.kind}`;
  kindPill.textContent = KIND_LABELS[item.kind];
  meta.appendChild(kindPill);

  const sizeLabel = formatSizeVN(item.sizeMB);
  if (sizeLabel) {
    const sizeSpan = doc.createElement('span');
    sizeSpan.className = 'size-text';
    sizeSpan.textContent = sizeLabel;
    meta.appendChild(sizeSpan);
  }

  if (item.folder) {
    const folderBtn = doc.createElement('button');
    folderBtn.type = 'button';
    folderBtn.className = 'row-folder-btn';
    folderBtn.setAttribute('title', 'Lọc toàn bộ file trong thư mục này');
    folderBtn.appendChild(createSvgIcon('folder', doc));
    const folderSpan = doc.createElement('span');
    folderSpan.textContent = item.folder;
    folderBtn.appendChild(folderSpan);
    folderBtn.addEventListener('click', () => {
      opts.onFolderClick?.(item.folder);
    });
    meta.appendChild(folderBtn);
  }

  body.appendChild(meta);

  if (item.autoTags.length > 0 || item.manualTags.length > 0) {
    const tagsWrap = doc.createElement('div');
    tagsWrap.className = 'row-tags';

    for (const tag of item.autoTags) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-pill';
      btn.textContent = tag;
      btn.addEventListener('click', () => opts.onTagClick?.(tag));
      tagsWrap.appendChild(btn);
    }
    for (const tag of item.manualTags) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-pill manual';
      btn.textContent = tag;
      btn.addEventListener('click', () => opts.onTagClick?.(tag));
      tagsWrap.appendChild(btn);
    }
    body.appendChild(tagsWrap);
  }

  if (isLargeFile(item.sizeMB)) {
    const note = doc.createElement('p');
    note.className = 'large-file-note';
    note.textContent = 'File lớn: Google sẽ hỏi xác nhận trước khi tải.';
    body.appendChild(note);
  }

  content.appendChild(body);
  row.appendChild(content);

  const actions = doc.createElement('div');
  actions.className = 'row-actions';

  const openLink = doc.createElement('a');
  openLink.className = 'btn-primary';
  openLink.setAttribute('href', urls.viewUrl);
  openLink.setAttribute('target', '_blank');
  openLink.setAttribute('rel', 'noopener');
  openLink.textContent = 'Mở';
  openLink.addEventListener('click', () => {
    opts.onOpenItem?.(item);
  });
  actions.appendChild(openLink);

  const downloadLink = doc.createElement('a');
  downloadLink.className = 'btn-icon';
  downloadLink.setAttribute('href', urls.downloadUrl);
  downloadLink.setAttribute('target', '_blank');
  downloadLink.setAttribute('rel', 'noopener');
  downloadLink.setAttribute('aria-label', `Tải về ${item.name}`);
  downloadLink.setAttribute('title', 'Tải về');
  downloadLink.appendChild(createSvgIcon('download', doc));
  actions.appendChild(downloadLink);

  const saveBtn = doc.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = isSaved ? 'btn-icon btn-save saved' : 'btn-icon btn-save';
  saveBtn.setAttribute(
    'aria-label',
    isSaved ? `Bỏ lưu ${item.name}` : `Lưu vào giỏ chuẩn bị lễ: ${item.name}`,
  );
  saveBtn.setAttribute('aria-pressed', isSaved ? 'true' : 'false');
  saveBtn.setAttribute('title', isSaved ? 'Bỏ lưu' : 'Lưu vào Giỏ chuẩn bị lễ');
  saveBtn.appendChild(createSvgIcon(isSaved ? 'bookmarkFilled' : 'bookmarkOutline', doc));
  saveBtn.addEventListener('click', () => {
    opts.onToggleSave?.(item);
  });
  actions.appendChild(saveBtn);

  row.appendChild(actions);
  return row;
}

export const renderResultCard = renderResultRow;

function readStoredIdList(key: string, maxItems: number): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: string[] = [];
    for (const entry of parsed) {
      if (typeof entry === 'string' && isValidDriveId(entry) && !result.includes(entry)) {
        result.push(entry);
        if (result.length >= maxItems) break;
      }
    }
    return result;
  } catch {
    return [];
  }
}

function writeStoredIdList(key: string, ids: readonly string[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* Ignore quota or restricted iframe storage errors */
  }
}

function copyTextSafe(text: string, onDone: (ok: boolean) => void): void {
  if (!text) {
    onDone(false);
    return;
  }

  const fallbackCopy = (): boolean => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => onDone(true))
      .catch(() => onDone(fallbackCopy()));
    return;
  }

  onDone(fallbackCopy());
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  return Array.from(nodes).filter((el) => !el.classList.contains('hidden'));
}

function initApp(): void {
  const appHeader = document.getElementById('appHeader');
  const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
  const clearSearchBtn = document.getElementById('clearSearchBtn') as HTMLButtonElement | null;
  const savedDrawerBtn = document.getElementById('savedDrawerBtn') as HTMLButtonElement | null;
  const savedCountBadge = document.getElementById('savedCountBadge');
  const discoveryStrip = document.getElementById('discoveryStrip');
  const quickSuggestRow = document.getElementById('quickSuggestRow');
  const quickChips = document.getElementById('quickChips');
  const recentRow = document.getElementById('recentRow');
  const recentList = document.getElementById('recentList');
  const resultCount = document.getElementById('resultCount');
  const kindChips = document.getElementById('kindChips');
  const openTagModalBtn = document.getElementById('openTagModalBtn') as HTMLButtonElement | null;
  const activeTagLabel = document.getElementById('activeTagLabel');
  const toggleFoldersBtn = document.getElementById('toggleFoldersBtn') as HTMLButtonElement | null;
  const shareFilterBtn = document.getElementById('shareFilterBtn') as HTMLButtonElement | null;
  const resetAllBtn = document.getElementById('resetAllBtn') as HTMLButtonElement | null;
  const sortSelect = document.getElementById('sortSelect') as HTMLSelectElement | null;
  const activeBadges = document.getElementById('activeBadges');
  const folderPanel = document.getElementById('folderPanel');
  const breadcrumbs = document.getElementById('breadcrumbs');
  const folderList = document.getElementById('folderList');
  const loadingBox = document.getElementById('loadingBox');
  const errorBox = document.getElementById('errorBox');
  const retryBtn = document.getElementById('retryBtn');
  const emptyBox = document.getElementById('emptyBox');
  const emptyResetBtn = document.getElementById('emptyResetBtn');
  const resultsList = document.getElementById('resultsList');
  const loadMoreWrap = document.getElementById('loadMoreWrap');
  const loadMoreBtn = document.getElementById('loadMoreBtn');
  const footerText = document.getElementById('footerText');
  const backToTopBtn = document.getElementById('backToTopBtn');
  const toastBox = document.getElementById('toastBox');

  /* Modals */
  const tagModal = document.getElementById('tagModal');
  const closeTagModalBtn = document.getElementById('closeTagModalBtn');
  const tagSearchInput = document.getElementById('tagSearchInput') as HTMLInputElement | null;
  const tagModalList = document.getElementById('tagModalList');

  const savedModal = document.getElementById('savedModal');
  const closeSavedModalBtn = document.getElementById('closeSavedModalBtn');
  const savedList = document.getElementById('savedList');
  const clearSavedBtn = document.getElementById('clearSavedBtn');
  const copySavedBtn = document.getElementById('copySavedBtn');

  const lightboxModal = document.getElementById('lightboxModal');
  const closeLightboxBtn = document.getElementById('closeLightboxBtn');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxFolder = document.getElementById('lightboxFolder');
  const lightboxImg = document.getElementById('lightboxImg') as HTMLImageElement | null;
  const lightboxDriveLink = document.getElementById(
    'lightboxDriveLink',
  ) as HTMLAnchorElement | null;
  const lightboxDownloadLink = document.getElementById(
    'lightboxDownloadLink',
  ) as HTMLAnchorElement | null;
  const prevImgBtn = document.getElementById('prevImgBtn');
  const nextImgBtn = document.getElementById('nextImgBtn');

  if (!searchInput || !resultsList || !loadingBox || !errorBox || !emptyBox) {
    return;
  }

  let catalogIndex: ClientCatalogIndex = {
    items: [],
    kindCounts: { audio: 0, video: 0, image: 0, pdf: 0, doc: 0, other: 0 },
  };
  let itemsById = new Map<string, IndexedItem>();
  let allTags: TagCountInfo[] = [];
  let filteredItems: IndexedItem[] = [];
  let currentQueryTokens: string[] = [];
  let renderedCount = 0;
  let foldersOpen = false;
  let debounceTimer: number | undefined;
  let toastTimer: number | undefined;

  let savedIds: string[] = readStoredIdList(SAVED_STORAGE_KEY, MAX_SAVED_IDS);
  let savedIdSet = new Set<string>(savedIds);
  let recentIds: string[] = readStoredIdList(RECENT_STORAGE_KEY, MAX_RECENT_IDS);

  let activeModal: HTMLElement | null = null;
  let modalOpener: HTMLElement | null = null;
  let lightboxImages: IndexedItem[] = [];
  let lightboxIdx = 0;

  const filter: CatalogFilter = {
    query: '',
    kind: '',
    tag: '',
    folder: '',
    sort: 'default',
  };

  function showToast(message: string): void {
    if (!toastBox) return;
    toastBox.textContent = message;
    toastBox.classList.remove('hidden');
    if (toastTimer !== undefined) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastBox.classList.add('hidden');
    }, 2400);
  }

  function openModal(
    modalEl: HTMLElement | null,
    opener: HTMLElement | null,
    initialFocusEl?: HTMLElement | null,
  ): void {
    if (!modalEl) return;
    activeModal = modalEl;
    modalOpener = opener;
    modalEl.classList.remove('hidden');
    const target = initialFocusEl ?? getFocusableElements(modalEl)[0];
    target?.focus();
  }

  function closeActiveModal(): void {
    if (!activeModal) return;
    activeModal.classList.add('hidden');
    const opener = modalOpener;
    activeModal = null;
    modalOpener = null;
    opener?.focus();
  }

  function syncSavedButtonUi(): void {
    const count = savedIds.length;
    if (savedDrawerBtn) {
      savedDrawerBtn.setAttribute('aria-label', `Giỏ chuẩn bị lễ, đã lưu ${count} mục`);
    }
    if (savedCountBadge) {
      savedCountBadge.textContent = String(count);
      savedCountBadge.classList.toggle('hidden', count <= 0);
    }
  }

  function syncUrlHash(): void {
    const hash = encodeFilterHash(filter);
    try {
      if (typeof google !== 'undefined' && google?.script?.history?.replace) {
        google.script.history.replace(null, {}, hash);
        return;
      }
      const nextUrl = hash ? `#${hash}` : window.location.pathname + window.location.search;
      window.history.replaceState(null, '', nextUrl);
    } catch {
      /* Ignore history errors in restricted frames */
    }
  }

  function hasActiveFilters(): boolean {
    return Boolean(
      filter.query.trim() ||
      filter.kind ||
      filter.tag ||
      filter.folder ||
      (filter.sort && filter.sort !== 'default'),
    );
  }

  function recordRecentOpen(item: IndexedItem): void {
    recentIds = [item.id, ...recentIds.filter((id) => id !== item.id)].slice(0, MAX_RECENT_IDS);
    writeStoredIdList(RECENT_STORAGE_KEY, recentIds);
    renderDiscoveryStrip();
  }

  function toggleSavedItem(item: IndexedItem): void {
    if (savedIdSet.has(item.id)) {
      savedIds = savedIds.filter((id) => id !== item.id);
      savedIdSet = new Set<string>(savedIds);
      showToast('Đã bỏ khỏi Giỏ chuẩn bị lễ');
    } else {
      savedIds = [...savedIds, item.id].slice(-MAX_SAVED_IDS);
      savedIdSet = new Set<string>(savedIds);
      showToast('Đã lưu vào Giỏ chuẩn bị lễ');
    }
    writeStoredIdList(SAVED_STORAGE_KEY, savedIds);
    syncSavedButtonUi();
    rerenderVisibleRows();
  }

  function renderDiscoveryStrip(): void {
    if (!discoveryStrip || !quickSuggestRow || !quickChips || !recentRow || !recentList) {
      return;
    }

    const isIdleBrowse = !filter.query.trim() && !filter.tag && !filter.folder;
    if (!isIdleBrowse || catalogIndex.items.length === 0) {
      discoveryStrip.classList.add('hidden');
      return;
    }

    /* Quick chips from top 5 real tags */
    quickChips.textContent = '';
    const suggestions = allTags.slice(0, 5);
    for (const s of suggestions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.textContent = s.label;
      btn.addEventListener('click', () => {
        filter.tag = s.label;
        applyFilters();
      });
      quickChips.appendChild(btn);
    }
    quickSuggestRow.classList.toggle('hidden', suggestions.length === 0);

    /* Recent items */
    recentList.textContent = '';
    const validRecent: IndexedItem[] = [];
    for (const id of recentIds) {
      const found = itemsById.get(id);
      if (found) validRecent.push(found);
    }

    for (const item of validRecent) {
      const urls = buildDriveUrls(item.id);
      const link = document.createElement('a');
      link.className = 'recent-link';
      link.setAttribute('href', urls.viewUrl);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener');
      link.textContent = item.name;
      recentList.appendChild(link);
    }
    recentRow.classList.toggle('hidden', validRecent.length === 0);

    const anyDiscovery = suggestions.length > 0 || validRecent.length > 0;
    discoveryStrip.classList.toggle('hidden', !anyDiscovery);
  }

  function createBentoTile(
    label: string,
    count: number,
    isActive: boolean,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    let cls = 'bento-tile';
    if (isActive) cls += ' active';
    else if (count === 0) cls += ' zero-matches';
    btn.className = cls;
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

    const labelEl = document.createElement('span');
    labelEl.className = 'tile-label';
    labelEl.textContent = label;
    btn.appendChild(labelEl);

    const countEl = document.createElement('span');
    countEl.className = 'tile-count';
    countEl.textContent = `${count} mục`;
    btn.appendChild(countEl);

    btn.addEventListener('click', onClick);
    return btn;
  }

  function renderKindChips(): void {
    if (!kindChips) return;
    kindChips.textContent = '';

    const contextual = computeContextualKindCounts(catalogIndex, filter);

    kindChips.appendChild(
      createBentoTile('Tất cả', contextual.total, filter.kind === '', () => {
        filter.kind = '';
        applyFilters();
      }),
    );

    for (const kind of FILE_KINDS) {
      if (catalogIndex.kindCounts[kind] <= 0) continue;
      kindChips.appendChild(
        createBentoTile(KIND_LABELS[kind], contextual.byKind[kind], filter.kind === kind, () => {
          filter.kind = filter.kind === kind ? '' : kind;
          applyFilters();
        }),
      );
    }
  }

  function renderActiveBadges(): void {
    if (activeTagLabel) {
      activeTagLabel.textContent = filter.tag || 'Tất cả';
    }
    if (sortSelect) {
      sortSelect.value = filter.sort ?? 'default';
    }
    if (!activeBadges) return;
    activeBadges.textContent = '';

    if (filter.tag) {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'active-badge';
      badge.textContent = `Tag: ${filter.tag} ×`;
      badge.addEventListener('click', () => {
        filter.tag = '';
        applyFilters();
      });
      activeBadges.appendChild(badge);
    }

    if (filter.folder) {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'active-badge';
      badge.textContent = `Thư mục: ${filter.folder} ×`;
      badge.addEventListener('click', () => {
        filter.folder = '';
        applyFilters();
      });
      activeBadges.appendChild(badge);
    }

    if (resetAllBtn) {
      resetAllBtn.classList.toggle('hidden', !hasActiveFilters());
    }
  }

  function renderFolders(): void {
    if (!folderPanel || !breadcrumbs || !folderList) return;
    const isVisible = foldersOpen || Boolean(filter.folder);
    folderPanel.classList.toggle('hidden', !isVisible);
    toggleFoldersBtn?.setAttribute('aria-expanded', isVisible ? 'true' : 'false');
    if (!isVisible) return;

    breadcrumbs.textContent = '';
    const rootBtn = document.createElement('button');
    rootBtn.type = 'button';
    rootBtn.className = filter.folder ? 'crumb-btn' : 'crumb-current';
    rootBtn.textContent = 'Kho CTN';
    if (filter.folder) {
      rootBtn.addEventListener('click', () => {
        filter.folder = '';
        applyFilters();
      });
    }
    breadcrumbs.appendChild(rootBtn);

    if (filter.folder) {
      const parts = filter.folder.split('/');
      let acc = '';
      parts.forEach((part, idx) => {
        const sep = document.createElement('span');
        sep.className = 'crumb-sep';
        sep.textContent = '›';
        breadcrumbs.appendChild(sep);

        acc = acc ? `${acc}/${part}` : part;
        const targetPath = acc;
        if (idx === parts.length - 1) {
          const cur = document.createElement('span');
          cur.className = 'crumb-current';
          cur.textContent = part;
          breadcrumbs.appendChild(cur);
        } else {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'crumb-btn';
          btn.textContent = part;
          btn.addEventListener('click', () => {
            filter.folder = targetPath;
            applyFilters();
          });
          breadcrumbs.appendChild(btn);
        }
      });
    }

    folderList.textContent = '';
    const children = listChildFolders(catalogIndex.items, filter.folder);
    if (children.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'folder-count';
      empty.textContent = 'Không có thư mục con.';
      folderList.appendChild(empty);
      return;
    }

    for (const child of children) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'folder-btn';

      const iconSpan = createSvgIcon('folder', document);
      iconSpan.className = 'folder-icon';
      btn.appendChild(iconSpan);

      const nameSpan = document.createElement('span');
      nameSpan.textContent = child.name;
      btn.appendChild(nameSpan);

      const countSpan = document.createElement('span');
      countSpan.className = 'folder-count';
      countSpan.textContent = `(${child.count})`;
      btn.appendChild(countSpan);

      btn.addEventListener('click', () => {
        filter.folder = child.fullPath;
        foldersOpen = true;
        applyFilters();
      });
      folderList.appendChild(btn);
    }
  }

  function openImageLightbox(targetItem: IndexedItem, opener: HTMLElement): void {
    lightboxImages = filteredItems.filter((it) => it.kind === 'image');
    const foundIdx = lightboxImages.findIndex((it) => it.id === targetItem.id);
    if (foundIdx < 0) {
      lightboxImages = [targetItem];
      lightboxIdx = 0;
    } else {
      lightboxIdx = foundIdx;
    }
    updateLightboxSlide();
    openModal(lightboxModal, opener, closeLightboxBtn ?? undefined);
  }

  function updateLightboxSlide(): void {
    const item = lightboxImages[lightboxIdx];
    if (!item) return;
    const urls = buildDriveUrls(item.id);
    if (lightboxTitle) lightboxTitle.textContent = item.name;
    if (lightboxFolder) lightboxFolder.textContent = item.folder || 'Kho CTN';
    if (lightboxImg) {
      lightboxImg.setAttribute('src', urls.previewLargeUrl);
      lightboxImg.setAttribute('alt', item.name);
    }
    if (lightboxDriveLink) {
      lightboxDriveLink.setAttribute('href', urls.viewUrl);
    }
    if (lightboxDownloadLink) {
      lightboxDownloadLink.setAttribute('href', urls.downloadUrl);
    }
    const multi = lightboxImages.length > 1;
    prevImgBtn?.classList.toggle('hidden', !multi);
    nextImgBtn?.classList.toggle('hidden', !multi);
  }

  function createRowElement(item: IndexedItem): HTMLElement {
    return renderResultRow(item, {
      queryTokens: currentQueryTokens,
      isSaved: savedIdSet.has(item.id),
      onTagClick: (tag) => {
        filter.tag = tag;
        applyFilters();
      },
      onFolderClick: (folder) => {
        filter.folder = folder;
        foldersOpen = true;
        applyFilters();
      },
      onOpenItem: recordRecentOpen,
      onPreviewImage: openImageLightbox,
      onToggleSave: toggleSavedItem,
    });
  }

  function rerenderVisibleRows(): void {
    if (!resultsList || filteredItems.length === 0) return;
    const count = Math.min(renderedCount, filteredItems.length);
    resultsList.textContent = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const item = filteredItems[i];
      if (item) {
        frag.appendChild(createRowElement(item));
      }
    }
    resultsList.appendChild(frag);
  }

  function appendMoreResults(): void {
    if (!resultsList || !loadMoreWrap) return;
    const nextEnd = Math.min(renderedCount + PAGE_SIZE, filteredItems.length);
    const frag = document.createDocumentFragment();
    for (let i = renderedCount; i < nextEnd; i++) {
      const item = filteredItems[i];
      if (item) {
        frag.appendChild(createRowElement(item));
      }
    }
    resultsList.appendChild(frag);
    renderedCount = nextEnd;

    const remaining = filteredItems.length - renderedCount;
    loadMoreWrap.classList.toggle('hidden', remaining <= 0);
    if (loadMoreBtn && remaining > 0) {
      loadMoreBtn.textContent = `Xem thêm (${Math.min(PAGE_SIZE, remaining)} / còn ${remaining})`;
    }
  }

  function applyFilters(): void {
    if (clearSearchBtn) {
      clearSearchBtn.classList.toggle('visible', filter.query.length > 0);
    }
    currentQueryTokens = parseQuery(filter.query);
    syncUrlHash();
    renderDiscoveryStrip();
    renderKindChips();
    renderActiveBadges();
    renderFolders();

    filteredItems = filterCatalog(catalogIndex, filter);
    renderedCount = 0;

    if (resultCount) {
      resultCount.textContent = `${filteredItems.length} kết quả`;
    }

    if (!resultsList || !emptyBox || !loadMoreWrap) return;
    resultsList.textContent = '';

    if (filteredItems.length === 0) {
      resultsList.classList.add('hidden');
      loadMoreWrap.classList.add('hidden');
      emptyBox.classList.remove('hidden');
      return;
    }

    emptyBox.classList.add('hidden');
    resultsList.classList.remove('hidden');
    appendMoreResults();
  }

  function resetAllFilters(): void {
    filter.query = '';
    filter.kind = '';
    filter.tag = '';
    filter.folder = '';
    filter.sort = 'default';
    if (searchInput) searchInput.value = '';
    if (sortSelect) sortSelect.value = 'default';
    applyFilters();
  }

  function renderTagModalOptions(tagQuery: string): void {
    if (!tagModalList) return;
    tagModalList.textContent = '';

    const activeKey = filter.tag ? normalize(filter.tag) : '';

    if (!tagQuery.trim()) {
      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = activeKey ? 'tag-option-btn' : 'tag-option-btn active';
      allBtn.textContent = 'Tất cả tag';
      allBtn.addEventListener('click', () => {
        filter.tag = '';
        closeActiveModal();
        applyFilters();
      });
      tagModalList.appendChild(allBtn);
    }

    const matches = filterTagList(allTags, tagQuery);
    if (matches.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'folder-count';
      empty.textContent = 'Không có tag khớp từ khóa.';
      tagModalList.appendChild(empty);
      return;
    }

    for (const t of matches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      let cls = t.isManual ? 'tag-option-btn manual' : 'tag-option-btn';
      if (activeKey && activeKey === t.key) {
        cls += ' active';
      }
      btn.className = cls;
      btn.textContent = `${t.label} (${t.count})`;
      btn.addEventListener('click', () => {
        filter.tag = t.label;
        closeActiveModal();
        applyFilters();
      });
      tagModalList.appendChild(btn);
    }
  }

  function renderSavedModalList(): void {
    if (!savedList) return;
    savedList.textContent = '';

    const savedItems: IndexedItem[] = [];
    for (const id of savedIds) {
      const found = itemsById.get(id);
      if (found) savedItems.push(found);
    }

    if (savedItems.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'modal-subtitle';
      empty.textContent =
        'Chưa có tài liệu nào. Hãy bấm biểu tượng đánh dấu ở bên phải mỗi dòng để gom vào giỏ.';
      savedList.appendChild(empty);
      return;
    }

    savedItems.forEach((item, idx) => {
      const urls = buildDriveUrls(item.id);
      const row = document.createElement('div');
      row.className = 'saved-row';

      const info = document.createElement('div');
      info.className = 'saved-row-info';

      const link = document.createElement('a');
      link.className = 'saved-row-title';
      link.setAttribute('href', urls.viewUrl);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener');
      link.textContent = `${idx + 1}. ${item.name}`;
      info.appendChild(link);

      if (item.folder) {
        const folderEl = document.createElement('div');
        folderEl.className = 'saved-row-folder';
        folderEl.textContent = item.folder;
        info.appendChild(folderEl);
      }
      row.appendChild(info);

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'saved-remove-btn';
      rmBtn.textContent = 'Bỏ';
      rmBtn.addEventListener('click', () => {
        toggleSavedItem(item);
        renderSavedModalList();
      });
      row.appendChild(rmBtn);

      savedList.appendChild(row);
    });
  }

  function showLoading(): void {
    loadingBox?.classList.remove('hidden');
    errorBox?.classList.add('hidden');
    emptyBox?.classList.add('hidden');
    resultsList?.classList.add('hidden');
    loadMoreWrap?.classList.add('hidden');
  }

  function showError(): void {
    loadingBox?.classList.add('hidden');
    errorBox?.classList.remove('hidden');
    resultsList?.classList.add('hidden');
    emptyBox?.classList.add('hidden');
    loadMoreWrap?.classList.add('hidden');
    if (resultCount) {
      resultCount.textContent = 'Lỗi tải dữ liệu';
    }
  }

  let hasRenderedCatalog = false;

  function applyCatalogRawJson(rawJson: string, isBackgroundRefresh: boolean): boolean {
    try {
      const payload = deserializeCatalogPayload(rawJson);
      const rows = payload.rows;
      const prevTargetCount = isBackgroundRefresh ? Math.max(PAGE_SIZE, renderedCount) : PAGE_SIZE;

      catalogIndex = buildClientIndex(rows);
      itemsById = new Map<string, IndexedItem>();
      for (const item of catalogIndex.items) {
        itemsById.set(item.id, item);
      }
      allTags = collectTopTags(catalogIndex.items, 150);
      hasRenderedCatalog = true;

      loadingBox?.classList.add('hidden');
      errorBox?.classList.add('hidden');
      if (footerText && payload?.updatedAt) {
        footerText.textContent = `Danh mục cập nhật lúc ${payload.updatedAt}`;
      }
      syncSavedButtonUi();
      applyFilters();

      while (renderedCount < prevTargetCount && renderedCount < filteredItems.length) {
        appendMoreResults();
      }
      return true;
    } catch {
      return false;
    }
  }

  function fetchSingleCatalogChunk(cacheVersion: string, chunkIndex: number): Promise<string> {
    return new Promise<string>((resolveChunk, rejectChunk) => {
      callWithDeadline<string>(
        (resolve, reject) => {
          const runner = google!
            .script!.run!.withSuccessHandler(resolve)
            .withFailureHandler(reject);
          if (typeof runner.getCatalogChunk !== 'function') {
            reject(new Error('Thiếu hàm getCatalogChunk trên máy chủ.'));
            return;
          }
          runner.getCatalogChunk(cacheVersion, chunkIndex);
        },
        CATALOG_TIMEOUT_MS,
        resolveChunk,
        rejectChunk,
      );
    });
  }

  function fetchAllRemainingChunks(
    cacheVersion: string,
    chunkCount: number,
    firstChunk: string,
  ): Promise<string> {
    const parts = new Array<string>(chunkCount).fill('');
    parts[0] = firstChunk;
    let nextIndex = 1;

    const runWorker = (): Promise<void> => {
      const current = nextIndex++;
      if (current >= chunkCount) {
        return Promise.resolve();
      }
      return fetchSingleCatalogChunk(cacheVersion, current).then((piece) => {
        parts[current] = piece;
        return runWorker();
      });
    };

    const workers: Promise<void>[] = [];
    const workerTotal = Math.min(MAX_CONCURRENT_CHUNKS, Math.max(0, chunkCount - 1));
    for (let w = 0; w < workerTotal; w++) {
      workers.push(runWorker());
    }
    return Promise.all(workers).then(() => joinUtf8Chunks(parts));
  }

  function fetchAndRevalidateFromServer(knownVersion: string, allowVersionRetry: boolean): void {
    if (typeof google === 'undefined' || !google?.script?.run) {
      if (!hasRenderedCatalog) {
        showError();
      }
      return;
    }

    callWithDeadline<string>(
      (resolve, reject) => {
        const runner = google.script!.run!.withSuccessHandler(resolve).withFailureHandler(reject);
        if (typeof runner.getCatalogBootstrap === 'function') {
          runner.getCatalogBootstrap(knownVersion);
        } else {
          runner.getCatalog();
        }
      },
      CATALOG_TIMEOUT_MS,
      (rawResponse) => {
        try {
          const boot = parseBootstrapResponse(rawResponse);

          if (boot.status === 'not_modified') {
            if (boot.updatedAt && footerText) {
              footerText.textContent = `Danh mục cập nhật lúc ${boot.updatedAt}`;
            }
            return;
          }

          if (boot.status === 'full') {
            const isBg = hasRenderedCatalog;
            if (applyCatalogRawJson(boot.payload, isBg)) {
              if (boot.cacheVersion) {
                void writeCatalogSnapshot({
                  cacheVersion: boot.cacheVersion,
                  updatedAt: boot.updatedAt,
                  rawJson: boot.payload,
                  savedAtMs: Date.now(),
                });
              }
            } else if (!hasRenderedCatalog) {
              showError();
            }
            return;
          }

          /* Multi-chunk assembly for giant libraries (> 1.8 MB compressed JSON) */
          fetchAllRemainingChunks(boot.cacheVersion, boot.chunkCount, boot.firstChunk)
            .then((assembledJson) => {
              const isBg = hasRenderedCatalog;
              if (applyCatalogRawJson(assembledJson, isBg)) {
                if (boot.cacheVersion) {
                  void writeCatalogSnapshot({
                    cacheVersion: boot.cacheVersion,
                    updatedAt: boot.updatedAt,
                    rawJson: assembledJson,
                    savedAtMs: Date.now(),
                  });
                }
              } else if (!hasRenderedCatalog) {
                showError();
              }
            })
            .catch((err: unknown) => {
              const msg = err instanceof Error ? err.message : String(err);
              if (allowVersionRetry && msg.includes(CATALOG_VERSION_CHANGED_CODE)) {
                fetchAndRevalidateFromServer('', false);
                return;
              }
              if (!hasRenderedCatalog) {
                showError();
              }
            });
        } catch {
          if (!hasRenderedCatalog) {
            showError();
          }
        }
      },
      () => {
        if (!hasRenderedCatalog) {
          showError();
        }
      },
    );
  }

  function loadCatalog(): void {
    if (!hasRenderedCatalog) {
      showLoading();
    }

    void readCatalogSnapshot().then((cached) => {
      let knownVersion = '';
      if (cached && !hasRenderedCatalog) {
        if (applyCatalogRawJson(cached.rawJson, false)) {
          knownVersion = cached.cacheVersion;
        }
      } else if (cached) {
        knownVersion = cached.cacheVersion;
      }
      fetchAndRevalidateFromServer(knownVersion, true);
    });
  }

  /* Wire UI Controls */
  searchInput.addEventListener('input', () => {
    filter.query = searchInput.value;
    if (debounceTimer !== undefined) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      applyFilters();
    }, DEBOUNCE_MS);
  });

  clearSearchBtn?.addEventListener('click', () => {
    filter.query = '';
    searchInput.value = '';
    searchInput.focus();
    applyFilters();
  });

  sortSelect?.addEventListener('change', () => {
    const val = sortSelect.value;
    filter.sort = (SORT_MODES as readonly string[]).includes(val) ? (val as SortMode) : 'default';
    applyFilters();
  });

  toggleFoldersBtn?.addEventListener('click', () => {
    foldersOpen = !foldersOpen;
    renderFolders();
  });

  shareFilterBtn?.addEventListener('click', () => {
    const hash = encodeFilterHash(filter);
    const shareValue = hash
      ? `${window.location.href.split('#')[0]}#${hash}`
      : window.location.href;
    copyTextSafe(shareValue, (ok) => {
      showToast(ok ? 'Đã sao chép liên kết bộ lọc' : 'Không thể tự sao chép trên trình duyệt này');
    });
  });

  openTagModalBtn?.addEventListener('click', () => {
    if (tagSearchInput) tagSearchInput.value = '';
    renderTagModalOptions('');
    openModal(tagModal, openTagModalBtn, tagSearchInput);
  });

  closeTagModalBtn?.addEventListener('click', closeActiveModal);
  tagSearchInput?.addEventListener('input', () => {
    renderTagModalOptions(tagSearchInput.value);
  });

  savedDrawerBtn?.addEventListener('click', () => {
    renderSavedModalList();
    openModal(savedModal, savedDrawerBtn, closeSavedModalBtn ?? undefined);
  });

  closeSavedModalBtn?.addEventListener('click', closeActiveModal);
  clearSavedBtn?.addEventListener('click', () => {
    savedIds = [];
    savedIdSet.clear();
    writeStoredIdList(SAVED_STORAGE_KEY, []);
    syncSavedButtonUi();
    renderSavedModalList();
    rerenderVisibleRows();
  });

  copySavedBtn?.addEventListener('click', () => {
    const savedItems: IndexedItem[] = [];
    for (const id of savedIds) {
      const found = itemsById.get(id);
      if (found) savedItems.push(found);
    }
    if (savedItems.length === 0) {
      showToast('Giỏ đang trống, hãy lưu ít nhất 1 mục trước');
      return;
    }
    const text = formatSavedItemsForShare(savedItems);
    copyTextSafe(text, (ok) => {
      closeActiveModal();
      showToast(
        ok
          ? `Đã chép danh sách ${savedItems.length} mục — dán ngay vào Zalo!`
          : 'Không thể sao chép tự động trên trình duyệt này',
      );
    });
  });

  closeLightboxBtn?.addEventListener('click', closeActiveModal);
  prevImgBtn?.addEventListener('click', () => {
    if (lightboxImages.length <= 1) return;
    lightboxIdx = (lightboxIdx - 1 + lightboxImages.length) % lightboxImages.length;
    updateLightboxSlide();
  });
  nextImgBtn?.addEventListener('click', () => {
    if (lightboxImages.length <= 1) return;
    lightboxIdx = (lightboxIdx + 1) % lightboxImages.length;
    updateLightboxSlide();
  });

  /* Scrim click to close modals */
  for (const backdrop of [tagModal, savedModal, lightboxModal]) {
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        closeActiveModal();
      }
    });
  }

  /* Modal focus trap + Escape + Lightbox arrows */
  document.addEventListener('keydown', (e) => {
    if (!activeModal) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeActiveModal();
      return;
    }

    if (activeModal === lightboxModal && lightboxImages.length > 1) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        lightboxIdx = (lightboxIdx - 1 + lightboxImages.length) % lightboxImages.length;
        updateLightboxSlide();
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        lightboxIdx = (lightboxIdx + 1) % lightboxImages.length;
        updateLightboxSlide();
        return;
      }
    }

    if (e.key === 'Tab') {
      const focusables = getFocusableElements(activeModal);
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  /* Collapsible sticky header + Back to top */
  window.addEventListener(
    'scroll',
    () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      appHeader?.classList.toggle('is-compact', y > 96);
      backToTopBtn?.classList.toggle('hidden', y < 260);
    },
    { passive: true },
  );

  backToTopBtn?.addEventListener('click', () => {
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  });

  resetAllBtn?.addEventListener('click', resetAllFilters);
  emptyResetBtn?.addEventListener('click', resetAllFilters);
  retryBtn?.addEventListener('click', loadCatalog);
  loadMoreBtn?.addEventListener('click', appendMoreResults);

  syncSavedButtonUi();

  /* Restore initial filter state from Apps Script iframe URL hash before loading */
  const startWithHash = (hash: string) => {
    const initial = decodeFilterHash(hash);
    filter.query = initial.query;
    filter.kind = initial.kind;
    filter.tag = initial.tag;
    filter.folder = initial.folder;
    filter.sort = initial.sort ?? 'default';
    searchInput.value = filter.query;
    if (sortSelect) sortSelect.value = filter.sort;
    if (filter.folder) {
      foldersOpen = true;
    }
    loadCatalog();
  };

  if (typeof google !== 'undefined' && google?.script?.url?.getLocation) {
    callOnceWithTimeout<string>(
      (resolve) => {
        google.script!.url!.getLocation((loc) => resolve(loc?.hash ?? ''));
      },
      LOCATION_TIMEOUT_MS,
      '',
      startWithHash,
    );
  } else {
    startWithHash(window.location.hash || '');
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}
