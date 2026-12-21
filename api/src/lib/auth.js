// Shared-password authentication with an HMAC-signed session cookie.
// Pure functions take secrets as arguments so they can be unit-tested;
// the wrappers at the bottom read them from environment variables.
import crypto from 'node:crypto';

export const COOKIE_NAME = 'dc_session';

// Two roles: 'editor' (FAMILY_PASSWORD, full access) and 'viewer' (VIEWER_PASSWORD, read-only).
export const EDITOR = 'editor';
export const VIEWER = 'viewer';
export const SESSION_DAYS = 180;

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function hmac(secret, data) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

/** Constant-time string comparison (lengths may differ). */
export function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Short fingerprint of the current password; changing the password invalidates old tokens. */
/** Short fingerprint of a role's current password; changing it logs out only that role. */
export function passwordVersion(secret, password, role = EDITOR) {
  // Editor tokens keep the original format so existing logins stay valid.
  const label = role === EDITOR ? `pw:${password}` : `${role}:pw:${password}`;
  return hmac(secret, label).slice(0, 16);
}

/** Which role a typed password grants, or null. The family password wins if both are the same. */
export function resolveRole(typed, { password, viewerPassword }) {
  if (typeof typed !== 'string' || !typed) return null;
  if (safeEqual(typed, password)) return EDITOR;
  if (viewerPassword && safeEqual(typed, viewerPassword)) return VIEWER;
  return null;
}

export function signToken({ secret, password, role = EDITOR, now = Date.now(), days = SESSION_DAYS }) {
  const data = { exp: now + days * 86400000, pv: passwordVersion(secret, password, role) };
  if (role !== EDITOR) data.r = role;
  const payload = b64url(JSON.stringify(data));
  return `${payload}.${hmac(secret, payload)}`;
}

/**
 * Returns the token's role ('editor' | 'viewer') if it is valid, otherwise false.
 * Tokens without a role are editor tokens (issued before roles existed).
 */
export function verifyToken(token, { secret, password, viewerPassword, now = Date.now() }) {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sig, hmac(secret, payload))) return false;
  let data;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  if (typeof data.exp !== 'number' || data.exp <= now) return false;
  const role = data.r === VIEWER ? VIEWER : EDITOR;
  const rolePassword = role === VIEWER ? viewerPassword : password;
  if (!rolePassword || typeof data.pv !== 'string') return false; // e.g. VIEWER_PASSWORD removed
  return safeEqual(data.pv, passwordVersion(secret, rolePassword, role)) ? role : false;
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

/** Client IP from the forwarding header, hashed so raw IPs are never stored. */
export function hashIp(forwardedFor, secret) {
  const first = (forwardedFor || 'unknown').split(',')[0].trim();
  // Strip a trailing :port from IPv4 ("1.2.3.4:5678"); leave IPv6 alone.
  const ip = /^\d+\.\d+\.\d+\.\d+:\d+$/.test(first) ? first.split(':')[0] : first;
  return crypto.createHash('sha256').update(`${secret}|${ip}`).digest('hex');
}

export function sessionCookie(token) {
  return {
    name: COOKIE_NAME,
    value: token,
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    maxAge: SESSION_DAYS * 86400
  };
}

export function clearedCookie() {
  return { name: COOKIE_NAME, value: '', path: '/', httpOnly: true, secure: true, sameSite: 'Strict', maxAge: 0 };
}

// ---- Environment-backed helpers -------------------------------------------

export class ConfigError extends Error {}

/** Names the missing/invalid settings without ever revealing their values. */
export function configProblems(env = process.env) {
  const problems = [];
  if (!env.FAMILY_PASSWORD) problems.push('FAMILY_PASSWORD is missing');
  if (!env.SESSION_SECRET) problems.push('SESSION_SECRET is missing');
  else if (env.SESSION_SECRET.length < 32) problems.push('SESSION_SECRET is shorter than 32 characters');
  return problems;
}

export function authConfig() {
  const problems = configProblems();
  if (problems.length) throw new ConfigError(problems.join('; '));
  return {
    secret: process.env.SESSION_SECRET,
    password: process.env.FAMILY_PASSWORD,
    viewerPassword: process.env.VIEWER_PASSWORD || null // optional
  };
}

// ---- Device ID (for per-device AI limits) ----
// A random ID in its own signed cookie. Not personal data; it survives logging out so the daily
// AI allowance can't be reset that way. Clearing cookies or a private window does give a new one.
export const DEVICE_COOKIE = 'dc_device';
export const DEVICE_DAYS = 400; // browsers cap cookie lifetime at 400 days

/** A new signed device cookie value: "<id>.<signature>". */
export function newDeviceValue(secret, random = crypto.randomBytes(16)) {
  const id = b64url(random);
  return `${id}.${hmac(secret, `device|${id}`)}`;
}

/** The device ID from a signed value, or null if missing or tampered with. */
export function readDeviceValue(value, secret) {
  const [id, sig] = String(value || '').split('.');
  if (!id || !sig || !/^[A-Za-z0-9_-]{16,32}$/.test(id)) return null;
  return safeEqual(sig, hmac(secret, `device|${id}`)) ? id : null;
}

export function deviceCookie(value) {
  return { name: DEVICE_COOKIE, value, path: '/', httpOnly: true, secure: true, sameSite: 'Strict', maxAge: DEVICE_DAYS * 86400 };
}

/** This request's device ID; `cookie` is set when a new one had to be made (send it back). */
export function deviceFor(request, secret) {
  const existing = readDeviceValue(parseCookies(request.headers.get('cookie'))[DEVICE_COOKIE], secret);
  if (existing) return { id: existing, cookie: null };
  const value = newDeviceValue(secret);
  return { id: value.split('.')[0], cookie: deviceCookie(value) };
}

export const notConfigured = (err) => ({ status: 500, jsonBody: { error: `Server is not configured: ${err.message}` } });

/** The request's role ('editor' | 'viewer'), or false if not logged in. */
export function getRole(request) {
  const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
  return verifyToken(token, authConfig());
}

export const isAuthenticated = (request) => Boolean(getRole(request));

export const readOnly = () => ({ status: 403, jsonBody: { error: 'Read-only access: you can view recipes but not change them' } });

export const unauthorized = () => ({ status: 401, jsonBody: { error: 'Not logged in' } });

/** Wrap a handler so it only runs for logged-in requests. */
/**
 * Wrap a handler so it only runs for logged-in requests.
 * { write: true } additionally requires the editor role (viewers get 403).
 * The handler receives (request, context, { role }).
 */
export function requireAuth(handler, { write = false } = {}) {
  return async (request, context) => {
    let role;
    try {
      role = getRole(request);
      if (!role) return unauthorized();
    } catch (err) {
      context.error(err.message);
      return err instanceof ConfigError ? notConfigured(err) : { status: 500, jsonBody: { error: 'Something went wrong' } };
    }
    if (write && role !== EDITOR) return readOnly();
    return handler(request, context, { role });
  };
}
