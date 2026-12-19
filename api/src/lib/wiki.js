// Dish photos from Wikipedia (free, no key). Looks a dish up by its authentic name and returns
// the article's main *free-licensed* image (PageImages' default), for the AI idea cards.
// Wikimedia asks API users to send a descriptive User-Agent.

const API = 'https://en.wikipedia.org/w/api.php';
const USER_AGENT = 'DopeCook/1.0 (family recipe app; https://cook.dope.town)';

/** Builds the query URL: exact title (following redirects) or a full-text search. */
export function wikiUrl(name, { search = false } = {}) {
  const p = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1',
    prop: 'pageimages|pageprops|info', piprop: 'thumbnail|name', pithumbsize: '640',
    ppprop: 'disambiguation', inprop: 'url', origin: '*'
  });
  if (search) {
    p.set('generator', 'search');
    p.set('gsrsearch', `${name} dish`);
    p.set('gsrlimit', '3');
    p.set('gsrnamespace', '0');
  } else {
    p.set('titles', name);
  }
  return `${API}?${p}`;
}

/** Picks the first usable page: not a disambiguation page, with a thumbnail. Returns null if none. */
export function pickImage(json) {
  const pages = Array.isArray(json?.query?.pages) ? [...json.query.pages] : [];
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const page of pages) {
    if (page.missing || page.pageprops?.disambiguation !== undefined) continue;
    const src = page.thumbnail?.source;
    if (typeof src !== 'string' || !src.startsWith('https://upload.wikimedia.org/')) continue;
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

/** Finds a photo for one dish: exact article first, then a search. Never throws; null if nothing. */
export async function findDishImage(name, { fetchImpl = fetch, timeoutMs = 3000 } = {}) {
  const n = String(name ?? '').trim();
  if (!n) return null;
  return pickImage(await getJson(wikiUrl(n), fetchImpl, timeoutMs))
    ?? pickImage(await getJson(wikiUrl(n, { search: true }), fetchImpl, timeoutMs));
}

/** Adds { image } to each idea, looked up in parallel. A failed lookup just leaves the idea without one. */
export async function addDishImages(ideas, opts) {
  const images = await Promise.all(ideas.map((i) => findDishImage(i.nativeName || i.title, opts).catch(() => null)));
  return ideas.map((idea, k) => (images[k] ? { ...idea, image: images[k] } : idea));
}
