// Searching and filtering the recipe list on the phone (instant, works while the database sleeps).
// Pure functions, unit-tested.

/** Lowercase and strip accents, so "creme" finds "crème" (ä/ö count as a/o too). */
export function normalize(text) {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** All words must appear somewhere in the title, category, tags or ingredient names. */
export function matchesQuery(recipe, query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = normalize([recipe.Title, recipe.Category, recipe.Tags, recipe.IngredientNames].filter(Boolean).join(' | '));
  return words.every((w) => haystack.includes(w));
}

export function filterRecipes(recipes, { query = '', category = '', toTryOnly = false } = {}) {
  const cat = normalize(category);
  return recipes.filter((r) => (!cat || normalize(r.Category) === cat)
    && (!toTryOnly || isToTry(r))
    && matchesQuery(r, query));
}

/** Categories present in the list, most common first (ties alphabetical). */
export function categoriesOf(recipes) {
  const counts = new Map();
  for (const r of recipes) {
    const c = String(r.Category ?? '').trim();
    if (c) counts.set(c, (counts.get(c) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
}

/** Recipes count as cooked unless explicitly marked "to try" (older saved copies have no flag). */
export const isToTry = (recipe) => recipe.Tried === false || recipe.Tried === 0;
