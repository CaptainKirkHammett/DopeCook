// Provider-agnostic AI helper: any OpenAI-compatible Chat Completions endpoint
// (GitHub Models by default; Azure OpenAI, Gemini's OpenAI endpoint, etc. also work).
// Plain fetch, standard fields only. Configured by AI_ENDPOINT, AI_API_KEY, AI_MODEL.

export const DAILY_LIMIT = 30;
export const MAX_RECIPES_IN_PROMPT = 150;

export function aiConfig(env = process.env) {
  const { AI_ENDPOINT: endpoint, AI_API_KEY: key, AI_MODEL: model } = env;
  return endpoint && key && model ? { endpoint, key, model } : null;
}

export class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

const BASIC_WORDS = new Set(['salt', 'pepper', 'water', 'oil', 'sugar', 'suola', 'pippuri', 'vesi', 'öljy', 'sokeri']);

/** Rough overlap count, used only to pick which recipes to send when there are many. */
function overlap(recipe, have) {
  const names = recipe.ingredients.map((n) => n.toLowerCase());
  return have.filter((h) => names.some((n) => n.includes(h.toLowerCase()))).length;
}

/** Builds the chat messages. Recipes: [{ id, title, ingredients: [names] }]. */
export function buildMessages(have, recipes, { ignoreBasics = true, lang = 'en' } = {}) {
  const chosen = recipes.length > MAX_RECIPES_IN_PROMPT
    ? [...recipes].sort((a, b) => overlap(b, have) - overlap(a, have)).slice(0, MAX_RECIPES_IN_PROMPT)
    : recipes;
  const lines = chosen.map((r) => {
    const ings = r.ingredients.filter((n) => !(ignoreBasics && BASIC_WORDS.has(n.toLowerCase().trim())));
    return `${r.id} | ${r.title} | ${ings.join(', ')}`.slice(0, 400);
  });
  const system = [
    'You help a family decide what to cook. Answer with JSON only, no other text, in exactly this shape:',
    '{"familyMatches":[{"recipeId":123,"reason":"short reason"}],"newIdeas":[{"title":"...","ingredients":["..."],"method":"2-3 short sentences"}]}',
    'familyMatches: up to 5 recipes from the family list that fit best what they have (use the numeric id from the list). Empty if none fit.',
    'newIdeas: up to 3 simple dishes that mainly use what they have; assume salt, pepper, oil and water are available.',
    'Keep it short and practical.',
    lang === 'fi'
      ? 'Write reasons, titles, ingredients and methods in Finnish (suomeksi).'
      : 'Write everything in English.'
  ].join('\n');
  const user = [
    `Ingredients we have: ${have.join(', ')}`,
    '',
    'Family recipes (id | title | ingredients):',
    ...(lines.length ? lines : ['(none yet)'])
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Pulls the JSON object out of the model's answer and keeps only valid, known parts. */
export function parseSuggestions(content, validIds) {
  if (typeof content !== 'string') throw new AiError('The AI gave an empty answer');
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0 || end <= start) throw new AiError('The AI answer was not in the expected format');
  let data;
  try {
    data = JSON.parse(content.slice(start, end + 1));
  } catch {
    throw new AiError('The AI answer was not in the expected format');
  }
  const ids = new Set(validIds);
  const seen = new Set();
  const familyMatches = (Array.isArray(data.familyMatches) ? data.familyMatches : [])
    .map((m) => ({ recipeId: Number(m?.recipeId), reason: text(m?.reason, 200) }))
    .filter((m) => ids.has(m.recipeId) && !seen.has(m.recipeId) && seen.add(m.recipeId))
    .slice(0, 5);
  const newIdeas = (Array.isArray(data.newIdeas) ? data.newIdeas : [])
    .map((i) => ({
      title: text(i?.title, 120),
      ingredients: (Array.isArray(i?.ingredients) ? i.ingredients : []).map((x) => text(x, 100)).filter(Boolean).slice(0, 20),
      method: text(i?.method, 600)
    }))
    .filter((i) => i.title)
    .slice(0, 3);
  return { familyMatches, newIdeas };
}

/** Calls the chat endpoint. Returns { content, usage }. Throws AiError with a friendly message. */
export async function callChat(messages, config, { fetchImpl = fetch, timeoutMs = 25000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.key}` },
      body: JSON.stringify({ model: config.model, messages, max_tokens: 1000, temperature: 0.4 }),
      signal: controller.signal
    });
  } catch {
    throw new AiError('The AI service did not answer in time');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) throw new AiError('The free AI limit is used up for now. Try again later.', 429);
  if (res.status === 401 || res.status === 403) throw new AiError('The AI key was refused. Check AI_API_KEY in Azure.', 502);
  if (!res.ok) throw new AiError(`The AI service had a problem (${res.status})`, 502);
  let body;
  try { body = await res.json(); } catch { throw new AiError('The AI service sent an unreadable answer'); }
  return { content: body?.choices?.[0]?.message?.content, usage: body?.usage || {} };
}
