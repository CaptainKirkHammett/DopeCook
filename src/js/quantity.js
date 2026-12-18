// Parsing and display of ingredient amounts. Pure functions (no DOM) so they can be tested in Node.

const UNICODE_FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

/**
 * Turns what people type into a number, or null for "no amount".
 * Accepts "2", "1,5" (Finnish decimal comma), "1.5", "1/2", "1 1/2", "1½", "½".
 * Returns NaN for text that isn't an amount.
 */
export function parseQuantity(input) {
  if (input === null || input === undefined) return null;
  let s = String(input).trim();
  if (!s) return null;

  for (const [char, value] of Object.entries(UNICODE_FRACTIONS)) {
    if (s.includes(char)) {
      const whole = s.replace(char, '').trim();
      const wholeNum = whole ? parseQuantity(whole) : 0;
      return Number.isFinite(wholeNum) ? wholeNum + value : NaN;
    }
  }

  s = s.replace(',', '.');
  let match = s.match(/^(\d+)\s+(\d+)\/(\d+)$/); // 1 1/2
  if (match) {
    const [, w, n, d] = match.map(Number);
    return d ? w + n / d : NaN;
  }
  match = s.match(/^(\d+)\/(\d+)$/); // 1/2
  if (match) {
    const [, n, d] = match.map(Number);
    return d ? n / d : NaN;
  }
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** Plain display of a stored amount: 2.000 → "2", 1.500 → "1.5". (Scaling/rounding comes in scaling.js.) */
export function formatQuantity(value) {
  if (value === null || value === undefined) return '';
  return String(Math.round(Number(value) * 1000) / 1000);
}
