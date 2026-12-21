// Fetches a web page's title for a recipe link ("Name is pulled from the link").
// Safety: http(s) only; every address (and every redirect) must resolve to a public IP, so the
// server can't be used to reach internal networks; at most MAX_BYTES read, short timeout.
import { lookup as dnsLookup } from 'node:dns/promises';
import net from 'node:net';
import { cleanUrl } from './recipe.js';

const USER_AGENT = 'Mozilla/5.0 (compatible; DopeCook/1.0; +https://cook.dope.town)';
const MAX_BYTES = 300 * 1024;
const MAX_REDIRECTS = 4;

/** True for addresses on the public internet (not loopback, private, link-local, CGNAT, multicast…). */
export function isPublicAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)));
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    return !(x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || x.startsWith('64:ff9b:') || x.startsWith('2001:db8'));
  }
  return false;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', auml: 'ä', ouml: 'ö', aring: 'å', Auml: 'Ä', Ouml: 'Ö', Aring: 'Å' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  }
  return ENTITIES[e] ?? m;
});
const tidy = (s) => decode(String(s)).replace(/\s+/g, ' ').trim().slice(0, 300);

/** The page title from HTML: og:title, then twitter:title, then <title>. Null if none. */
export function extractTitle(html) {
  const meta = (prop) => {
    const tags = html.match(/<meta\b[^>]*>/gi) || [];
    for (const tag of tags) {
      if (!new RegExp(`(?:property|name)\\s*=\\s*["']${prop}["']`, 'i').test(tag)) continue;
      const content = tag.match(/content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i);
      if (content) return content[1] ?? content[2];
    }
    return null;
  };
  const title = meta('og:title') || meta('twitter:title') || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
  const clean = title ? tidy(title) : '';
  return clean || null;
}

async function assertPublic(url, lookup) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) throw new Error('not a public address');
}

async function readLimited(res, maxBytes) {
  if (!res.body?.getReader) return (await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder('utf-8').decode(Buffer.concat(chunks.map((c) => Buffer.from(c))).subarray(0, maxBytes));
}

/**
 * Title of the page at `raw`. Returns { url, title } (title null if none could be read);
 * throws only for an address we don't accept at all.
 */
export async function fetchLinkTitle(raw, { fetchImpl = fetch, lookup = dnsLookup, timeoutMs = 5000, maxBytes = MAX_BYTES } = {}) {
  let url = cleanUrl(raw);
  if (!url) throw new Error('invalid url');
  const original = url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublic(url, lookup);
      const res = await fetchImpl(url, {
        redirect: 'manual', signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1', 'Accept-Language': 'fi,en;q=0.8' }
      });
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        url = cleanUrl(new URL(location, url).href);
        if (!url) return { url: original, title: null };
        continue;
      }
      if (!res.ok || !/html/i.test(res.headers.get('content-type') || '')) return { url: original, title: null };
      return { url: original, title: extractTitle(await readLimited(res, maxBytes)) };
    }
    return { url: original, title: null };
  } catch {
    return { url: original, title: null };
  } finally {
    clearTimeout(timer);
  }
}
