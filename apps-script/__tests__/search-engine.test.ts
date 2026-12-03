import { describe, expect, it } from 'vitest';
import { FILE_KINDS } from '../../src/shared/files';
import type { CatalogTuple } from '../src/web/catalog-data';
import { renderResultCard } from '../src/web/client';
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
} from '../src/web/search-engine';

describe('search-engine', () => {
  const sampleRows: CatalogTuple[] = [
    [
      'id1',
      '01. Rung Chuông Chùa.mp3',
      'audio',
      '02. Nhạc SP - CTN/RUNG CHUÔNG CHÙA',
      'Nhạc SP - CTN, RUNG CHUÔNG CHÙA',
      'Phật Đản',
      5.42,
    ],
    [
      'id2',
      'Bài giảng về Rung Chuông.mp4',
      'video',
      '00. Common/Video',
      'Common, Video',
      'Hoạt náo',
      145.2,
    ],
    [
      'id3',
      'Nhạc nền.mp3',
      'audio',
      '02. Nhạc SP - CTN/RUNG CHUÔNG CHÙA',
      'Nhạc SP - CTN, RUNG CHUÔNG CHÙA',
      '',
      3.1,
    ],
    ['id4', 'Kinh Hòa Bình.pdf', 'pdf', '00. Common/Kinh', 'Common, Kinh', 'Tụng niệm', 1.25],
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
    expect(index.items).toHaveLength(4); // invalid/id dropped

    const results = filterCatalog(index, { ...emptyFilter, query: 'rung chuong' });
    expect(results.map((r) => r.id)).toEqual(['id2', 'id1', 'id3']);
    // id1 & id2 match in name (pre-sorted by folder: 00. Common before 02. Nhạc); id3 matches only via folder/tag so comes last!
    expect(results[2]?.id).toBe('id3');

    const partial = filterCatalog(index, { ...emptyFilter, query: 'ru chu' });
    expect(partial.map((r) => r.id)).toEqual(['id2', 'id1', 'id3']);
  });

  it('filters by kind, autoTag/manualTag, and folder hierarchy', () => {
    const index = buildClientIndex(sampleRows);

    expect(filterCatalog(index, { ...emptyFilter, kind: 'pdf' }).map((r) => r.id)).toEqual(['id4']);
    expect(filterCatalog(index, { ...emptyFilter, tag: 'phat dan' }).map((r) => r.id)).toEqual([
      'id1',
    ]);
    expect(filterCatalog(index, { ...emptyFilter, tag: 'tụng niệm' }).map((r) => r.id)).toEqual([
      'id4',
    ]);
    expect(filterCatalog(index, { ...emptyFilter, folder: '00. Common' }).map((r) => r.id)).toEqual(
      ['id4', 'id2'],
    );

    const topFolders = listChildFolders(index.items, '');
    expect(topFolders).toEqual([
      { name: '00. Common', fullPath: '00. Common', count: 2 },
      { name: '02. Nhạc SP - CTN', fullPath: '02. Nhạc SP - CTN', count: 2 },
    ]);

    const subFolders = listChildFolders(index.items, '00. Common');
    expect(subFolders.map((f) => f.name)).toEqual(['Kinh', 'Video']);

    const topTags = collectTopTags(index.items, 10);
    expect(topTags[0]?.count).toBe(2);
  });

  it('encodes and decodes URL hash filter state cleanly', () => {
    const filter: CatalogFilter = {
      query: 'rung chuong',
      kind: 'audio',
      tag: 'Phật Đản',
      folder: '02. Nhạc SP - CTN',
    };
    const encoded = encodeFilterHash(filter);
    expect(encoded).toContain('q=rung+chuong');
    expect(encoded).toContain('k=audio');
    expect(decodeFilterHash(encoded)).toEqual(filter);
    expect(decodeFilterHash(`#${encoded}`)).toEqual(filter);
    expect(decodeFilterHash('k=invalid_kind')).toEqual(emptyFilter);
  });

  it('formats Vietnamese file sizes, large-file flag, and Drive URLs', () => {
    expect(formatSizeVN(11.06)).toBe('11,1 MB');
    expect(formatSizeVN('')).toBe('');
    expect(isLargeFile(100)).toBe(false);
    expect(isLargeFile(100.1)).toBe(true);
    expect(buildDriveUrls('abc_123')).toEqual({
      viewUrl: 'https://drive.google.com/file/d/abc_123/view',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=abc_123',
      thumbnailUrl: 'https://drive.google.com/thumbnail?id=abc_123&sz=w320',
    });
  });

  it('renders XSS payloads (<script>, <img onerror>) via textContent only without creating injected elements', () => {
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

    // Minimal fake Document that tracks textContent vs innerHTML and created tags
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

    const card = renderResultCard(item, () => {}, fakeDoc) as unknown as FakeNode;

    // Zero innerHTML writes during normal card rendering (SVG fallback only on img error)
    expect(innerHtmlCalls).toBe(0);
    // No <script> or <svg> elements were created from user strings
    expect(createdTags).not.toContain('script');
    expect(createdTags).not.toContain('svg');

    // Title textContent holds the exact literal XSS string (card > card-main > card-top > card-body > h2.card-title)
    const main = card.children[0]!;
    const top = main.children[0]!;
    const body = top.children[1]!;
    const title = body.children[1]!;
    expect(title.textContent).toBe('<img src=x onerror=alert(1)><script>evil()</script>.jpg');
  });

  it('meets performance targets on 20,000 fake rows (index build < 4000 ms, each filter < 100 ms)', () => {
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
      ];
    }

    const tBuildStart = performance.now();
    const index = buildClientIndex(rows);
    const buildMs = performance.now() - tBuildStart;

    const tQueryStart = performance.now();
    const queryHits = filterCatalog(index, { ...emptyFilter, query: 'rung chuong' });
    const queryMs = performance.now() - tQueryStart;

    const tComboStart = performance.now();
    const comboHits = filterCatalog(index, {
      query: 'kinh hoa',
      kind: 'pdf',
      tag: 'phat dan',
      folder: '00. Common',
    });
    const comboMs = performance.now() - tComboStart;

    expect(queryHits).toHaveLength(COUNT / 40);
    expect(comboHits.length).toBeGreaterThan(0);

    console.info(
      `[bench-web] 20,000 rows: buildIndex=${buildMs.toFixed(1)}ms, query2w=${queryMs.toFixed(2)}ms, comboFilter=${comboMs.toFixed(2)}ms`,
    );

    expect(buildMs).toBeLessThan(4000);
    expect(queryMs).toBeLessThan(100);
    expect(comboMs).toBeLessThan(100);
  });
});
