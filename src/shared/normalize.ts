/**
 * Normalizes Vietnamese/Unicode text for search and deduplication:
 * strips diacritics (including đ/Đ), lowercases, converts non-alphanumeric
 * characters to spaces, and collapses whitespace.
 */
export function normalize(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
