// POST /api/suggest  { have: ["eggs", ...], ignoreBasics: true, lang, recipes: [{ id, title, ingredients }],
//                     more: true, exclude: [names already shown] }  → up to 20 new ideas per call
// AI suggestions: best family recipes + a few new ideas. Optional: 503 if no AI provider is set.
// Available to viewers too (it changes no recipes; it only counts usage against the daily cap).
import { app } from '@azure/functions';
import { requireAuth, deviceFor, authConfig, EDITOR } from '../lib/auth.js';
import { decideUse, limitMessage, memoryCounter } from '../lib/ailimits.js';
import { query, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';
import {
  aiConfig, buildMessages, callChat, parseSuggestions, checkFinished, cleanRecipes, within, AiError,
  CUISINE_GROUPS, MAX_IDEAS_TOTAL
} from '../lib/ai.js';
import { addDishImages } from '../lib/wiki.js';

const DB_WAIT_MS = 6000;
const PHOTO_WAIT_MS = 8000;

const memory = memoryCounter(); // backstop counts while the database is asleep
const pickCounts = (row) => ({ deviceUses: row.DeviceUses, totalCalls: row.TotalCalls });

app.http('aiSuggest', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'suggest',
  // ai-usage-only: not a data change, so viewers may use it (see tests/auth.test.js)
  handler: requireAuth(async (request, context, { role }) => {
    const config = aiConfig();
    // This device's ID (a new one is made, and sent back, if the phone doesn't have one yet).
    const device = deviceFor(request, authConfig().secret);
    const withDevice = (res) => (device.cookie ? { ...res, cookies: [device.cookie] } : res);
    if (!config) return { status: 503, jsonBody: { error: 'AI suggestions are not set up' } };

    let body = null;
    try { body = await request.json(); } catch { /* handled below */ }
    const have = (Array.isArray(body?.have) ? body.have : [])
      .map((h) => String(h).trim().slice(0, 60)).filter(Boolean).slice(0, 40);
    if (!have.length) return { status: 400, jsonBody: { error: 'Add a few ingredients first' } };

    try {
      // The database may be asleep (it can take ~a minute to wake), and Azure ends a request after
      // ~45 s. So database work waits at most DB_WAIT_MS; if it's slower, Ask AI goes ahead anyway.
      // One use = this tap; it makes up to two AI calls side by side (10 ideas each) = 20 ideas.
      // Limits: per device and password type, plus a family-wide total of calls (lib/ailimits.js).
      const roleCode = role === EDITOR ? 'e' : 'v';
      const counted = within((async () => {
        const stats = await query(
          `SELECT (SELECT COUNT(*) FROM dbo.AiUsage WHERE CalledAt >= CAST(SYSUTCDATETIME() AS DATE) AND DeviceId = @device) AS DeviceUses,
                  (SELECT ISNULL(SUM(CAST(Calls AS INT)), 0) FROM dbo.AiUsage WHERE CalledAt >= CAST(SYSUTCDATETIME() AS DATE)) AS TotalCalls`,
          (r) => r.input('device', sql.VarChar(32), device.id)
        );
        const decision = decideUse({ role, ...pickCounts(stats.recordset[0]), wanted: CUISINE_GROUPS.length });
        // Count the use before making the calls, so failures still count against the limits.
        if (decision.ok) {
          await query(
            'INSERT INTO dbo.AiUsage (DeviceId, Role, Calls) VALUES (@device, @role, @calls);',
            (r) => r.input('device', sql.VarChar(32), device.id).input('role', sql.Char(1), roleCode).input('calls', sql.TinyInt, decision.calls)
          );
        }
        return decision;
      })(), DB_WAIT_MS);

      // Recipes: the phone's copy if it sent one, otherwise the database (same time limit).
      const fromPhone = cleanRecipes(body?.recipes);
      const recipesPromise = fromPhone ?? within(query(
        `SELECT r.RecipeId, r.Title,
                (SELECT STRING_AGG(CAST(i.Name AS NVARCHAR(MAX)), N'|') FROM dbo.RecipeIngredients i
                 WHERE i.RecipeId = r.RecipeId) AS Names
         FROM dbo.Recipes r WHERE r.IsHidden = 0`
      ).then((rows) => rows.recordset.map((r) => ({
        id: r.RecipeId, title: r.Title, ingredients: String(r.Names || '').split('|').filter(Boolean)
      }))), DB_WAIT_MS, []);

      const [fromDb, recipes] = await Promise.all([counted, recipesPromise]);
      // Database still waking: decide from this server instance's own counts instead.
      if (!fromDb) context.warn?.('AiUsage not reachable in time; using the in-memory daily counts');
      const decision = fromDb ?? decideUse({ role, ...memory.counts(device.id), wanted: CUISINE_GROUPS.length });
      if (!decision.ok) return withDevice({ status: 429, jsonBody: { error: limitMessage(decision) } });
      memory.record(device.id, decision.calls);
      const calls = decision.calls;

      const more = body?.more === true; // "load 20 more": no family matches, skip dishes already shown
      const exclude = (Array.isArray(body?.exclude) ? body.exclude : [])
        .map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, MAX_IDEAS_TOTAL);
      const options = {
        ignoreBasics: body?.ignoreBasics !== false, lang: body?.lang === 'fi' ? 'fi' : 'en', exclude,
        theme: typeof body?.theme === 'string' ? body.theme : '' // optional wish, e.g. "joulu" or "vegan, barbecue"
      };

      const settled = await Promise.allSettled(CUISINE_GROUPS.slice(0, calls).map(async (cuisines, k) => {
        const messages = buildMessages(have, recipes, { ...options, cuisines, includeFamily: !more && k === 0 });
        const { content, usage, finishReason } = await callChat(messages, config);
        try {
          // `have` drops ideas that use none of our ingredients
          return { ...parseSuggestions(content, recipes.map((r) => r.id), have), usage };
        } catch (err) {
          // Short, secret-free hint in the Azure log for troubleshooting.
          context.warn?.(`AI answer unreadable (finish_reason=${finishReason}): ${String(content ?? '').slice(0, 300)}`);
          checkFinished(finishReason);
          throw err;
        }
      }));
      const ok = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
      if (!ok.length) throw settled[0].reason; // both calls failed: report the first error

      // One list, without repeats (within the batch or from earlier batches).
      const key = (i) => String(i.nativeName || i.title).toLowerCase().replace(/[^a-z0-9äöå]+/g, '');
      const seenKeys = new Set(exclude.map((x) => key({ title: x })));
      const newIdeas = [];
      for (const idea of ok.flatMap((r) => r.newIdeas)) {
        const k = key(idea);
        if (!k || seenKeys.has(k)) continue;
        seenKeys.add(k);
        newIdeas.push(idea);
      }
      const result = { familyMatches: more ? [] : (ok[0]?.familyMatches || []), newIdeas };

      if (fromDb) {
        const tokens = (f) => ok.reduce((sum, r) => sum + (r.usage?.[f] ?? 0), 0) || null;
        query(
          `UPDATE dbo.AiUsage SET InputTokens = @in, OutputTokens = @out
           WHERE UsageId = (SELECT MAX(UsageId) FROM dbo.AiUsage WHERE DeviceId = @device)`,
          (r) => r.input('in', sql.Int, tokens('prompt_tokens')).input('out', sql.Int, tokens('completion_tokens'))
            .input('device', sql.VarChar(32), device.id)
        ).catch(() => {});
      }

      const titles = new Map(recipes.map((r) => [r.id, r.title]));
      return withDevice({
        status: 200,
        jsonBody: {
          familyMatches: result.familyMatches.map((m) => ({ ...m, title: titles.get(m.recipeId) })),
          // Wikipedia photos; missing ones are skipped. Capped so the whole request stays under Azure's ~45 s.
          newIdeas: await within(addDishImages(result.newIdeas, { timeoutMs: 3000 }), PHOTO_WAIT_MS, result.newIdeas),
          remainingToday: Math.max(0, decision.remaining) // this device's uses left today
        }
      });
    } catch (err) {
      if (err instanceof AiError) {
        context.warn(`AI error: ${err.message}`);
        return withDevice({ status: err.status, jsonBody: { error: err.message } });
      }
      return serverError(context, err);
    }
  })
});
