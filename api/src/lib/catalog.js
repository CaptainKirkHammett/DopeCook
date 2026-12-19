// Shared bilingual ingredient catalog (dbo.Ingredients: NameFi, NameEn).
// Recipes keep the typed text and link it to a catalog row. Pure helpers are unit-tested;
// the DB helpers take a request factory so they work inside a transaction.
import { sql } from './db.js';

const clean = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');

/**
 * Base forms a typed ingredient may correspond to, most likely first.
 * Finnish: common partitive endings ("kermaa" → kerma, "voita" → voi, "kananmunia" → kananmuna,
 * "perunoita" → peruna, "tomaatteja" → tomaatti, "jauhoja" → jauho, "herneitä" → herne).
 * English: simple plurals ("eggs" → egg, "tomatoes" → tomato, "berries" → berry).
 */
export function baseForms(name) {
  const n = clean(name).toLowerCase();
  if (!n) return [];
  const out = [n];
  const add = (s) => { if (s && s.length >= 2 && !out.includes(s)) out.push(s); };
  const special = { vettä: 'vesi', vesi: 'vesi' };
  if (special[n]) add(special[n]);
  // Finnish (work on the last word, keep the rest: "punaista sipulia" → "punainen sipuli" isn't attempted)
  const swap = (suffix, repl) => { if (n.endsWith(suffix)) add(n.slice(0, -suffix.length) + repl); };
  swap('oita', 'a'); swap('öitä', 'ä');
  swap('eitä', 'e'); swap('eita', 'e');
  swap('teja', 'ti'); swap('tejä', 'ti');
  swap('ia', 'a'); swap('iä', 'ä');
  swap('ja', ''); swap('jä', '');
  swap('ta', ''); swap('tä', '');
  swap('a', ''); swap('ä', '');
  // i-stems: "lohta" → lohi, "merta" → meri
  if (/[hlmnrs]t[aä]$/.test(n)) add(`${n.slice(0, -2)}i`);
  // English
  swap('ies', 'y');
  swap('oes', 'o');
  if (!/ss$/.test(n)) swap('s', '');
  return out;
}

const EN_WORDS = new Set(['and', 'of', 'with', 'fresh', 'ground', 'chopped', 'dried', 'powder', 'sauce', 'cheese',
  'oil', 'juice', 'stock', 'flour', 'sugar', 'butter', 'milk', 'cream', 'salt', 'pepper', 'white', 'red', 'green',
  'black', 'brown', 'sweet', 'sour', 'baking', 'chicken', 'beef', 'pork', 'breast', 'minced', 'onion', 'onions',
  'garlic', 'clove', 'cloves', 'leaf', 'leaves', 'seed', 'seeds', 'paste', 'frozen', 'canned', 'whole', 'large',
  'small', 'water', 'egg', 'eggs', 'bread', 'rice', 'meat', 'fish', 'yolk', 'yolks', 'lemon', 'lime', 'beans',
  'potato', 'potatoes', 'tomato', 'tomatoes', 'carrot', 'carrots', 'mushroom', 'mushrooms', 'bacon', 'ham']);
// Finnish word stems that show up in compounds too ("vehnäjauho", "jauheliha", "ruokakerma").
const FI_STEMS = ['jauh', 'liha', 'kerm', 'juust', 'maito', 'öljy', 'suol', 'sokeri', 'perun', 'porkkan', 'sipul',
  'tomaat', 'kurk', 'kana', 'nauta', 'possu', 'sian', 'naudan', 'kerma', 'voi', 'pinaat', 'herne', 'papu', 'pavu', 'riisi', 'leipä', 'muna', 'kala', 'lohi', 'tilli',
  'persilja', 'mauste', 'kastike', 'liemi', 'lient', 'rasva', 'hiiva', 'kaneli', 'inkivää', 'sitruun', 'omena',
  'mansik', 'mustikk', 'puolukk', 'vadelm', 'ruoka', 'kerros', 'rahka', 'piimä', 'vesi', 'vettä'];

/** Positive = looks English, negative = looks Finnish, near 0 = can't tell. */
export function langScore(name) {
  const n = clean(name).toLowerCase();
  if (!n) return 0;
  let s = 0;
  if (/[äöå]/.test(n)) s -= 5;
  if (/[cqwxz]/.test(n)) s += 2;
  if (/(th|sh|ck|wh|ph|ea|oa)/.test(n)) s += 2;
  const words = n.split(/[^a-zäöå']+/).filter(Boolean);
  for (const w of words) {
    if (EN_WORDS.has(w)) s += 3;
    if (FI_STEMS.some((stem) => w.includes(stem))) s -= 3;
    if (/(ing|ed)$/.test(w) && w.length > 4) s += 2;
    else if (/[bdfgkmpwxyh]$/.test(w)) s += 1; // Finnish words end in a vowel or n/s/t/l/r
    if (/(nen|aa|ää|tä|jä|oita|eitä)$/.test(w)) s -= 2;
    if (/([kptslnmr])\1[aeiouyäö]$/.test(w)) s -= 1; // "porkkana", "kurkku", "maissi"
  }
  return s;
}

/** Best guess of a typed name's language when it isn't in the catalog yet. */
export function guessLang(name, fallback = 'fi') {
  const s = langScore(name);
  if (s >= 2) return 'en';
  if (s <= -2) return 'fi';
  return fallback === 'en' ? 'en' : 'fi';
}

/** Majority language of a set of votes ('fi'/'en'), or null on a tie. */
function majority(sides) {
  const fi = sides.filter((x) => x === 'fi').length;
  const en = sides.filter((x) => x === 'en').length;
  return fi > en ? 'fi' : en > fi ? 'en' : null;
}

/** Looks a typed name up in the catalog (either language, any base form). Returns { catalogId, nameLang } or null. */
export async function findIngredient(newRequest, name, lang) {
  const typed = clean(name).slice(0, 200);
  if (!typed) return null;
  const forms = baseForms(typed);
  const req = newRequest();
  forms.forEach((f, i) => req.input(`f${i}`, sql.NVarChar(200), f));
  const list = forms.map((_, i) => `@f${i}`).join(', ');
  // Exact typed form first, then base forms in order; Finnish column wins ties when lang is fi.
  const found = await req.input('lang', sql.Char(2), lang).query(
    `SELECT TOP 1 IngredientId,
            CASE WHEN NameFi IN (${list}) THEN 'fi' ELSE 'en' END AS Side
     FROM dbo.Ingredients
     WHERE NameFi IN (${list}) OR NameEn IN (${list})
     ORDER BY
       CASE WHEN NameFi = @f0 OR NameEn = @f0 THEN 0 ELSE 1 END,
       CASE WHEN (@lang = 'fi' AND NameFi IN (${list})) OR (@lang = 'en' AND NameEn IN (${list})) THEN 0 ELSE 1 END,
       IngredientId`
  );
  if (!found.recordset.length) return null;
  return { catalogId: found.recordset[0].IngredientId, nameLang: found.recordset[0].Side };
}

/** Adds a new catalog row with the name on the given side ('fi'/'en'). */
async function createIngredient(newRequest, typed, side) {
  try {
    const created = await newRequest()
      .input('name', sql.NVarChar(200), typed)
      .query(side === 'fi'
        ? 'INSERT INTO dbo.Ingredients (NameFi) OUTPUT INSERTED.IngredientId VALUES (@name)'
        : 'INSERT INTO dbo.Ingredients (NameEn) OUTPUT INSERTED.IngredientId VALUES (@name)');
    return { catalogId: created.recordset[0].IngredientId, nameLang: side };
  } catch (err) {
    // Someone else created the same name a moment ago (unique index): use theirs.
    if ([2601, 2627].includes(err.number ?? err.originalError?.info?.number)) {
      const again = await newRequest().input('name', sql.NVarChar(200), typed).query(
        `SELECT TOP 1 IngredientId, CASE WHEN NameFi = @name THEN 'fi' ELSE 'en' END AS Side
         FROM dbo.Ingredients WHERE NameFi = @name OR NameEn = @name`
      );
      if (again.recordset.length) return { catalogId: again.recordset[0].IngredientId, nameLang: again.recordset[0].Side };
    }
    throw err;
  }
}

/**
 * Finds or creates the catalog row for one typed name. `lang` is the fallback language
 * for names that don't look clearly Finnish or English.
 */
export async function resolveIngredient(newRequest, name, lang) {
  const typed = clean(name).slice(0, 200);
  if (!typed) return { catalogId: null, nameLang: null };
  return (await findIngredient(newRequest, typed, lang))
    ?? createIngredient(newRequest, typed, guessLang(typed, lang));
}

/**
 * Links all ingredient names of one recipe. Names that aren't in the catalog yet get the
 * language most of the recipe's other ingredients are in (a recipe is usually written in one
 * language), unless the name itself clearly looks Finnish or English.
 */
export async function linkNames(newRequest, names, lang) {
  const typedNames = names.map((n) => clean(n).slice(0, 200));
  const found = [];
  for (const typed of typedNames) found.push(typed ? await findIngredient(newRequest, typed, lang) : null);
  const votes = typedNames.map((typed, i) => found[i]?.nameLang
    ?? (typed && Math.abs(langScore(typed)) >= 2 ? guessLang(typed) : null));
  const recipeLang = majority(votes) ?? lang;
  const out = [];
  for (const [i, typed] of typedNames.entries()) {
    if (!typed) out.push({ catalogId: null, nameLang: null });
    else out.push(found[i] ?? await createIngredient(newRequest, typed, guessLang(typed, recipeLang)));
  }
  return out;
}

/**
 * Repair plan for catalog rows that have only one name and probably sit on the wrong side
 * (e.g. "chicken breast" saved as a Finnish name). `rows`: one per recipe ingredient,
 * { RecipeId, CatalogId, Name, NameFi, NameEn }. Returns [{ id, name, from, to }].
 */
export function planSideFixes(rows) {
  const lower = (s) => clean(s).toLowerCase();
  // 1. Each recipe's language, from ingredients we can be sure about.
  const recipeVotes = new Map();
  const vote = (recipeId, side) => {
    if (!side) return;
    const v = recipeVotes.get(recipeId) || [];
    v.push(side);
    recipeVotes.set(recipeId, v);
  };
  for (const r of rows) {
    if (r.NameFi && r.NameEn) {
      const forms = baseForms(r.Name);
      if (forms.includes(lower(r.NameFi)) && !forms.includes(lower(r.NameEn))) vote(r.RecipeId, 'fi');
      else if (forms.includes(lower(r.NameEn)) && !forms.includes(lower(r.NameFi))) vote(r.RecipeId, 'en');
    } else if (Math.abs(langScore(r.Name)) >= 2) {
      vote(r.RecipeId, guessLang(r.Name));
    }
  }
  // 2. One-sided rows: clear spelling wins, otherwise the language of the recipes using it.
  const byCatalog = new Map();
  for (const r of rows) {
    if (!r.CatalogId || (r.NameFi && r.NameEn) || (!r.NameFi && !r.NameEn)) continue;
    const entry = byCatalog.get(r.CatalogId) || { name: r.NameFi ?? r.NameEn, from: r.NameFi ? 'fi' : 'en', recipes: new Set() };
    entry.recipes.add(r.RecipeId);
    byCatalog.set(r.CatalogId, entry);
  }
  const fixes = [];
  for (const [id, e] of byCatalog) {
    const score = langScore(e.name);
    const to = Math.abs(score) >= 2 ? guessLang(e.name)
      : majority([...e.recipes].map((rid) => majority(recipeVotes.get(rid) || [])).filter(Boolean)) ?? e.from;
    if (to !== e.from) fixes.push({ id, name: e.name, from: e.from, to });
  }
  return fixes;
}

/** Validates an edit from the Ingredients page. Returns { value } or { error }. */
export function validateCatalogEdit(body) {
  const nameFi = clean(body?.nameFi).slice(0, 200) || null;
  const nameEn = clean(body?.nameEn).slice(0, 200) || null;
  if (!nameFi && !nameEn) return { error: 'Give at least one name' };
  return { value: { nameFi, nameEn } };
}

/** Parses the AI's translation answer: [{ id, fi, en }] → only rows we asked about, only filling blanks. */
export function parseTranslations(content, rows) {
  const start = String(content ?? '').indexOf('[');
  const end = String(content ?? '').lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let data;
  try { data = JSON.parse(content.slice(start, end + 1)); } catch { return []; }
  const byId = new Map(rows.map((r) => [r.IngredientId, r]));
  const out = [];
  for (const item of Array.isArray(data) ? data : []) {
    const row = byId.get(Number(item?.id));
    if (!row) continue;
    const fi = !row.NameFi ? clean(item.fi).slice(0, 200) : null;
    const en = !row.NameEn ? clean(item.en).slice(0, 200) : null;
    if (fi || en) out.push({ id: row.IngredientId, fi, en });
  }
  return out;
}
