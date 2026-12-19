// Shared text normalising for search and matching.

/** Lowercase and strip accents, so "creme" finds "crème" (ä/ö count as a/o too). */
export function normalize(text) {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
