// "What can we cook?" — matches what you have at home against the family's recipes.
// Pure functions (no DOM), unit-tested.
import { normalize } from './search.js';

// Things almost every kitchen has; they don't count as missing (can be switched off).
export const BASICS = [
  'salt', 'pepper', 'black pepper', 'white pepper', 'water', 'oil', 'olive oil', 'vegetable oil',
  'rapeseed oil', 'cooking oil', 'sugar',
  // Finnish
  'suola', 'pippuri', 'mustapippuri', 'valkopippuri', 'vesi', 'öljy', 'oliiviöljy', 'rypsiöljy', 'ruokaöljy', 'sokeri'
];

/** Very small English singular form: "eggs" → "egg", "tomatoes" → "tomato", "berries" → "berry". */
function singular(word) {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(oes|ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Words of an ingredient name, normalised and singular: "Chicken breasts" → ["chicken", "breast"]. */
export function words(text) {
  return normalize(text).split(/[^a-z0-9]+/).filter(Boolean).map(singular);
}

const isBasic = (name) => {
  const n = words(name).join(' ');
  return BASICS.some((b) => words(b).join(' ') === n);
};

/**
 * Does something you have cover a recipe ingredient?
 * All words of what you have must appear in the ingredient ("chicken" covers "chicken breast",
 * "cream" covers "double cream"), or the other way round ("tomatoes" covers "tomato").
 */
export function covers(have, ingredient) {
  const h = words(have);
  const i = words(ingredient);
  if (!h.length || !i.length) return false;
  return h.every((w) => i.includes(w)) || i.every((w) => h.includes(w));
}

/** Splits the list API's "a | b | c" ingredient string. */
export function ingredientList(recipe) {
  if (Array.isArray(recipe.ingredients)) return recipe.ingredients.map((i) => i.Name ?? i);
  return String(recipe.IngredientNames ?? '').split('|').map((s) => s.trim()).filter(Boolean);
}

/**
 * Ranks recipes by how much of them you can make.
 * Returns [{ recipe, have, total, missing: [names] }] for recipes with at least one match,
 * best first: fewest missing, then highest share, then title.
 */
export function matchRecipes(recipes, haveList, { ignoreBasics = true } = {}) {
  const have = haveList.map((h) => String(h).trim()).filter(Boolean);
  if (!have.length) return [];
  const results = [];
  for (const recipe of recipes) {
    const needed = [...new Set(ingredientList(recipe))].filter((n) => !(ignoreBasics && isBasic(n)));
    if (!needed.length) continue;
    const missing = needed.filter((n) => !have.some((h) => covers(h, n)));
    const count = needed.length - missing.length;
    if (count === 0) continue;
    results.push({ recipe, have: count, total: needed.length, missing });
  }
  return results.sort((a, b) =>
    a.missing.length - b.missing.length
    || b.have / b.total - a.have / a.total
    || String(a.recipe.Title).localeCompare(String(b.recipe.Title)));
}

/** Splits typed text into separate ingredients: "eggs, milk; flour" → ["eggs", "milk", "flour"]. */
export function splitTyped(text) {
  return String(text ?? '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Shopping list: the missing ingredients of the chosen recipes, each once
 * (case/accent-insensitive, first spelling kept), in the order they appear.
 */
export function shoppingList(matches, recipeIds) {
  const chosen = new Set(recipeIds);
  const seen = new Set();
  const out = [];
  for (const m of matches) {
    if (!chosen.has(m.recipe.RecipeId)) continue;
    for (const name of m.missing) {
      const key = words(name).join(' ');
      if (key && !seen.has(key)) { seen.add(key); out.push(name.trim()); }
    }
  }
  return out;
}
