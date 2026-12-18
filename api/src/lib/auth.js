// Shared-password authentication with an HMAC-signed session cookie.
// Pure functions take secrets as arguments so they can be unit-tested;
// the wrappers at the bottom read them from environment variables.
import crypto from 'node:crypto';

export const COOKIE_NAME = 'dc_session';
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
export function passwordVersion(secret, password) {
  return hmac(secret, `pw:${password}`).slice(0, 16);
}

export function signToken({ secret, password, now = Date.now(), days = SESSION_DAYS }) {
  const payload = b64url(JSON.stringify({ exp: now + days * 86400000, pv: passwordVersion(secret, password) }));
  return `${payload}.${hmac(secret, payload)}`;
}

export function verifyToken(token, { secret, password, now = Date.now() }) {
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
  return safeEqual(data.pv, passwordVersion(secret, password));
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
  return { secret: process.env.SESSION_SECRET, password: process.env.FAMILY_PASSWORD };
}

export const notConfigured = (err) => ({ status: 500, jsonBody: { error: `Server is not configured: ${err.message}` } });

export function isAuthenticated(request) {
  const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
  return verifyToken(token, authConfig());
}

export const unauthorized = () => ({ status: 401, jsonBody: { error: 'Not logged in' } });

/** Wrap a handler so it only runs for logged-in requests. */
export function requireAuth(handler) {
  return async (request, context) => {
    try {
      if (!isAuthenticated(request)) return unauthorized();
    } catch (err) {
      context.error(err.message);
      return err instanceof ConfigError ? notConfigured(err) : { status: 500, jsonBody: { error: 'Something went wrong' } };
    }
    return handler(request, context);
  };
}
