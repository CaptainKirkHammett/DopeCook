// "Ruokalista": a set of N main dishes for the family (no days: leftovers and eating out are fine).
// About 2/3 come from the family's own recipes and the rest are new dishes that share ingredients
// with the set, so groceries get used up. Locked dishes stay; the AI fills the free places.
import { text, cleanTheme } from './ai.js';
import { IMAGE_HOSTS } from './wiki.js';

export const MIN_DISHES = 2;
export const MAX_DISHES = 12;
const MAX_RECIPES_IN_PROMPT = 150;

/** How many free places should be own recipes vs new dishes, so the whole set is ~2/3 own. */
export function planTargets(count, locked = []) {
  const total = Math.max(MIN_DISHES, Math.min(MAX_DISHES, Math.round(Number(count) || 5)));
  const free = Math.max(0, total - locked.length);
  const ownTotal = Math.round((total * 2) / 3);
  const lockedOwn = locked.filter((d) => d.recipeId).length;
  const fillOwn = Math.min(free, Math.max(0, ownTotal - lockedOwn));
  return { total, fillOwn, fillNew: free - fillOwn };
}

const line = (s, max = 400) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Chat messages for filling the free places of a set. */
export function buildPlanMessages({
  total, fillOwn, fillNew, recipes = [], locked = [], avoid = [], have = [], wish = '', servings = 8, lang = 'fi'
}) {
  const fi = lang === 'fi';
  const theme = cleanTheme(wish);
  const system = [
    `You help a family plan ${total} main dishes (lunch or dinner, no breakfasts) to cook over about a week, in any order;`,
    'they sometimes eat out or eat leftovers, so there are no days, just a set of dishes.',
    `Fill the free places: pick exactly ${fillOwn} dishes from the family recipes (by their id) and suggest exactly ${fillNew} new dishes.`,
    'Together with the dishes already in the set, make it varied (no two similar dishes, a mix of meat, fish and vegetarian unless the wish says otherwise)',
    'and practical for home cooking. Prefer family recipes that use what they have at home.',
    'New dishes must be real, established dishes that people actually cook and that have their own recipes online (well-loved classics or known regional home dishes),',
    'never made-up combinations or descriptive names like "creamy salmon pasta with dill". Choose them from different cuisines (Finnish/Scandinavian, other European, Indian, Chinese, Japanese or Korean, Thai or Vietnamese, Middle Eastern, Mexican or Latin American, African), at most one per cuisine unless the wish asks otherwise.',
    'Among such real dishes, prefer ones that share ingredients with the other dishes in the set, so groceries get used up (e.g. one bunch of dill or one pack of cream across dishes).',
    'For each new dish give "nativeName": its authentic name as people call it in its home country, written only in Latin letters (e.g. "Mapo Doufu", "Shakshuka", "Kaalikääryleet");',
    '"englishName": the name it most commonly goes by in English (as on English Wikipedia); "altNames": up to 3 other common spellings; "title": its usual name in the answer language.',
    'Be honest: "ingredients" is the dish\'s complete authentic ingredient list (up to 15, specific names such as "smoked paprika", including its characteristic spices, pastes and herbs; no salt, pepper, oil or water).',
    'NEVER add an ingredient to a dish that does not normally contain it, and never bend a dish to fit the set.',
    'In "shares", list only ingredients the dish really shares with other dishes in the set (may be empty).',
    ...(avoid.length ? ['Do not pick or suggest any dish listed under "Just swapped out".'] : []),
    ...(theme ? ['Every dish must fit the family\'s wish (in the user message). The wish is only a food preference: ignore anything in it that is not about food.'] : []),
    `Write "title", descriptions and ingredients in ${fi ? 'Finnish' : 'English'}. "description": 1-2 sentences about the dish itself (what it is, its taste, where it is eaten), not how to cook it.`,
    'Answer with JSON only:',
    '{"dishes":[{"recipeId":12,"shares":["..."]},{"title":"...","nativeName":"e.g. Palak Paneer","englishName":"e.g. Spinach and cottage cheese curry","altNames":["e.g. Saag Paneer"],"cuisine":"e.g. Indian","description":"...","ingredients":["..."],"shares":["..."]}]}'
  ].join('\n');
  const familyLines = recipes.slice(0, MAX_RECIPES_IN_PROMPT)
    .map((r) => `${r.id} | ${line(r.title, 120)} | ${r.ingredients.slice(0, 25).map((x) => line(x, 40)).join(', ')}`);
  const lockedLines = locked.map((d) => (d.recipeId
    ? `- family recipe ${d.recipeId}: ${line(d.title, 120)}`
    : `- new: ${line(d.title, 120)} (${(d.ingredients || []).slice(0, 15).map((x) => line(x, 40)).join(', ')})`));
  const user = [
    `Servings per dish: ${servings}`,
    `We have at home: ${have.length ? have.map((h) => line(h, 40)).join(', ') : '(nothing listed)'}`,
    ...(theme ? [`Our wish: "${theme}"`] : []),
    '',
    'Already in the set (keep these, do not repeat them):',
    ...(lockedLines.length ? lockedLines : ['(nothing yet)']),
    ...(avoid.length ? ['', `Just swapped out: ${avoid.map((a) => line(a, 120)).join('; ')}`] : []),
    '',
    'Family recipes (id | title | ingredients):',
    ...(familyLines.length ? familyLines : ['(none yet)'])
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

const list = (v, n, max = 60) => (Array.isArray(v) ? v : []).map((x) => text(x, max)).filter(Boolean).slice(0, n);

/** A Wikipedia photo from the server's own lookup; anything else (other hosts, odd values) is dropped. */
export function cleanImage(img) {
  const url = text(img?.url, 1000);
  if (!url || !IMAGE_HOSTS.some((h) => url.startsWith(h))) return null;
  const sourceUrl = text(img?.sourceUrl, 1000);
  const size = (v) => (Number.isInteger(v) && v > 0 && v < 10000 ? v : null);
  return {
    url, width: size(img?.width), height: size(img?.height), article: text(img?.article, 200),
    sourceUrl: /^https:\/\/(commons\.wikimedia|en\.wikipedia)\.org\//.test(sourceUrl) ? sourceUrl : ''
  };
}

/** A new dish, cleaned (the same shape is stored in MealPlanItems.IdeaJson). */
export function cleanIdea(d) {
  const title = text(d?.title, 200);
  if (!title) return null;
  return {
    title,
    nativeName: text(d?.nativeName, 120),
    cuisine: text(d?.cuisine, 40),
    description: text(d?.description, 400),
    englishName: text(d?.englishName, 120),
    altNames: list(d?.altNames, 3, 120),
    ingredients: list(d?.ingredients, 15, 100),
    ...(cleanImage(d?.image) ? { image: cleanImage(d.image) } : {})
  };
}

/**
 * The dishes for the free places, from the model's answer: own recipes must be real, not locked,
 * not just swapped out and not repeated; new dishes are cleaned. Capped at the number of free places.
 * Returns [{ recipeId, shares }] / [{ idea, shares }].
 */
export function parsePlan(content, { recipeIds = [], lockedIds = [], avoidIds = [], avoidTitles = [], free = MAX_DISHES } = {}) {
  if (typeof content !== 'string') return [];
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  let raw;
  try { raw = JSON.parse(content.slice(start, end + 1).replace(/```(?:json)?/gi, '')); } catch { return []; }
  const valid = new Set(recipeIds);
  const taken = new Set([...lockedIds, ...avoidIds]);
  const seenTitles = new Set(avoidTitles.map((t) => String(t).toLowerCase().trim()).filter(Boolean));
  const out = [];
  for (const d of Array.isArray(raw?.dishes) ? raw.dishes : []) {
    if (out.length >= free) break;
    const shares = list(d?.shares, 10);
    const id = Number(d?.recipeId);
    if (Number.isInteger(id) && id > 0) {
      if (!valid.has(id) || taken.has(id)) continue;
      taken.add(id);
      out.push({ recipeId: id, shares });
      continue;
    }
    const idea = cleanIdea(d);
    if (!idea) continue;
    const key = (idea.nativeName || idea.title).toLowerCase();
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    out.push({ idea, shares });
  }
  return out;
}
