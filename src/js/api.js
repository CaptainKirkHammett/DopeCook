import { clearRecipeCache } from './cache.js';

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
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * quiet: true skips the "waking up" banner (used for background refreshes
 * while a saved copy is already on screen).
 */
export async function api(path, { method = 'GET', body, redirectOn401 = true, quiet = false } = {}) {
  startRequest(quiet);
  try {
    const res = await fetch(`/api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch { /* no JSON body */ }

    if (res.status === 401 && redirectOn401) {
      clearRecipeCache();
      location.hash = '#/login';
    }
    if (!res.ok) {
      throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
    }
    return data;
  } finally {
    endRequest(quiet);
  }
}
