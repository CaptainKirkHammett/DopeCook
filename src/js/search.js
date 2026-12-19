// Searching and filtering the recipe list on the phone (instant, works while the database sleeps).
// Pure functions, unit-tested.

import { normalize } from './search-normalize.js';
import { termKey, searchAliases } from './terms.js';

export { normalize };

/** All words must appear somewhere in the title, category, tags or ingredient names. */
export function matchesQuery(recipe, query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  // Known categories/tags also match in the other language ("soup" finds "Keitto").
  const haystack = normalize([recipe.Title, recipe.Category, recipe.Tags, recipe.IngredientNames,
    ...searchAliases(recipe.Category, recipe.Tags)].filter(Boolean).join(' | '));
  return words.every((w) => haystack.includes(w));
}

export function filterRecipes(recipes, { query = '', category = '', toTryOnly = false } = {}) {
  const cat = category ? termKey(category) : '';
  return recipes.filter((r) => (!cat || termKey(r.Category) === cat)
    && (!toTryOnly || isToTry(r))
    && matchesQuery(r, query));
}

/**
 * Categories present in the list, most common first (ties alphabetical).
 * "Soup" and "Keitto" count as one (first spelling kept; show it with termLabel()).
 */
export function categoriesOf(recipes) {
  const groups = new Map(); // key → { name, n }
  for (const r of recipes) {
    const c = String(r.Category ?? '').trim();
    if (!c) continue;
    const g = groups.get(termKey(c)) || { name: c, n: 0 };
    g.n += 1;
    groups.set(termKey(c), g);
  }
  return [...groups.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((g) => g.name);
}

/** Recipes count as cooked unless explicitly marked "to try" (older saved copies have no flag). */
export const isToTry = (recipe) => recipe.Tried === false || recipe.Tried === 0;
