import { describe, expect, it } from 'vitest';
import {
  matchesQuery,
  matchesTokens,
  parseQuery,
  toSearchText,
  type SearchableRecord,
} from '../search';

describe('search (precomputed index & prefix matching)', () => {
  const sample: SearchableRecord = {
    name: '01. Rung Chuông Chùa 2026.mp3',
    folder: '02. Nhạc SP - CTN/03. Nhạc Chờ',
    autoTags: 'Nhạc SP - CTN, Nhạc Chờ',
    manualTags: 'Phật Đản, Hoạt náo',
  };

  it('returns true for empty or whitespace query', () => {
    expect(parseQuery('   ')).toEqual([]);
    expect(matchesQuery(sample, '')).toBe(true);
    expect(matchesQuery(sample, '   ')).toBe(true);
  });

  it('matches accented and unaccented queries', () => {
    expect(matchesQuery(sample, 'rung chuong')).toBe(true);
    expect(matchesQuery(sample, 'Rung Chuông')).toBe(true);
    expect(matchesQuery(sample, 'phat dan')).toBe(true);
  });

  it('matches partial prefixes across name, folder, autoTags and manualTags', () => {
    expect(matchesQuery(sample, 'ru chu')).toBe(true);
    expect(matchesQuery(sample, 'nha cho hoa')).toBe(true);
    expect(matchesQuery(sample, 'ctn 202')).toBe(true);
  });

  it('requires every query token to match as a word prefix (not substring in middle)', () => {
    expect(matchesQuery(sample, 'chuong khongco')).toBe(false);
    expect(matchesQuery(sample, 'uong')).toBe(false);
  });

  it('precomputed searchText matches via matchesTokens', () => {
    const text = toSearchText(sample);
    expect(matchesTokens(text, parseQuery('rung phat'))).toBe(true);
    expect(matchesTokens(text, parseQuery('rung sai'))).toBe(false);
    expect(matchesTokens('', ['a'])).toBe(false);
  });

  it('filters 20,000 pre-indexed records with a 2-word query in under 100 ms', () => {
    const count = 20_000;
    const indexed: string[] = new Array<string>(count);
    for (let i = 0; i < count; i++) {
      const rec: SearchableRecord = {
        name: i % 50 === 0 ? `01. Rung Chuông Chùa bài ${i}.mp3` : `02. Kinh Hòa Bình tập ${i}.mp3`,
        folder: `00. Common/Thư mục ${i % 100}`,
        autoTags: `Common, Nhóm ${i % 20}`,
        manualTags: i % 10 === 0 ? 'Phật Đản, Đạo tràng' : '',
      };
      indexed[i] = toSearchText(rec);
    }

    const tokens = parseQuery('rung chuong');
    const start = performance.now();
    let matched = 0;
    for (let i = 0; i < count; i++) {
      if (matchesTokens(indexed[i] ?? '', tokens)) {
        matched++;
      }
    }
    const elapsedMs = performance.now() - start;

    expect(matched).toBe(count / 50);
    // Log actual measurement so it can be recorded in the report
    console.info(`[bench] 20,000 records 2-word filter: ${elapsedMs.toFixed(2)} ms`);
    expect(elapsedMs).toBeLessThan(100);
  });
});
