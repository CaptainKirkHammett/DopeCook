import { clearRecipeCache } from './cache.js';
import { t } from './i18n.js';

// Fetch wrapper: JSON in/out, redirects to login on 401,
// and shows a "waking up" message when the database is slow to respond.

const SLOW_MS = 2000;

let pending = 0;
let slowTimer = null;

function setWaking(visible) {
  const el = document.getElementById('waking');
  if (el) el.hidden = !visible;
}

function startRequest(quiet) {
  if (quiet) return;
  pending += 1;
  if (pending === 1) slowTimer = setTimeout(() => setWaking(true), SLOW_MS);
}

function endRequest(quiet) {
  if (quiet) return;
  pending = Math.max(0, pending - 1);
  if (pending === 0) {
    clearTimeout(slowTimer);
    setWaking(false);
  }
}

export class ApiError extends Error {
  constructor(status, message, body = null) {
    super(message);
    this.status = status;
    this.body = body; // the server's JSON, e.g. { conflictId } on a 409
  }
}

/**
 * quiet: true skips the "waking up" banner (used for background refreshes
 * while a saved copy is already on screen).
 */
export async function api(path, { method = 'GET', body, redirectOn401 = true, quiet = false } = {}) {
  startRequest(quiet);
  try {
    // A Blob (e.g. a photo) is sent as raw bytes; anything else as JSON.
    const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
    const headers = { Accept: 'application/json' };
    if (isBlob) headers['Content-Type'] = body.type || 'application/octet-stream';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(`/api/${path}`, {
        method,
        credentials: 'same-origin',
        headers,
        body: body === undefined ? undefined : (isBlob ? body : JSON.stringify(body))
      });
    } catch {
      throw new ApiError(0, navigator.onLine === false ? t('err.offline') : t('err.unreachable'));
    }
    let data = null;
    try { data = await res.json(); } catch { /* no JSON body */ }

    if (res.status === 401 && redirectOn401) {
      clearRecipeCache();
      location.hash = '#/login';
    }
    if (!res.ok) {
      // Common errors in the interface language; others keep the server's (English) message.
      const known = { 403: 'err.readOnly', 404: 'err.notFound', 500: 'err.generic', 503: 'err.waking' }[res.status];
      throw new ApiError(res.status, known && res.status !== 404 ? t(known) : (data?.error || t('err.generic')), data);
    }
    return data;
  } finally {
    endRequest(quiet);
  }
}
