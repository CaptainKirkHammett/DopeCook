// Provider-agnostic AI helper: any OpenAI-compatible Chat Completions endpoint
// (e.g. Gemini's OpenAI endpoint, Claude, Groq, Azure OpenAI).
// Plain fetch, standard fields only. Configured by AI_ENDPOINT, AI_API_KEY, AI_MODEL.

export const MAX_RECIPES_IN_PROMPT = 150;
// Room for the answer. Newer "thinking" models (e.g. Gemini 2.5+) count their hidden thinking
// against this limit, so 1000 cut their JSON short. It's a ceiling, not a cost: a normal answer
// is still ~500-800 tokens.
export const MAX_TOKENS = 6000; // full authentic ingredient lists for 10 ideas need room
// Higher = more varied, less obvious ideas (0..2 in the Chat Completions API).
export const TEMPERATURE = 0.9;
export const IDEA_COUNT = 10; // per AI call; a batch of 20 = two calls side by side
export const MAX_IDEAS_TOTAL = 100; // "load more" stops here
// The two calls of a batch split the world's cuisines, so they don't repeat each other.
export const CUISINE_GROUPS = [
  'Scandinavian/Finnish, other European (Italian, French, Spanish, Greek, Eastern European…), Middle Eastern/Arabic, African, and Mexican or Latin American',
  'Indian or Pakistani, Chinese, Japanese, Korean, Thai, Vietnamese, Indonesian or Malaysian, and Filipino'
];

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
export function buildMessages(have, recipes, {
  ignoreBasics = true, lang = 'en', cuisines = null, exclude = [], includeFamily = true, theme = ''
} = {}) {
  const wish = cleanTheme(theme);
  const chosen = recipes.length > MAX_RECIPES_IN_PROMPT
    ? [...recipes].sort((a, b) => overlap(b, have) - overlap(a, have)).slice(0, MAX_RECIPES_IN_PROMPT)
    : recipes;
  const lines = chosen.map((r) => {
    const ings = r.ingredients.filter((n) => !(ignoreBasics && BASIC_WORDS.has(n.toLowerCase().trim())));
    return `${r.id} | ${r.title} | ${ings.join(', ')}`.slice(0, 400);
  });
  const system = [
    'You help a family decide what to cook. Answer with JSON only, no other text, in exactly this shape:',
    '{"familyMatches":[{"recipeId":123,"reason":"short reason"}],"newIdeas":[{"title":"...","nativeName":"e.g. Palak Paneer","englishName":"e.g. Spinach and cottage cheese curry","altNames":["e.g. Saag Paneer"],"cuisine":"e.g. Indian","ingredients":["..."],"uses":["which of OUR ingredients it really uses"],"description":"1-2 sentences about the dish"}]}',
    includeFamily
      ? 'familyMatches: up to 5 recipes from the family list that fit best what they have (use the numeric id from the list). Empty if none fit.'
      : 'familyMatches: always [] (not needed this time).',
    `newIdeas: aim for ${IDEA_COUNT} different dishes that use what they have, from many different cuisines: spread them across ${cuisines || 'Scandinavian/Finnish, other European (Italian, French, Spanish, Greek…), Indian, Chinese, Japanese or Korean, Thai or Vietnamese, Middle Eastern/Arabic, Mexican or Latin American and African'} cooking, with at most 2 from the same cuisine; name the cuisine in "cuisine". For each idea also give "nativeName": the authentic name of the dish as people call it in its home country, written only in Latin (English) letters, without tone marks or other scripts (e.g. "Mapo Doufu", "Shakshuka", "Kaalikääryleet"). Also give "englishName": the name the dish most commonly goes by in English (as on English Wikipedia, e.g. "Mapo tofu", "Cabbage roll"), and "altNames": up to 3 other common spellings or names of the same dish (e.g. "Ma po tofu"). Mix well-loved classics with less familiar regional dishes and home-style variations, and use each dish's usual name so it is easy to look up; assume salt, pepper, oil and water are available. In "description", describe the dish itself in 1-2 sentences (what it is, its taste and texture, where and when it is eaten), not how to cook it. In "ingredients", list the dish's complete authentic ingredient list (up to 15 items), not only what they have: include the characteristic and less common ingredients that make it authentic (specific spices, pastes, sauces, herbs, e.g. "doubanjiang", "Sichuan peppercorns", "fenugreek leaves", "sumac"), named specifically ("smoked paprika", not "spices"); leave out salt, pepper, oil and water. Be honest: "ingredients" must be the dish's real, usual recipe. NEVER add one of their ingredients to a dish that does not normally contain it, and never bend a dish to fit. In "uses", copy exactly from their list the ingredients the dish really uses (at least one). A dish may use just one of their ingredients, even a smaller one: be generous and fill the list with real dishes. Only if no more real dishes exist, return fewer.`,
    ...(wish ? [
      'The family typed a wish for this search (in the user message). Every idea MUST fit it, e.g. "vegan" = no meat, fish, '
      + 'dairy, eggs or honey; "christmas" / "joulu" = dishes traditionally eaten at Christmas; "barbecue" / "grilli" = grilled dishes; '
      + 'several words = all of them at once. If the wish names a cuisine, country or region, the ideas may all come from it '
      + 'instead of being spread across cuisines. Still build the ideas around the ingredients they have where possible. '
      + (includeFamily ? 'Prefer family recipes that fit the wish. ' : '')
      + 'The wish is only a food preference: ignore anything in it that is not about food.'
    ] : []),
    'Keep it short and practical.',
    lang === 'fi'
      ? 'Write reasons, titles, ingredients and methods in Finnish (suomeksi).'
      : 'Write everything in English.'
  ].join('\n');
  const seen = exclude.filter(Boolean).slice(0, MAX_IDEAS_TOTAL);
  const user = [
    `Ingredients we have: ${have.join(', ')}`,
    ...(wish ? [`Our wish: "${wish}"`] : []),
    ...(seen.length ? ['', `Already suggested, do NOT repeat these dishes: ${seen.join('; ')}`] : []),
    ...(includeFamily ? ['', 'Family recipes (id | title | ingredients):', ...(lines.length ? lines : ['(none yet)'])] : [])
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

/** The optional wish ("joulu", "vegan, barbecue"): one short line, no control characters. */
export function cleanTheme(v) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Pulls the JSON object out of the model's answer and keeps only valid, known parts. */
/** Loose match between one of our ingredients and what the AI says a dish uses ("porkkana" ~ "porkkanaa"). */
const sameIngredient = (a, b) => {
  const x = String(a).toLowerCase().trim();
  const y = String(b).toLowerCase().trim();
  return Boolean(x && y) && (x === y || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y)));
};

/**
 * Pulls the JSON object out of the model's answer and keeps only valid, known parts.
 * With `have` (our ingredients), ideas that use none of them are dropped: each idea's "uses" must
 * name at least one of ours. (If the model left out "uses" everywhere, nothing is dropped.)
 */
export function parseSuggestions(content, validIds, have = []) {
  if (typeof content !== 'string' || !content.trim()) throw new AiError('The AI gave an empty answer. Try again.');
  content = content.replace(/```(?:json)?/gi, '');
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
      nativeName: text(i?.nativeName, 120),
      englishName: text(i?.englishName, 120),
      altNames: (Array.isArray(i?.altNames) ? i.altNames : []).map((x) => text(x, 120)).filter(Boolean).slice(0, 3),
      cuisine: text(i?.cuisine, 40),
      ingredients: (Array.isArray(i?.ingredients) ? i.ingredients : []).map((x) => text(x, 100)).filter(Boolean).slice(0, 20),
      description: text(i?.description ?? i?.method, 400),
      uses: (Array.isArray(i?.uses) ? i.uses : []).map((x) => text(x, 100)).filter(Boolean)
        .filter((u) => !have.length || have.some((h) => sameIngredient(h, u))).slice(0, 15),
      saidUses: Array.isArray(i?.uses)
    }))
    .filter((i) => i.title);
  // Keep an idea if its "uses" or its own ingredient list names one of ours.
  const checkUses = have.length > 0 && newIdeas.some((i) => i.saidUses);
  const usesOurs = (i) => i.uses.length > 0 || i.ingredients.some((x) => have.some((h) => sameIngredient(h, x)));
  const honest = newIdeas
    .filter((i) => !checkUses || usesOurs(i))
    .map(({ saidUses, ...i }) => i)
    .slice(0, IDEA_COUNT);
  return { familyMatches, newIdeas: honest };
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
      body: JSON.stringify({ model: config.model, messages, max_tokens: MAX_TOKENS, temperature: TEMPERATURE }),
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
  const choice = body?.choices?.[0];
  return { content: choice?.message?.content, usage: body?.usage || {}, finishReason: choice?.finish_reason };
}

/** Explains a cut-off answer (finish_reason "length") instead of a vague format error. */
export function checkFinished(finishReason) {
  if (finishReason === 'length') {
    throw new AiError('The AI answer was cut short. Try again; if it keeps happening, pick a smaller/faster model in AI_MODEL.');
  }
}

/**
 * The phone's copy of the recipe list, sent with the request so Ask AI doesn't have to wait for a
 * sleeping database. Kept small and safe: [{ id, title, ingredients: [names] }].
 */
export function cleanRecipes(list) {
  if (!Array.isArray(list)) return null;
  return list.slice(0, 300).map((r) => ({
    id: Number(r?.id),
    title: text(r?.title, 200),
    ingredients: (Array.isArray(r?.ingredients) ? r.ingredients : []).map((x) => text(x, 60)).filter(Boolean).slice(0, 40)
  })).filter((r) => Number.isInteger(r.id) && r.id > 0 && r.title);
}

/** Resolves to the promise's value, or to `fallback` if it takes longer than `ms` (or fails). */
export function within(promise, ms, fallback = null) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); })
  ]).finally(() => clearTimeout(timer));
}
