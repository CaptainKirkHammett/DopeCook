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
  // English
  swap('ies', 'y');
  swap('oes', 'o');
  if (!/ss$/.test(n)) swap('s', '');
  return out;
}

/** Best guess of a typed name's language when it isn't in the catalog yet. */
export function guessLang(name, fallback = 'fi') {
  const n = clean(name).toLowerCase();
  if (/[äöå]/.test(n)) return 'fi';
  if (/(aa|ää|ta|tä|ja|jä|oita|eitä)$/.test(n) && !/\s/.test(n)) return 'fi';
  return fallback === 'en' ? 'en' : 'fi';
}

/**
 * Finds the catalog row for a typed name (either language, any base form) or creates one.
 * Returns { catalogId, nameLang }. `newRequest()` must return a request (pool or transaction).
 */
export async function resolveIngredient(newRequest, name, lang) {
  const typed = clean(name).slice(0, 200);
  if (!typed) return { catalogId: null, nameLang: null };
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
  if (found.recordset.length) {
    return { catalogId: found.recordset[0].IngredientId, nameLang: found.recordset[0].Side };
  }
  const side = guessLang(typed, lang);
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
