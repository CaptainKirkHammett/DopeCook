// Copy of recipes kept on this phone so pages appear instantly while the
// database wakes up. Storage can be unavailable (private mode), so every
// access is wrapped and failures simply mean "no cache".

const PREFIX = 'dc:';

export function readCache(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeCache(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* full or unavailable: ignore */
  }
}

export function removeCache(key) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
}

/** Removes every cached recipe (used on logout). Keeps non-recipe prefs like the "Added by" name. */
export function clearRecipeCache() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`${PREFIX}recipe`)) localStorage.removeItem(key);
    }
  } catch { /* ignore */ }
}

export const keys = {
  list: 'recipes:list',
  ingredients: 'recipes:ingredients', // starts with "recipe" so logout clears it too
  recipe: (id) => `recipe:${id}`
};

export function getPref(name) {
  return readCache(`pref:${name}`);
}

export function setPref(name, value) {
  writeCache(`pref:${name}`, value);
}

/**
 * Downloads the ingredient suggestions in the background and keeps them on the phone,
 * so autofill is ready on every page. Pass the api() function (avoids an import cycle).
 */
export function preloadIngredients(api) {
  return api('ingredients', { quiet: true, redirectOn401: false })
    .then((res) => {
      if (!Array.isArray(res?.ingredients)) return null;
      writeCache(keys.ingredients, res.ingredients);
      return res.ingredients;
    })
    .catch(() => null); // not logged in yet, or offline: suggestions are optional
}
