// "Ruokalista" (meal plan): a shared set of main dishes.
//   POST /api/plan-suggest   AI fills the free places of a set (editors, one AI use)
//   GET  /api/meal-plan      the current (newest) plan, for everyone
//   POST /api/meal-plan      save an accepted set as the current plan (editors)
//   PUT  /api/meal-plan/items/{id}   { cooked } tick a dish as eaten (editors)
import { app } from '@azure/functions';
import { requireAuth, deviceFor, authConfig } from '../lib/auth.js';
import { query, transaction, sql } from '../lib/db.js';
import { aiConfig, callChat, checkFinished, cleanRecipes, cleanTheme, text, AiError } from '../lib/ai.js';
import { limitMessage } from '../lib/ailimits.js';
import { claimUse } from '../lib/usage.js';
import { planTargets, buildPlanMessages, parsePlan, cleanIdea, MAX_DISHES } from '../lib/planner.js';
import { parseId } from '../lib/recipe.js';
import { serverError } from '../lib/respond.js';


async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}
const strings = (v, n, max) => (Array.isArray(v) ? v : []).map((x) => String(x ?? '').trim().slice(0, max)).filter(Boolean).slice(0, n);

app.http('planSuggest', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'plan-suggest',
  handler: requireAuth(async (request, context, { role }) => {
    const config = aiConfig();
    if (!config) return { status: 503, jsonBody: { error: 'AI is not set up' } };
    const body = await readJson(request);
    // "to try" (not cooked yet) comes with the phone's list; the AI includes at most one such recipe.
    const toTry = new Set((Array.isArray(body?.recipes) ? body.recipes : []).filter((r) => r?.toTry === true).map((r) => parseId(r?.id)));
    const recipes = (cleanRecipes(body?.recipes) ?? []).map((r) => ({ ...r, toTry: toTry.has(r.id) }));
    // Locked dishes are own recipes ({ recipeId, title }); anything else is ignored.
    const locked = (Array.isArray(body?.locked) ? body.locked : []).slice(0, MAX_DISHES)
      .map((d) => parseId(d?.recipeId) && { recipeId: parseId(d.recipeId), title: text(d?.title, 200) }).filter(Boolean);
    const { total, free } = planTargets(body?.count, locked);
    if (free === 0) return { status: 400, jsonBody: { error: 'Every dish is locked' } };
    const avoid = (Array.isArray(body?.avoid) ? body.avoid : []).slice(0, 30);
    const avoidIds = avoid.map((a) => parseId(a?.recipeId)).filter(Boolean);
    const avoidTitles = strings(avoid.map((a) => a?.title), 30, 200);
    // Nothing left to choose from: say so without spending an AI use.
    const used = new Set([...locked.map((d) => d.recipeId), ...avoidIds]);
    if (!recipes.some((r) => !used.has(r.id))) {
      return { status: 422, jsonBody: { error: 'No other recipes to choose from.', code: 'no-recipes' } };
    }
    const servings = Number(body?.servings) > 0 && Number(body.servings) <= 100 ? Number(body.servings) : 8;

    const device = deviceFor(request, authConfig().secret);
    const withDevice = (res) => (device.cookie ? { ...res, cookies: [device.cookie] } : res);
    try {
      const { decision } = await claimUse({ deviceId: device.id, role, wanted: 1, context });
      if (!decision.ok) return withDevice({ status: 429, jsonBody: { error: limitMessage(decision) } });

      const messages = buildPlanMessages({
        total, free, recipes, locked, servings,
        avoid: avoidTitles, have: strings(body?.have, 40, 60), wish: cleanTheme(body?.wish)
      });
      const { content, finishReason } = await callChat(messages, config);
      const dishes = parsePlan(content, {
        recipeIds: recipes.map((r) => r.id), lockedIds: locked.map((d) => d.recipeId).filter(Boolean),
        avoidIds, free
      });
      if (!dishes.length) {
        checkFinished(finishReason);
        return withDevice({ status: 422, jsonBody: { error: "The AI couldn't put a set together. Try again." } });
      }
      return withDevice({ status: 200, jsonBody: { dishes, remainingToday: Math.max(0, decision.remaining) } });
    } catch (err) {
      if (err instanceof AiError) return withDevice({ status: err.status, jsonBody: { error: err.message } });
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('mealPlanGet', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'meal-plan',
  // ?id=N shows an older plan; without it (or with an unknown id) the newest. Also returns the list of
  // all saved plans (newest first) for the history dropdown. Plans are never deleted.
  handler: requireAuth(async (request, context) => {
    const wanted = parseId(request.query.get('id'));
    try {
      const result = await query(
        `DECLARE @plan INT = COALESCE(
           (SELECT PlanId FROM dbo.MealPlans WHERE PlanId = @id),
           (SELECT TOP 1 PlanId FROM dbo.MealPlans ORDER BY AcceptedAt DESC, PlanId DESC));
         SELECT PlanId, Servings, Wish, AcceptedAt FROM dbo.MealPlans WHERE PlanId = @plan;
         SELECT i.ItemId, i.RecipeId, COALESCE(r.Title, i.Title) AS Title, i.IdeaJson, i.Shares, i.Cooked,
                CAST(CASE WHEN r.RecipeId IS NULL OR r.IsHidden = 1 THEN 0 ELSE 1 END AS BIT) AS RecipeAvailable
         FROM dbo.MealPlanItems i LEFT JOIN dbo.Recipes r ON r.RecipeId = i.RecipeId
         WHERE i.PlanId = @plan ORDER BY i.SortOrder;
         SELECT TOP 200 p.PlanId, p.AcceptedAt, p.Wish,
                (SELECT COUNT(*) FROM dbo.MealPlanItems i WHERE i.PlanId = p.PlanId) AS Dishes
         FROM dbo.MealPlans p ORDER BY p.AcceptedAt DESC, p.PlanId DESC;`,
        (r) => r.input('id', sql.Int, wanted)
      );
      const [plans, items, history] = result.recordsets;
      const saved = history.map((h) => ({ id: h.PlanId, acceptedAt: h.AcceptedAt, wish: h.Wish, dishes: h.Dishes }));
      if (!plans.length) return { status: 200, jsonBody: { plan: null, plans: saved } };
      const parse = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };
      return {
        status: 200,
        jsonBody: {
          plan: {
            id: plans[0].PlanId, servings: Number(plans[0].Servings), wish: plans[0].Wish, acceptedAt: plans[0].AcceptedAt,
            items: items.map((i) => ({
              id: i.ItemId, recipeId: i.RecipeAvailable ? i.RecipeId : null, title: i.Title,
              idea: i.IdeaJson ? parse(i.IdeaJson, null) : null,
              shares: i.Shares ? i.Shares.split('|').filter(Boolean) : [], cooked: Boolean(i.Cooked)
            }))
          },
          plans: saved
        }
      };
    } catch (err) {
      return serverError(context, err);
    }
  })
});

app.http('mealPlanSave', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'meal-plan',
  handler: requireAuth(async (request, context) => {
    const body = await readJson(request);
    const items = (Array.isArray(body?.items) ? body.items : []).slice(0, MAX_DISHES).map((d) => {
      const recipeId = parseId(d?.recipeId);
      const idea = recipeId ? null : cleanIdea(d?.idea ?? d);
      const title = text(d?.title, 200) || idea?.title;
      return title ? { recipeId, idea, title, shares: strings(d?.shares, 10, 60).map((s) => s.replace(/\|/g, ' ')).join('|') } : null;
    }).filter(Boolean);
    if (!items.length) return { status: 400, jsonBody: { error: 'The set has no dishes' } };
    const servings = Number(body?.servings) > 0 && Number(body.servings) <= 100 ? Number(body.servings) : 8;
    try {
      const planId = await transaction(async (newRequest) => {
        const plan = await newRequest().input('servings', sql.Decimal(6, 2), servings).input('wish', sql.NVarChar(200), cleanTheme(body?.wish) || null)
          .query('INSERT INTO dbo.MealPlans (Servings, Wish) OUTPUT INSERTED.PlanId VALUES (@servings, @wish);');
        const id = plan.recordset[0].PlanId;
        for (const [index, item] of items.entries()) {
          // Own recipes are checked: an unknown id is stored as a plain title.
          await newRequest()
            .input('plan', sql.Int, id).input('sort', sql.Int, index + 1)
            .input('recipe', sql.Int, item.recipeId).input('title', sql.NVarChar(200), item.title)
            .input('idea', sql.NVarChar(sql.MAX), item.idea ? JSON.stringify(item.idea) : null)
            .input('shares', sql.NVarChar(400), item.shares.slice(0, 400) || null)
            .query(`INSERT INTO dbo.MealPlanItems (PlanId, SortOrder, RecipeId, Title, IdeaJson, Shares)
                    VALUES (@plan, @sort, (SELECT RecipeId FROM dbo.Recipes WHERE RecipeId = @recipe), @title, @idea, @shares);`);
        }
        return id;
      });
      return { status: 201, jsonBody: { planId } };
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('mealPlanCooked', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'meal-plan/items/{id}',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return { status: 404, jsonBody: { error: 'Dish not found' } };
    const body = await readJson(request);
    try {
      const res = await query('UPDATE dbo.MealPlanItems SET Cooked = @cooked WHERE ItemId = @id;',
        (r) => r.input('id', sql.Int, id).input('cooked', sql.Bit, body?.cooked === true));
      return res.rowsAffected[0] ? { status: 200, jsonBody: { ok: true } } : { status: 404, jsonBody: { error: 'Dish not found' } };
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

