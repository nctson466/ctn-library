import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import { callOnceWithTimeout, callWithDeadline } from './async-guard';
import type { CatalogPayload } from './catalog-data';
import {
  KIND_LABELS,
  buildClientIndex,
  buildDriveUrls,
  collectTopTags,
  decodeFilterHash,
  encodeFilterHash,
  filterCatalog,
  formatSizeVN,
  isLargeFile,
  listChildFolders,
  type CatalogFilter,
  type ClientCatalogIndex,
  type IndexedItem,
} from './search-engine';

declare const google:
  | {
      script?: {
        run?: {
          withSuccessHandler(fn: (res: string) => void): {
            withFailureHandler(fn: (err: unknown) => void): {
              getCatalog(): void;
            };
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

// Static hardcoded SVG icons only (never populated with user data)
const KIND_SVGS: Readonly<Record<FileKind, string>> = {
  audio:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  video:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="15" height="14" rx="2"/><polygon points="23 7 17 12 23 17 23 7"/></svg>',
  image:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/></svg>',
  other:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>',
};

const FOLDER_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';

function createIconFallback(kind: FileKind, doc: Document): HTMLElement {
  const span = doc.createElement('span');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = KIND_SVGS[kind] ?? KIND_SVGS.other;
  return span;
}

/**
 * Safely creates a two-tier Editorial result card DOM element using
 * textContent / createElement / setAttribute only.
 * User-controlled strings (name, folder, tags) are NEVER passed to innerHTML.
 */
export function renderResultCard(
  item: IndexedItem,
  onTagClick: (tag: string) => void,
  doc: Document = document,
): HTMLElement {
  const urls = buildDriveUrls(item.id);
  const card = doc.createElement('article');
  card.className = 'card';

  const main = doc.createElement('div');
  main.className = 'card-main';

  const top = doc.createElement('div');
  top.className = 'card-top';

  // Thumbnail with fallback to static SVG icon on error
  const thumb = doc.createElement('div');
  thumb.className = `card-thumb kind-${item.kind}`;
  const img = doc.createElement('img');
  img.setAttribute('src', urls.thumbnailUrl);
  img.setAttribute('alt', '');
  img.setAttribute('loading', 'lazy');
  img.addEventListener('error', () => {
    thumb.textContent = '';
    thumb.appendChild(createIconFallback(item.kind, doc));
  });
  thumb.appendChild(img);
  top.appendChild(thumb);

  // Body
  const body = doc.createElement('div');
  body.className = 'card-body';

  const kicker = doc.createElement('div');
  kicker.className = 'card-kicker';

  const kindPill = doc.createElement('span');
  kindPill.className = `kind-pill kind-${item.kind}`;
  kindPill.textContent = KIND_LABELS[item.kind];
  kicker.appendChild(kindPill);

  const sizeLabel = formatSizeVN(item.sizeMB);
  if (sizeLabel) {
    const sizeSpan = doc.createElement('span');
    sizeSpan.className = 'size-text';
    sizeSpan.textContent = sizeLabel;
    kicker.appendChild(sizeSpan);
  }
  body.appendChild(kicker);

  const title = doc.createElement('h2');
  title.className = 'card-title';
  title.textContent = item.name;
  body.appendChild(title);

  if (item.folder) {
    const folderEl = doc.createElement('div');
    folderEl.className = 'card-folder';
    folderEl.textContent = item.folder;
    body.appendChild(folderEl);
  }

  top.appendChild(body);
  main.appendChild(top);

  if (item.autoTags.length > 0 || item.manualTags.length > 0) {
    const tagsWrap = doc.createElement('div');
    tagsWrap.className = 'card-tags';

    for (const tag of item.autoTags) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-pill';
      btn.textContent = tag;
      btn.addEventListener('click', () => onTagClick(tag));
      tagsWrap.appendChild(btn);
    }
    for (const tag of item.manualTags) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-pill manual';
      btn.textContent = tag;
      btn.addEventListener('click', () => onTagClick(tag));
      tagsWrap.appendChild(btn);
    }
    main.appendChild(tagsWrap);
  }

  if (isLargeFile(item.sizeMB)) {
    const note = doc.createElement('p');
    note.className = 'large-file-note';
    note.textContent = 'File lớn: Google sẽ hỏi xác nhận trước khi tải.';
    main.appendChild(note);
  }

  card.appendChild(main);

  // Split editorial footer action bar
  const foot = doc.createElement('div');
  foot.className = 'card-foot';

  const openLink = doc.createElement('a');
  openLink.className = 'btn-action btn-primary';
  openLink.setAttribute('href', urls.viewUrl);
  openLink.setAttribute('target', '_blank');
  openLink.setAttribute('rel', 'noopener');
  openLink.textContent = 'Mở file';
  foot.appendChild(openLink);

  const downloadLink = doc.createElement('a');
  downloadLink.className = 'btn-action btn-secondary';
  downloadLink.setAttribute('href', urls.downloadUrl);
  downloadLink.setAttribute('target', '_blank');
  downloadLink.setAttribute('rel', 'noopener');
  downloadLink.textContent = 'Tải về';
  foot.appendChild(downloadLink);

  card.appendChild(foot);
  return card;
}

function initApp(): void {
  const searchInput = document.getElementById('searchInput') as HTMLInputElement | null;
  const clearSearchBtn = document.getElementById('clearSearchBtn') as HTMLButtonElement | null;
  const resultCount = document.getElementById('resultCount');
  const kindChips = document.getElementById('kindChips');
  const tagSelect = document.getElementById('tagSelect') as HTMLSelectElement | null;
  const toggleFoldersBtn = document.getElementById('toggleFoldersBtn') as HTMLButtonElement | null;
  const resetAllBtn = document.getElementById('resetAllBtn') as HTMLButtonElement | null;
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

  if (!searchInput || !resultsList || !loadingBox || !errorBox || !emptyBox) {
    return;
  }

  let catalogIndex: ClientCatalogIndex = {
    items: [],
    kindCounts: { audio: 0, video: 0, image: 0, pdf: 0, doc: 0, other: 0 },
  };
  let filteredItems: IndexedItem[] = [];
  let renderedCount = 0;
  let foldersOpen = false;
  let debounceTimer: number | undefined;

  const filter: CatalogFilter = {
    query: '',
    kind: '',
    tag: '',
    folder: '',
  };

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
      // Ignore history errors in restricted frames
    }
  }

  function hasActiveFilters(): boolean {
    return Boolean(filter.query.trim() || filter.kind || filter.tag || filter.folder);
  }

  function createBentoTile(label: string, count: number, isActive: boolean, onClick: () => void) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isActive ? 'bento-tile active' : 'bento-tile';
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

    kindChips.appendChild(
      createBentoTile('Tất cả', catalogIndex.items.length, filter.kind === '', () => {
        filter.kind = '';
        applyFilters();
      }),
    );

    for (const kind of FILE_KINDS) {
      const count = catalogIndex.kindCounts[kind];
      if (count <= 0) continue; // Hide kind tile with 0 files
      kindChips.appendChild(
        createBentoTile(KIND_LABELS[kind], count, filter.kind === kind, () => {
          filter.kind = filter.kind === kind ? '' : kind;
          applyFilters();
        }),
      );
    }
  }

  function renderTagOptions(): void {
    if (!tagSelect) return;
    tagSelect.textContent = '';

    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = 'Tất cả tag';
    tagSelect.appendChild(defaultOpt);

    const topTags = collectTopTags(catalogIndex.items, 100);
    for (const t of topTags) {
      const opt = document.createElement('option');
      opt.value = t.label;
      opt.textContent = `${t.label} (${t.count})`;
      tagSelect.appendChild(opt);
    }
    tagSelect.value = filter.tag;
  }

  function renderActiveBadges(): void {
    if (!activeBadges) return;
    activeBadges.textContent = '';

    if (filter.tag) {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'active-badge';
      badge.textContent = `Tag: ${filter.tag} ×`;
      badge.addEventListener('click', () => {
        filter.tag = '';
        if (tagSelect) tagSelect.value = '';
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

      const iconSpan = document.createElement('span');
      iconSpan.className = 'folder-icon';
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.innerHTML = FOLDER_SVG;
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

  function handleTagClick(tag: string): void {
    filter.tag = tag;
    if (tagSelect) {
      tagSelect.value = tag;
    }
    applyFilters();
  }

  function appendMoreResults(): void {
    if (!resultsList || !loadMoreWrap) return;
    const nextEnd = Math.min(renderedCount + PAGE_SIZE, filteredItems.length);
    const frag = document.createDocumentFragment();
    for (let i = renderedCount; i < nextEnd; i++) {
      const item = filteredItems[i];
      if (item) {
        frag.appendChild(renderResultCard(item, handleTagClick));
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
    syncUrlHash();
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
    if (searchInput) searchInput.value = '';
    if (tagSelect) tagSelect.value = '';
    applyFilters();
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

  function loadCatalog(): void {
    showLoading();

    const onSuccess = (rawJson: string) => {
      try {
        const payload = JSON.parse(rawJson) as CatalogPayload;
        const rows = Array.isArray(payload?.rows) ? payload.rows : [];
        catalogIndex = buildClientIndex(rows);
        loadingBox?.classList.add('hidden');
        errorBox?.classList.add('hidden');
        if (footerText && payload?.updatedAt) {
          footerText.textContent = `Danh mục cập nhật lúc ${payload.updatedAt}`;
        }
        renderTagOptions();
        applyFilters();
      } catch {
        showError();
      }
    };

    if (typeof google !== 'undefined' && google?.script?.run) {
      callWithDeadline<string>(
        (resolve, reject) => {
          google.script!.run!.withSuccessHandler(resolve).withFailureHandler(reject).getCatalog();
        },
        CATALOG_TIMEOUT_MS,
        onSuccess,
        () => showError(),
      );
    } else {
      showError();
    }
  }

  // Event listeners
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

  tagSelect?.addEventListener('change', () => {
    filter.tag = tagSelect.value;
    applyFilters();
  });

  toggleFoldersBtn?.addEventListener('click', () => {
    foldersOpen = !foldersOpen;
    renderFolders();
  });

  resetAllBtn?.addEventListener('click', resetAllFilters);
  emptyResetBtn?.addEventListener('click', resetAllFilters);
  retryBtn?.addEventListener('click', loadCatalog);
  loadMoreBtn?.addEventListener('click', appendMoreResults);

  // Restore initial filter state from Apps Script iframe URL hash before loading
  const startWithHash = (hash: string) => {
    const initial = decodeFilterHash(hash);
    filter.query = initial.query;
    filter.kind = initial.kind;
    filter.tag = initial.tag;
    filter.folder = initial.folder;
    searchInput.value = filter.query;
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
