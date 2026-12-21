// POST /api/login, POST /api/logout, GET /api/session
import { app } from '@azure/functions';
import {
  authConfig, resolveRole, signToken, hashIp, sessionCookie, clearedCookie, requireAuth, deviceFor,
  ConfigError, notConfigured
} from '../lib/auth.js';
import { query, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';
import { aiConfig } from '../lib/ai.js';

const MAX_FAILURES = 10;
const WINDOW_MINUTES = 15;

app.http('login', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'login',
  handler: async (request, context) => {
    try {
      const config = authConfig();
      const { secret } = config;
      const ipHash = hashIp(request.headers.get('x-forwarded-for'), secret);

      const recent = await query(
        `SELECT COUNT(*) AS Failures FROM dbo.LoginAttempts
         WHERE IpHash = @ip AND Succeeded = 0 AND AttemptedAt > DATEADD(MINUTE, -@win, SYSUTCDATETIME())`,
        (r) => r.input('ip', sql.VarChar(64), ipHash).input('win', sql.Int, WINDOW_MINUTES)
      );
      if (recent.recordset[0].Failures >= MAX_FAILURES) {
        return { status: 429, jsonBody: { error: `Too many attempts. Try again in ${WINDOW_MINUTES} minutes.` } };
      }

      let body = {};
      try { body = await request.json(); } catch { /* empty or invalid body */ }
      const role = resolveRole(body.password, config);
      const ok = Boolean(role);

      await query(
        `INSERT INTO dbo.LoginAttempts (IpHash, Succeeded) VALUES (@ip, @ok);
         DELETE FROM dbo.LoginAttempts WHERE AttemptedAt < DATEADD(DAY, -1, SYSUTCDATETIME());`,
        (r) => r.input('ip', sql.VarChar(64), ipHash).input('ok', sql.Bit, ok)
      );

      if (!ok) return { status: 401, jsonBody: { error: 'Wrong password' } };
      const rolePassword = role === 'viewer' ? config.viewerPassword : config.password;
      return {
        status: 200,
        jsonBody: { ok: true, role },
        // Also make sure this device has its ID (kept across logouts, for per-device AI limits).
        cookies: [sessionCookie(signToken({ secret, password: rolePassword, role })), deviceFor(request, secret).cookie].filter(Boolean)
      };
    } catch (err) {
      if (err instanceof ConfigError) return notConfigured(err);
      return serverError(context, err);
    }
  }
});

// Logout only clears the cookie and returns no data, so it needs no auth.
app.http('logout', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'logout',
  handler: async () => ({ status: 200, jsonBody: { ok: true }, cookies: [clearedCookie()] })
});

app.http('session', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'session',
  handler: requireAuth(async (request, context, { role }) => ({
    status: 200,
    jsonBody: { ok: true, role, aiEnabled: Boolean(aiConfig()) }
  }))
});
