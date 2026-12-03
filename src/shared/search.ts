import { normalize } from './normalize';

export interface SearchableRecord {
  name: string;
  folder: string;
  autoTags?: string;
  manualTags?: string;
}

/**
 * Precomputes a normalized searchable text string for a catalog record.
 * Call once per record when loading the catalog so keystroke filtering stays fast.
 */
export function toSearchText(record: SearchableRecord): string {
  const parts = [record.name, record.folder, record.autoTags ?? '', record.manualTags ?? '']
    .map((field) => normalize(field))
    .filter((field) => field.length > 0);
  return parts.join(' ');
}

/**
 * Normalizes and splits a user search query into non-empty prefix tokens.
 */
export function parseQuery(query: string): string[] {
  const normalized = normalize(query);
  if (!normalized) {
    return [];
  }
  return normalized.split(' ');
}

/**
 * Checks whether every query token is a prefix of at least one word in
 * a precomputed normalized searchText (zero per-row array allocations).
 */
export function matchesTokens(searchText: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) {
    return true;
  }
  if (!searchText) {
    return false;
  }
  for (const token of tokens) {
    if (!searchText.startsWith(token) && !searchText.includes(` ${token}`)) {
      return false;
    }
  }
  return true;
}

/**
 * Convenience helper for matching a record directly against a raw query.
 */
export function matchesQuery(record: SearchableRecord, query: string): boolean {
  const tokens = parseQuery(query);
  if (tokens.length === 0) {
    return true;
  }
  return matchesTokens(toSearchText(record), tokens);
}
