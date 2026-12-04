import { describe, expect, it } from 'vitest';
import { FILE_KINDS } from '../../src/shared/files';
import type { CatalogTuple } from '../src/web/catalog-data';
import { renderResultRow } from '../src/web/client';
import {
  KIND_LABELS,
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
} from '../src/web/search-engine';

describe('search-engine', () => {
  const sampleRows: CatalogTuple[] = [
    [
      'id1',
      '01. Rung Chuông Chùa.mp3',
      'audio',
      '02. Nhạc SP - CTN/RUNG CHUÔNG CHÙA',
      'Nhạc SP - CTN, RUNG CHUÔNG CHÙA',
      'Phật Đản; Nghi lễ',
      5.42,
      '2026-12-02 09:00',
    ],
    [
      'id2',
      'Bài giảng về Rung Chuông.mp4',
      'video',
      '00. Common/Video',
      'Common, Video',
      'Hoạt náo',
      145.2,
      '2026-12-04 08:30',
    ],
    [
      'id3',
      'Nhạc nền.mp3',
      'audio',
      '02. Nhạc SP - CTN/RUNG CHUÔNG CHÙA',
      'Nhạc SP - CTN, RUNG CHUÔNG CHÙA',
      '',
      3.1,
      '2026-12-01 12:00',
    ],
    [
      'id4',
      'Kinh Hòa Bình.pdf',
      'pdf',
      '00. Common/Kinh',
      'Common, Kinh',
      'Tụng niệm',
      1.25,
      '2026-12-03 18:00',
    ],
    ['invalid/id', 'Should be dropped.mp3', 'audio', '00. Common', 'Common', '', 1],
  ];

  const emptyFilter: CatalogFilter = { query: '', kind: '', tag: '', folder: '' };

  it('maps every FileKind from src/shared to a Vietnamese label', () => {
    for (const kind of FILE_KINDS) {
      expect(KIND_LABELS[kind]).toBeTruthy();
    }
  });

  it('searches unaccented & partial prefixes, ranking name matches before folder/tag matches', () => {
    const index = buildClientIndex(sampleRows);
    expect(index.items).toHaveLength(4);

    const results = filterCatalog(index, { ...emptyFilter, query: 'rung chuong' });
    expect(results.map((r) => r.id)).toEqual(['id2', 'id1', 'id3']);
    expect(results[2]?.id).toBe('id3');

    const partial = filterCatalog(index, { ...emptyFilter, query: 'ru chu' });
    expect(partial.map((r) => r.id)).toEqual(['id2', 'id1', 'id3']);
  });

  it('supports sorting by newest (modifiedTime), Vietnamese name, and file size', () => {
    const index = buildClientIndex(sampleRows);

    expect(filterCatalog(index, { ...emptyFilter, sort: 'newest' }).map((r) => r.id)).toEqual([
      'id2',
      'id4',
      'id1',
      'id3',
    ]);

    expect(filterCatalog(index, { ...emptyFilter, sort: 'size' }).map((r) => r.id)).toEqual([
      'id2',
      'id1',
      'id3',
      'id4',
    ]);

    expect(filterCatalog(index, { ...emptyFilter, sort: 'name' }).map((r) => r.id)).toEqual([
      'id1',
      'id2',
      'id4',
      'id3',
    ]);
  });

  it('computes contextual Bento counts dynamically and filters tags (including semicolon-separated)', () => {
    const index = buildClientIndex(sampleRows);

    expect(filterCatalog(index, { ...emptyFilter, kind: 'pdf' }).map((r) => r.id)).toEqual(['id4']);
    expect(filterCatalog(index, { ...emptyFilter, tag: 'nghi le' }).map((r) => r.id)).toEqual([
      'id1',
    ]);
    expect(filterCatalog(index, { ...emptyFilter, tag: 'tụng niệm' }).map((r) => r.id)).toEqual([
      'id4',
    ]);
    expect(filterCatalog(index, { ...emptyFilter, folder: '00. Common' }).map((r) => r.id)).toEqual(
      ['id4', 'id2'],
    );

    const counts = computeContextualKindCounts(index, {
      query: 'rung chuong',
      tag: '',
      folder: '',
    });
    expect(counts.total).toBe(3);
    expect(counts.byKind.audio).toBe(2);
    expect(counts.byKind.video).toBe(1);
    expect(counts.byKind.pdf).toBe(0);

    const topFolders = listChildFolders(index.items, '');
    expect(topFolders).toEqual([
      { name: '00. Common', fullPath: '00. Common', count: 2 },
      { name: '02. Nhạc SP - CTN', fullPath: '02. Nhạc SP - CTN', count: 2 },
    ]);

    const subFolders = listChildFolders(index.items, '00. Common');
    expect(subFolders.map((f) => f.name)).toEqual(['Kinh', 'Video']);

    const topTags = collectTopTags(index.items, 10);
    expect(topTags[0]?.count).toBe(2);
    expect(filterTagList(topTags, 'tung').map((t) => t.label)).toEqual(['Tụng niệm']);
  });

  it('computes NFC & NFD Vietnamese highlight segments safely without splitting combining diacritics', () => {
    const nfc = computeHighlightSegments('00. Chuông Trống Bát Nhã.mp3', ['bat', 'nha']);
    expect(nfc).toEqual([
      { text: '00. Chuông Trống ', highlight: false },
      { text: 'Bát', highlight: true },
      { text: ' ', highlight: false },
      { text: 'Nhã', highlight: true },
      { text: '.mp3', highlight: false },
    ]);

    const nfdTitle = 'ĐÊM TRI ÂN – Baát Nhaã'.normalize('NFD');
    const nfdSegs = computeHighlightSegments('ĐÊM TRI ÂN - Bát Nhã'.normalize('NFD'), [
      'dem',
      'bat',
    ]);
    expect(nfdTitle.length).toBeGreaterThan(0);
    expect(nfdSegs.filter((s) => s.highlight).map((s) => s.text.normalize('NFC'))).toEqual([
      'ĐÊM',
      'Bát',
    ]);
  });

  it('encodes and decodes URL hash filter state including optional sort mode', () => {
    const filter: CatalogFilter = {
      query: 'rung chuong',
      kind: 'audio',
      tag: 'Phật Đản',
      folder: '02. Nhạc SP - CTN',
    };
    const encoded = encodeFilterHash(filter);
    expect(encoded).toContain('q=rung+chuong');
    expect(encoded).toContain('k=audio');
    expect(encoded).not.toContain('s=');
    expect(decodeFilterHash(encoded)).toEqual(filter);
    expect(decodeFilterHash(`#${encoded}`)).toEqual(filter);

    const withSort: CatalogFilter = { ...filter, sort: 'newest' };
    expect(decodeFilterHash(encodeFilterHash(withSort))).toEqual(withSort);
    expect(decodeFilterHash('k=invalid_kind&s=invalid_sort')).toEqual(emptyFilter);
  });

  it('formats Vietnamese file sizes, thumbnail rules, Zalo share text, and Drive URLs', () => {
    expect(formatSizeVN(11.06)).toBe('11,1 MB');
    expect(formatSizeVN('')).toBe('');
    expect(isLargeFile(100)).toBe(false);
    expect(isLargeFile(100.1)).toBe(true);
    expect(shouldLoadThumbnail('audio')).toBe(false);
    expect(shouldLoadThumbnail('other')).toBe(false);
    expect(shouldLoadThumbnail('image')).toBe(true);
    expect(shouldLoadThumbnail('pdf')).toBe(true);
    expect(buildDriveUrls('abc_123')).toEqual({
      viewUrl: 'https://drive.google.com/file/d/abc_123/view',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=abc_123',
      thumbnailUrl: 'https://drive.google.com/thumbnail?id=abc_123&sz=w320',
      previewLargeUrl: 'https://drive.google.com/thumbnail?id=abc_123&sz=w1200',
    });

    const index = buildClientIndex(sampleRows);
    const shareText = formatSavedItemsForShare(index.items.slice(0, 2));
    expect(shareText).toContain('1. ');
    expect(shareText).toContain('https://drive.google.com/file/d/');
  });

  it('renders XSS payloads (<script>, <img onerror>) via textContent only even with query highlights', () => {
    const xssRow: CatalogTuple = [
      'safe_id_1',
      '<img src=x onerror=alert(1)><script>evil()</script>.jpg',
      'image',
      '<b>Thư mục</b>',
      '<svg onload=alert(2)>',
      '<script>tag()</script>',
      1.5,
    ];
    const index = buildClientIndex([xssRow]);
    const item = index.items[0]!;

    const createdTags: string[] = [];
    let innerHtmlCalls = 0;

    interface FakeNode {
      tagName: string;
      className: string;
      type?: string;
      textContent: string;
      attrs: Record<string, string>;
      children: FakeNode[];
      setAttribute(k: string, v: string): void;
      appendChild(child: FakeNode): FakeNode;
      addEventListener(): void;
      innerHTML: string;
    }

    const fakeDoc = {
      createElement(tag: string): FakeNode {
        createdTags.push(tag.toLowerCase());
        const node: FakeNode = {
          tagName: tag.toLowerCase(),
          className: '',
          textContent: '',
          attrs: {},
          children: [],
          setAttribute(k: string, v: string) {
            this.attrs[k] = v;
          },
          appendChild(child: FakeNode) {
            this.children.push(child);
            return child;
          },
          addEventListener() {},
          get innerHTML() {
            return '';
          },
          set innerHTML(_val: string) {
            innerHtmlCalls++;
          },
        };
        return node;
      },
    } as unknown as Document;

    const row = renderResultRow(
      item,
      { queryTokens: ['evil'], isSaved: true },
      fakeDoc,
    ) as unknown as FakeNode;

    // Zero innerHTML writes anywhere in row construction
    expect(innerHtmlCalls).toBe(0);
    // No <script> or <svg> elements were created from user strings
    expect(createdTags).not.toContain('script');
    expect(createdTags).not.toContain('svg');

    // row > row-content > row-body > a.row-title contains highlighted child spans/marks holding literal text
    const content = row.children[0]!;
    const body = content.children[1]!;
    const title = body.children[0]!;
    const reconstructedTitle =
      title.children.length > 0
        ? title.children.map((c) => c.textContent).join('')
        : title.textContent;
    expect(reconstructedTitle).toBe('<img src=x onerror=alert(1)><script>evil()</script>.jpg');
  });

  it('meets performance targets on 20,000 fake rows (index build < 4000 ms, filter + contextual counts < 100 ms)', () => {
    const COUNT = 20_000;
    const rows: CatalogTuple[] = new Array<CatalogTuple>(COUNT);
    const kinds = ['audio', 'video', 'image', 'pdf', 'doc'] as const;

    for (let i = 0; i < COUNT; i++) {
      const kind = kinds[i % kinds.length]!;
      rows[i] = [
        `file_id_${i}`,
        i % 40 === 0
          ? `01. Rung Chuông Chùa bài ${i}.mp3`
          : `02. Kinh Hòa Bình phần ${i}.${kind === 'audio' ? 'mp3' : 'pdf'}`,
        kind,
        `00. Common/Thư mục ${i % 50}`,
        `Common, Nhóm ${i % 25}`,
        i % 7 === 0 ? 'Phật Đản, Đạo tràng' : '',
        Number(((i % 150) + 0.5).toFixed(2)),
        `2026-12-0${(i % 9) + 1} 10:00`,
      ];
    }

    const tBuildStart = performance.now();
    const index = buildClientIndex(rows);
    const buildMs = performance.now() - tBuildStart;

    const tQueryStart = performance.now();
    const queryHits = filterCatalog(index, { ...emptyFilter, query: 'rung chuong' });
    const facetCounts = computeContextualKindCounts(index, {
      query: 'rung chuong',
      tag: '',
      folder: '',
    });
    const queryMs = performance.now() - tQueryStart;

    const tComboStart = performance.now();
    const comboHits = filterCatalog(index, {
      query: 'kinh hoa',
      kind: 'pdf',
      tag: 'phat dan',
      folder: '00. Common',
      sort: 'newest',
    });
    const comboMs = performance.now() - tComboStart;

    expect(queryHits).toHaveLength(COUNT / 40);
    expect(facetCounts.total).toBe(COUNT / 40);
    expect(comboHits.length).toBeGreaterThan(0);

    console.info(
      `[bench-web] 20,000 rows: buildIndex=${buildMs.toFixed(1)}ms, query+facets=${queryMs.toFixed(2)}ms, combo+sort=${comboMs.toFixed(2)}ms`,
    );

    expect(buildMs).toBeLessThan(4000);
    expect(queryMs).toBeLessThan(100);
    expect(comboMs).toBeLessThan(100);
  });
});
