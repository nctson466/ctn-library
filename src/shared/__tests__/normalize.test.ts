import { describe, expect, it } from 'vitest';
import { normalize } from '../normalize';

describe('normalize (brief-d-test-cases)', () => {
  it('strips Vietnamese diacritics and lowercases', () => {
    expect(normalize('Kinh Hòa Bình')).toBe('kinh hoa binh');
  });

  it('converts Đ/đ to d', () => {
    expect(normalize('ĐÊM TRI ÂN')).toBe('dem tri an');
  });

  it('normalizes tone placement variants identically', () => {
    expect(normalize('Khoá hè')).toBe('khoa he');
    expect(normalize('Khóa hè')).toBe('khoa he');
  });

  it('replaces parentheses and commas with spaces', () => {
    expect(normalize('Nhạc Nghi Lễ (Quốc ca, Đạo ca, Chuông Trống Bát Nhã)')).toBe(
      'nhac nghi le quoc ca dao ca chuong trong bat nha',
    );
  });

  it('trims and collapses multiple spaces', () => {
    expect(normalize('  Nhạc   Chờ  ')).toBe('nhac cho');
  });

  it('replaces underscores with spaces', () => {
    expect(normalize('Chuông Trống Bát Nhã_Phat Giao')).toBe('chuong trong bat nha phat giao');
  });

  it('handles Unicode NFD input identically to NFC', () => {
    const nfd = 'Đạo lý hay'.normalize('NFD');
    expect(normalize(nfd)).toBe('dao ly hay');
  });

  it('returns empty string for empty or punctuation-only input', () => {
    expect(normalize('')).toBe('');
    expect(normalize('   ---___()   ')).toBe('');
  });
});
