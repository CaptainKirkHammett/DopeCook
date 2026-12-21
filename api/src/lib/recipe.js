// Validation and normalisation of recipe input from the browser.
// Pure functions only, so they're easy to unit-test.

export const LIMITS = {
  title: 200, description: 1000, category: 50, tags: 400, addedBy: 100,
  unit: 20, ingredientName: 200, note: 200, instruction: 2000,
  maxIngredients: 100, maxSteps: 100, url: 2000, linkTitle: 300, maxLinks: 10
};

function text(value, max) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s ? s.slice(0, max) : null;
}

function wholeMinutes(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 10000 ? Math.round(n) : NaN;
}

/** A web address we accept: http(s) only, no login details in it. Returns the normalised URL or null. */
export function cleanUrl(value) {
  const s = String(value ?? '').trim();
  if (!s || s.length > LIMITS.url) return null;
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password) return null;
  return url.href;
}

/** Returns { value } on success or { errors: [...] } on failure. */
export function validateRecipe(body) {
  const errors = [];
  if (!body || typeof body !== 'object') return { errors: ['Invalid request'] };

  const title = text(body.title, LIMITS.title);
  if (!title) errors.push('Title is required');

  const baseServings = Number(body.baseServings);
  if (!Number.isFinite(baseServings) || baseServings <= 0 || baseServings > 1000) {
    errors.push('Servings must be a number above 0');
  }

  const prepMinutes = wholeMinutes(body.prepMinutes);
  const cookMinutes = wholeMinutes(body.cookMinutes);
  if (Number.isNaN(prepMinutes)) errors.push('Prep time must be minutes');
  if (Number.isNaN(cookMinutes)) errors.push('Cook time must be minutes');

  const rawIngredients = Array.isArray(body.ingredients) ? body.ingredients : [];
  const ingredients = [];
  for (const row of rawIngredients.slice(0, LIMITS.maxIngredients)) {
    const name = text(row?.name, LIMITS.ingredientName);
    if (!name) continue; // ignore empty rows
    let quantity = null;
    if (row.quantity !== null && row.quantity !== undefined && row.quantity !== '') {
      quantity = Number(row.quantity);
      if (!Number.isFinite(quantity) || quantity < 0 || quantity > 1e6) {
        errors.push(`Amount for "${name}" is not a valid number`);
        quantity = null;
      } else {
        quantity = Math.round(quantity * 1000) / 1000;
      }
    }
    ingredients.push({
      name,
      quantity,
      unit: text(row.unit, LIMITS.unit),
      note: text(row.note, LIMITS.note),
      // Something with no amount (e.g. "salt to taste") never scales.
      scales: quantity === null ? false : row.scales !== false
    });
  }
  if (!ingredients.length) errors.push('Add at least one ingredient');

  const rawSteps = Array.isArray(body.steps) ? body.steps : [];
  const steps = rawSteps
    .slice(0, LIMITS.maxSteps)
    .map((s) => text(typeof s === 'string' ? s : s?.instruction, LIMITS.instruction))
    .filter(Boolean);

  // Links: missing = leave the saved links as they are (older app versions don't send them).
  let links = null;
  if (Array.isArray(body.links)) {
    links = [];
    for (const row of body.links.slice(0, LIMITS.maxLinks)) {
      const raw = typeof row === 'string' ? row : row?.url;
      if (!String(raw ?? '').trim()) continue; // empty row
      const url = cleanUrl(raw);
      if (!url) { errors.push(`Not a valid web address: ${String(raw).slice(0, 80)}`); continue; }
      links.push({ url, title: text(row?.title, LIMITS.linkTitle) });
    }
  }

  if (errors.length) return { errors };
  return {
    value: {
      title,
      description: text(body.description, LIMITS.description),
      baseServings: Math.round(baseServings * 100) / 100,
      prepMinutes,
      cookMinutes,
      category: text(body.category, LIMITS.category),
      tags: text(body.tags, LIMITS.tags),
      addedBy: text(body.addedBy, LIMITS.addedBy),
      // true = the family has cooked it; false = new recipe, still to try. Missing = cooked.
      tried: body.tried !== false,
      ingredients,
      steps,
      links
    }
  };
}

/** Parses a positive integer id from a route parameter, or returns null. */
export function parseId(value) {
  return /^\d{1,9}$/.test(String(value ?? '')) ? Number(value) : null;
}
