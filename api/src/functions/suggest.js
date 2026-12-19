// POST /api/suggest  { have: ["eggs", ...], ignoreBasics: true }
// AI suggestions: best family recipes + a few new ideas. Optional: 503 if no AI provider is set.
// Available to viewers too (it changes no recipes; it only counts usage against the daily cap).
import { app } from '@azure/functions';
import { requireAuth } from '../lib/auth.js';
import { query, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';
import { aiConfig, buildMessages, callChat, parseSuggestions, checkFinished, AiError, DAILY_LIMIT } from '../lib/ai.js';
import { addDishImages } from '../lib/wiki.js';

app.http('aiSuggest', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'suggest',
  // ai-usage-only: not a data change, so viewers may use it (see tests/auth.test.js)
  handler: requireAuth(async (request, context) => {
    const config = aiConfig();
    if (!config) return { status: 503, jsonBody: { error: 'AI suggestions are not set up' } };

    let body = null;
    try { body = await request.json(); } catch { /* handled below */ }
    const have = (Array.isArray(body?.have) ? body.have : [])
      .map((h) => String(h).trim().slice(0, 60)).filter(Boolean).slice(0, 40);
    if (!have.length) return { status: 400, jsonBody: { error: 'Add a few ingredients first' } };

    try {
      const used = await query(
        `SELECT COUNT(*) AS N FROM dbo.AiUsage WHERE CalledAt >= CAST(SYSUTCDATETIME() AS DATE)`
      );
      const usedToday = used.recordset[0].N;
      if (usedToday >= DAILY_LIMIT) {
        return { status: 429, jsonBody: { error: `Today's ${DAILY_LIMIT} AI requests are used up. Try again tomorrow.` } };
      }

      const rows = await query(
        `SELECT r.RecipeId, r.Title,
                (SELECT STRING_AGG(CAST(i.Name AS NVARCHAR(MAX)), N'|') FROM dbo.RecipeIngredients i
                 WHERE i.RecipeId = r.RecipeId) AS Names
         FROM dbo.Recipes r WHERE r.IsHidden = 0`
      );
      const recipes = rows.recordset.map((r) => ({
        id: r.RecipeId, title: r.Title, ingredients: String(r.Names || '').split('|').filter(Boolean)
      }));

      const messages = buildMessages(have, recipes, { ignoreBasics: body?.ignoreBasics !== false, lang: body?.lang === 'fi' ? 'fi' : 'en' });
      // Count the call before making it, so failures still count against the cap.
      await query('INSERT INTO dbo.AiUsage DEFAULT VALUES;');
      const { content, usage, finishReason } = await callChat(messages, config);
      let result;
      try {
        result = parseSuggestions(content, recipes.map((r) => r.id));
      } catch (err) {
        // Short, secret-free hint in the Azure log for troubleshooting.
        context.warn?.(`AI answer unreadable (finish_reason=${finishReason}): ${String(content ?? '').slice(0, 300)}`);
        checkFinished(finishReason);
        throw err;
      }
      query(
        `UPDATE dbo.AiUsage SET InputTokens = @in, OutputTokens = @out
         WHERE UsageId = (SELECT MAX(UsageId) FROM dbo.AiUsage)`,
        (r) => r.input('in', sql.Int, usage.prompt_tokens ?? null).input('out', sql.Int, usage.completion_tokens ?? null)
      ).catch(() => {});

      const titles = new Map(recipes.map((r) => [r.id, r.title]));
      return {
        status: 200,
        jsonBody: {
          familyMatches: result.familyMatches.map((m) => ({ ...m, title: titles.get(m.recipeId) })),
          newIdeas: await addDishImages(result.newIdeas), // Wikipedia photos; missing ones are skipped
          remainingToday: Math.max(0, DAILY_LIMIT - usedToday - 1)
        }
      };
    } catch (err) {
      if (err instanceof AiError) {
        context.warn(`AI error: ${err.message}`);
        return { status: err.status, jsonBody: { error: err.message } };
      }
      return serverError(context, err);
    }
  })
});
