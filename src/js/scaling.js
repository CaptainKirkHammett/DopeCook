// Scaling ingredient amounts to a different number of servings, with
// kitchen-friendly rounding per unit. Pure functions (no DOM), fully tested.
//
// Rounding rules (SPEC §6.6):
//   g, ml            whole numbers (nearest 0.5 below 10, so 2.5 g yeast stays sensible)
//   dl, l, kg        one decimal, trailing ".0" removed
//   tsp, tbsp, cup   nearest ¼, shown as fractions (¼, ½, ¾, 1 ½)
//   pcs, clove, can, slice, pinch, bunch, or no unit (e.g. "2 eggs")   nearest ½, minimum ½
//   anything else    up to two decimals
// An amount that is above zero never rounds down to zero: it shows the smallest step instead.

const KIND_BY_UNIT = {
  g: 'small', gram: 'small', grams: 'small', ml: 'small',
  dl: 'decimal', l: 'decimal', kg: 'decimal', litre: 'decimal', liter: 'decimal',
  tsp: 'spoon', tbsp: 'spoon', cup: 'spoon', cups: 'spoon',
  tl: 'spoon', rkl: 'spoon', // Finnish teelusikka / ruokalusikka
  pcs: 'count', pc: 'count', piece: 'count', pieces: 'count', kpl: 'count',
  clove: 'count', cloves: 'count', can: 'count', cans: 'count',
  slice: 'count', slices: 'count', pinch: 'count', pinches: 'count', bunch: 'count', bunches: 'count', '': 'count',
  // Finnish
  kuppi: 'spoon', ripaus: 'count', tölkki: 'count', kynsi: 'count', viipale: 'count',
  prk: 'count', pss: 'count', nippu: 'count', litra: 'decimal', gramma: 'small'
};

export function unitKind(unit) {
  const key = String(unit ?? '').trim().toLowerCase().replace(/\.$/, '');
  return KIND_BY_UNIT[key] ?? 'other';
}

const FRACTIONS = { 0.25: '¼', 0.5: '½', 0.75: '¾' };

function roundTo(value, step) {
  return Math.round(value / step) * step;
}

/** Formats a number that is a multiple of ¼ as "1 ½", "¾", "2". */
export function toFraction(value) {
  const whole = Math.floor(value + 1e-9);
  const rest = Math.round((value - whole) * 4) / 4;
  const frac = FRACTIONS[rest];
  if (!frac) return String(whole || 0);
  return whole ? `${whole} ${frac}` : frac;
}

function trimDecimals(value, decimals) {
  const factor = 10 ** decimals;
  return String(Math.round(value * factor) / factor);
}

/** Rounds and formats a (possibly scaled) amount for display. */
export function formatAmount(value, unit) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '';
  const v = Number(value);
  if (v === 0) return '0';

  switch (unitKind(unit)) {
    case 'small': {
      const step = v < 10 ? 0.5 : 1;
      return trimDecimals(Math.max(step, roundTo(v, step)), 1);
    }
    case 'decimal':
      return trimDecimals(Math.max(0.1, roundTo(v, 0.1)), 1);
    case 'spoon':
      return toFraction(Math.max(0.25, roundTo(v, 0.25)));
    case 'count':
      return toFraction(Math.max(0.5, roundTo(v, 0.5)));
    default:
      return trimDecimals(Math.max(0.01, v), 2);
  }
}

/** Multiplies an amount for the wanted servings; non-scaling or empty amounts are returned as they are. */
export function scaleQuantity(quantity, { baseServings, servings, scales = true }) {
  if (quantity === null || quantity === undefined) return null;
  const q = Number(quantity);
  const base = Number(baseServings);
  const wanted = Number(servings);
  if (!scales || !(base > 0) || !(wanted > 0)) return q;
  return (q * wanted) / base;
}

/** Scaled, rounded display text for one ingredient's amount + unit, e.g. "1 ½ tbsp". */
export function scaledAmountText(ingredient, baseServings, servings) {
  const scaled = scaleQuantity(ingredient.Quantity, { baseServings, servings, scales: ingredient.Scales });
  const amount = formatAmount(scaled, ingredient.Unit);
  return [amount, ingredient.Unit].filter(Boolean).join(' ');
}
