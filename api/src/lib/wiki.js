// Dish photos from Wikipedia (free, no key) for the AI idea cards.
// Dishes are spelled many ways ("Mapo Doufu" / "Mapo tofu" / "Ma po tofu"), so each idea gets a
// list of name variants: all exact titles for all ideas are checked in ONE request (Wikipedia
// follows redirects), then a search runs only for ideas still without a photo.
// Only free-licensed images (PageImages' default). Wikimedia asks for a descriptive User-Agent.

const API = 'https://en.wikipedia.org/w/api.php';
const USER_AGENT = 'DopeCook/1.0 (family recipe app; https://cook.dope.town)';
export const VARIANTS_PER_IDEA = 5;
const MAX_TITLES = 50; // Wikipedia's limit per request
const SEARCH_CONCURRENCY = 6;

/** Runs fn over items with at most `limit` running at once. */
async function mapLimit(items, limit, fn) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

const clean = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
const stripAccents = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const sentenceCase = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);

/**
 * Spellings to try for one idea, most specific first: the authentic name and the AI's English name
 * (as given and in Wikipedia's sentence case), its alternative spellings, then plain variants
 * without hyphens or accents. Case-sensitive duplicates removed; capped at VARIANTS_PER_IDEA.
 */
export function nameVariants(idea, limit = VARIANTS_PER_IDEA) {
  // Authentic name first: it is the most specific ("Congee" rather than "Rice porridge").
  const given = [idea?.nativeName, idea?.englishName, ...(Array.isArray(idea?.altNames) ? idea.altNames : [])]
    .map(clean).filter(Boolean);
  if (!given.length && clean(idea?.title)) given.push(clean(idea.title));
  const out = [];
  const add = (s) => { s = clean(s); if (s && s.length <= 120 && !out.includes(s)) out.push(s); };
  for (const g of given) { add(g); add(sentenceCase(g)); }
  for (const g of given) { add(g.replace(/-/g, ' ')); add(stripAccents(g)); }
  return out.slice(0, limit);
}

// Wikipedia serves scaled photos from thumb.wikimedia.org (since 2026) and small originals from
// upload.wikimedia.org. Both must also be allowed in the CSP img-src (src/staticwebapp.config.json).
export const IMAGE_HOSTS = ['https://thumb.wikimedia.org/', 'https://upload.wikimedia.org/'];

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

/** Full-text search, best hits first: among articles with the food infobox, or (wide) all articles. */
export function searchUrl(text, { foodOnly = true } = {}) {
  const plain = String(text).replace(/"/g, '');
  const q = foodOnly ? `${plain} hastemplate:"Infobox food"` : plain;
  return `${API}?${new URLSearchParams({
    ...baseParams(), generator: 'search', gsrsearch: q, gsrlimit: '5', gsrnamespace: '0'
  })}`;
}

/** The photo of one page, or null (missing, disambiguation, not about food, no free image). */
export function pageImage(page) {
  if (!page || page.missing || page.invalid || page.pageprops?.disambiguation !== undefined) return null;
  if (!isFoodPage(page)) return null; // e.g. a town, person or film with the same name
  const src = page.thumbnail?.source;
  if (typeof src !== 'string' || !IMAGE_HOSTS.some((h) => src.startsWith(h))) return null;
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

const simplify = (s) => stripAccents(String(s ?? '')).toLowerCase().replace(/\(.*?\)/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const bigrams = (s) => {
  const t = simplify(s).replace(/ /g, '');
  const out = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
};

/** How alike two names are, 0..1 (letter pairs in common; spaces, case, accents and "(food)" ignored). */
export function similarity(a, b) {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.length || !y.length) return simplify(a) === simplify(b) && simplify(a) !== '' ? 1 : 0;
  const pool = [...y];
  let common = 0;
  for (const g of x) {
    const i = pool.indexOf(g);
    if (i >= 0) { common += 1; pool.splice(i, 1); }
  }
  return (2 * common) / (x.length + y.length);
}

export const MIN_SIMILARITY = 0.45;

/**
 * Best photo among search hits whose article title resembles one of the dish's names
 * (so a different dish that happens to rank first is skipped). Ties go to the better-ranked hit.
 */
export function pickSearchImage(json, names = [], min = MIN_SIMILARITY) {
  const pages = Array.isArray(json?.query?.pages) ? [...json.query.pages] : [];
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  let best = null;
  for (const page of pages) {
    const img = pageImage(page);
    if (!img) continue;
    const score = names.length ? Math.max(...names.map((n) => similarity(page.title, n))) : 1;
    if (score >= min && (!best || score > best.score)) best = { img, score };
  }
  return best?.img ?? null;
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
  const allTitles = [...new Set(variants.flat())];
  const found = ideas.map(() => null);

  // Wikipedia takes up to 50 titles per request: one request per 50, side by side.
  const chunks = [];
  for (let i = 0; i < allTitles.length; i += MAX_TITLES) chunks.push(allTitles.slice(i, i + MAX_TITLES));
  const lookups = await Promise.all(chunks.map(async (titles) => imagesByTitle(await getJson(titlesUrl(titles), fetchImpl, timeoutMs))));
  variants.forEach((names, k) => {
    for (const n of names) {
      for (const lookup of lookups) {
        const img = lookup(n);
        if (img) { found[k] = img; return; }
      }
    }
  });

  // Searches only for ideas still without a photo: first among food articles, then wider.
  // Both names are searched at once; a hit must resemble one of the dish's names.
  // At most SEARCH_CONCURRENCY ideas search at a time, to be gentle with Wikipedia.
  await mapLimit(ideas, SEARCH_CONCURRENCY, async (idea, k) => {
    if (found[k]) return;
    const names = variants[k].length ? variants[k] : [clean(idea.title)];
    const queries = [...new Set([clean(idea.nativeName), clean(idea.englishName)].filter(Boolean))];
    if (!queries.length && clean(idea.title)) queries.push(clean(idea.title));
    for (const foodOnly of [true, false]) {
      const results = await Promise.all(queries.map((q) => getJson(searchUrl(q, { foodOnly }), fetchImpl, timeoutMs)));
      const merged = { query: { pages: results.flatMap((r, qi) => (r?.query?.pages || []).map((p) => ({ ...p, index: (p.index ?? 0) + qi * 0.1 }))) } };
      const img = pickSearchImage(merged, names);
      if (img) { found[k] = img; return; }
    }
  });

  return ideas.map((idea, k) => (found[k] ? { ...idea, image: found[k] } : idea));
}
