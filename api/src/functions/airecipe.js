// POST /api/ai-recipe  { title, servings, lang, categories }  → { recipe }  (editors only)
// "Fill with AI" in the new-recipe form. Counts as one AI use for this device (same daily limits).
import { app } from '@azure/functions';
import { requireAuth, deviceFor, authConfig } from '../lib/auth.js';
import { aiConfig, callChat, checkFinished, AiError } from '../lib/ai.js';
import { limitMessage } from '../lib/ailimits.js';
import { claimUse } from '../lib/usage.js';
import { buildRecipeMessages, parseRecipe } from '../lib/airecipe.js';
import { serverError } from '../lib/respond.js';

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

app.http('aiRecipe', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'ai-recipe',
  handler: requireAuth(async (request, context, { role }) => {
    const config = aiConfig();
    if (!config) return { status: 503, jsonBody: { error: 'AI is not set up' } };
    const body = await readJson(request);
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    if (!title) return { status: 400, jsonBody: { error: 'Write the dish name first' } };
    const servings = Number(body?.servings) > 0 && Number(body.servings) <= 100 ? Number(body.servings) : 4;
    const lang = body?.lang === 'en' ? 'en' : 'fi';
    const categories = (Array.isArray(body?.categories) ? body.categories : [])
      .map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 20);

    const device = deviceFor(request, authConfig().secret);
    const withDevice = (res) => (device.cookie ? { ...res, cookies: [device.cookie] } : res);
    try {
      const { decision } = await claimUse({ deviceId: device.id, role, wanted: 1, context });
      if (!decision.ok) return withDevice({ status: 429, jsonBody: { error: limitMessage(decision) } });

      const { content, finishReason } = await callChat(buildRecipeMessages(title, { lang, servings, categories }), config);
      const recipe = parseRecipe(content, { fallbackTitle: title, servings });
      if (!recipe) {
        checkFinished(finishReason);
        return withDevice({ status: 422, jsonBody: { error: "The AI couldn't write a recipe for that name. Check the spelling or try another name." } });
      }
      return withDevice({ status: 200, jsonBody: { recipe, remainingToday: Math.max(0, decision.remaining) } });
    } catch (err) {
      if (err instanceof AiError) return withDevice({ status: err.status, jsonBody: { error: err.message } });
      return serverError(context, err);
    }
  }, { write: true })
});
