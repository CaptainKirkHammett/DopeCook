// Claims one AI use for a device: checks the daily limits (lib/ailimits.js) and records the use.
// Shared by Ask AI and "fill recipe with AI". The database may be asleep (waking takes up to a
// minute, Azure ends requests after ~45 s), so it waits at most DB_WAIT_MS and otherwise decides
// from this server instance's own counts; the database still records the use once it's awake.
import { query, sql } from './db.js';
import { EDITOR } from './auth.js';
import { decideUse, memoryCounter } from './ailimits.js';
import { within } from './ai.js';

export const DB_WAIT_MS = 6000;
const memory = memoryCounter();

/**
 * Resolves to { decision, fromDb }. decision: { ok, calls, remaining } or { ok: false, reason, limit }.
 * `wanted` = AI calls this use would like to make.
 */
export async function claimUse({ deviceId, role, wanted = 1, context, db = { query, sql } }) {
  const fromDb = await within((async () => {
    const stats = await db.query(
      `SELECT (SELECT COUNT(*) FROM dbo.AiUsage WHERE CalledAt >= CAST(SYSUTCDATETIME() AS DATE) AND DeviceId = @device) AS DeviceUses,
              (SELECT ISNULL(SUM(CAST(Calls AS INT)), 0) FROM dbo.AiUsage WHERE CalledAt >= CAST(SYSUTCDATETIME() AS DATE)) AS TotalCalls`,
      (r) => r.input('device', db.sql.VarChar(32), deviceId)
    );
    const row = stats.recordset[0];
    const decision = decideUse({ role, deviceUses: row.DeviceUses, totalCalls: row.TotalCalls, wanted });
    // Recorded before the AI is called, so failed calls still count against the limits.
    if (decision.ok) {
      await db.query(
        'INSERT INTO dbo.AiUsage (DeviceId, Role, Calls) VALUES (@device, @role, @calls);',
        (r) => r.input('device', db.sql.VarChar(32), deviceId).input('role', db.sql.Char(1), role === EDITOR ? 'e' : 'v')
          .input('calls', db.sql.TinyInt, decision.calls)
      );
    }
    return decision;
  })(), DB_WAIT_MS);

  if (!fromDb) context?.warn?.('AiUsage not reachable in time; using the in-memory daily counts');
  const decision = fromDb ?? decideUse({ role, ...memory.counts(deviceId), wanted });
  if (decision.ok) memory.record(deviceId, decision.calls);
  return { decision, fromDb: Boolean(fromDb) };
}
