// Dish photos from Wikipedia (free, no key) for the AI idea cards.
// Dishes are spelled many ways ("Mapo Doufu" / "Mapo tofu" / "Ma po tofu"), so each idea gets a
// list of name variants: all exact titles for all ideas are checked in ONE request (Wikipedia
// follows redirects), then a search runs only for ideas still without a photo.
// Only free-licensed images (PageImages' default). Wikimedia asks for a descriptive User-Agent.

const API = 'https://en.wikipedia.org/w/api.php';
const USER_AGENT = 'DopeCook/1.0 (family recipe app; https://cook.dope.town)';
export const VARIANTS_PER_IDEA = 5;
const MAX_TITLES = 50; // Wikipedia's limit per request

const clean = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
const stripAccents = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const sentenceCase = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);

/**
 * Spellings to try for one idea, most likely first: the AI's English name and authentic name
 * (as given and in Wikipedia's sentence case), its alternative spellings, then plain variants
 * without hyphens or accents. Case-sensitive duplicates removed; capped at VARIANTS_PER_IDEA.
 */
export function nameVariants(idea, limit = VARIANTS_PER_IDEA) {
  const given = [idea?.englishName, idea?.nativeName, ...(Array.isArray(idea?.altNames) ? idea.altNames : [])]
    .map(clean).filter(Boolean);
  if (!given.length && clean(idea?.title)) given.push(clean(idea.title));
  const out = [];
  const add = (s) => { s = clean(s); if (s && s.length <= 120 && !out.includes(s)) out.push(s); };
  for (const g of given) { add(g); add(sentenceCase(g)); }
  for (const g of given) { add(g.replace(/-/g, ' ')); add(stripAccents(g)); }
  return out.slice(0, limit);
}

const FOOD_INFOBOX = 'Template:Infobox food';
// Words in a Wikipedia short description ("Chinese dish", "Indian flatbread") that mean "food".
const FOOD_WORDS = /\b(dish|dishes|food|cuisine|soup|stew|curry|bread|flatbread|pastry|pastries|dessert|cake|cookie|biscuit|pie|tart|salad|sauce|condiment|dip|spread|noodles?|pasta|dumplings?|pancakes?|porridge|casserole|snack|appetizer|appetiser|confection|sweet|pudding|rice|meatballs?|sausage|sandwich|kebab|stir[- ]fry|omelet+e?|fritters?|drink|beverage|cuisine)\b/i;

const baseParams = () => ({
  action: 'query', format: 'json', formatversion: '2', redirects: '1',
  prop: 'pageimages|pageprops|info|description|templates', piprop: 'thumbnail|name', pithumbsize: '640', pilimit: '50',
  ppprop: 'disambiguation', inprop: 'url', tltemplates: FOOD_INFOBOX, tllimit: 'max', origin: '*'
});

/** True if Wikipedia marks the article as food: it has the food infobox, or its short description says so. */
export function isFoodPage(page) {
  const hasInfobox = Array.isArray(page?.templates) && page.templates.some((tpl) => tpl?.title === FOOD_INFOBOX);
  return hasInfobox || FOOD_WORDS.test(String(page?.description || ''));
}

/** Exact-title lookup for many titles at once (follows redirects). */
export function titlesUrl(titles) {
  return `${API}?${new URLSearchParams({ ...baseParams(), titles: titles.join('|') })}`;
}

/** Full-text search among articles with the food infobox, best hits first. */
export function searchUrl(text) {
  const q = `${String(text).replace(/"/g, '')} hastemplate:"Infobox food"`;
  return `${API}?${new URLSearchParams({
    ...baseParams(), generator: 'search', gsrsearch: q, gsrlimit: '5', gsrnamespace: '0'
  })}`;
}

/** The photo of one page, or null (missing, disambiguation, not about food, no free image). */
export function pageImage(page) {
  if (!page || page.missing || page.invalid || page.pageprops?.disambiguation !== undefined) return null;
  if (!isFoodPage(page)) return null; // e.g. a town, person or film with the same name
  const src = page.thumbnail?.source;
  if (typeof src !== 'string' || !src.startsWith('https://upload.wikimedia.org/')) return null;
  const file = String(page.pageimage || '');
  return {
    url: src,
    width: page.thumbnail.width || null,
    height: page.thumbnail.height || null,
    // Credit link: the file's page on Commons (free images live there).
    sourceUrl: file ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` : page.fullurl || null,
    article: page.title || null
  };
}

/**
 * Maps each asked title to its page's photo, following Wikipedia's normalisation
 * ("mapo tofu" → "Mapo tofu") and redirects ("Mapo doufu" → "Mapo tofu").
 */
export function imagesByTitle(json) {
  const q = json?.query || {};
  const follow = (list) => new Map((Array.isArray(list) ? list : []).map((x) => [x.from, x.to]));
  const normalized = follow(q.normalized);
  const redirects = follow(q.redirects);
  const pages = new Map((Array.isArray(q.pages) ? q.pages : []).map((p) => [p.title, p]));
  return (asked) => {
    let t = normalized.get(asked) ?? asked;
    for (let hops = 0; redirects.has(t) && hops < 3; hops++) t = redirects.get(t);
    return pageImage(pages.get(t));
  };
}

/** Best photo among search hits (in rank order), or null. */
export function pickSearchImage(json) {
  const pages = Array.isArray(json?.query?.pages) ? [...json.query.pages] : [];
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const page of pages) {
    const img = pageImage(page);
    if (img) return img;
  }
  return null;
}

async function getJson(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, 'Api-User-Agent': USER_AGENT }, signal: controller.signal });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Adds { image } to the ideas it can. Never throws: a failed lookup just leaves an idea without one.
 * Requests: one exact-title batch for everything, then at most two searches per idea still missing.
 */
export async function addDishImages(ideas, { fetchImpl = fetch, timeoutMs = 4000 } = {}) {
  const variants = ideas.map((idea) => nameVariants(idea));
  const allTitles = [...new Set(variants.flat())].slice(0, MAX_TITLES);
  const found = ideas.map(() => null);

  if (allTitles.length) {
    const lookup = imagesByTitle(await getJson(titlesUrl(allTitles), fetchImpl, timeoutMs));
    variants.forEach((names, k) => {
      for (const n of names) {
        if (!allTitles.includes(n)) continue;
        const img = lookup(n);
        if (img) { found[k] = img; break; }
      }
    });
  }

  await Promise.all(ideas.map(async (idea, k) => {
    if (found[k]) return;
    const queries = [...new Set([clean(idea.englishName), clean(idea.nativeName), clean(idea.title)].filter(Boolean))].slice(0, 2);
    for (const q of queries) {
      const img = pickSearchImage(await getJson(searchUrl(q), fetchImpl, timeoutMs));
      if (img) { found[k] = img; return; }
    }
  }));

  return ideas.map((idea, k) => (found[k] ? { ...idea, image: found[k] } : idea));
}
