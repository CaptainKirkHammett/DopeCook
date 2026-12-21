// The Ingredients page: manage the shared Finnish/English ingredient catalog. Editors only for changes.
//   GET  /api/catalog                     all entries with use counts + how many recipe ingredients aren't linked
//   PUT  /api/catalog/{id}                { nameFi, nameEn }  (409 with conflictId if a name belongs to another entry)
//   POST /api/catalog/{id}/merge          { intoId }  moves recipe links to intoId, fills its blanks, deletes this entry
//   POST /api/catalog/link-all            { lang }    links every not-yet-linked recipe ingredient (then fixes sides)
//   POST /api/catalog/fix-sides                       moves one-language names that sit on the wrong side (FI↔EN)
//   POST /api/catalog/translate           fills missing names with AI (up to 40 at a time)
import { app } from '@azure/functions';
import { requireAuth, deviceFor, authConfig } from '../lib/auth.js';
import { query, transaction, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';
import { parseId } from '../lib/recipe.js';
import { validateCatalogEdit, linkNames, parseTranslations, planSideFixes } from '../lib/catalog.js';
import { aiConfig, callChat, checkFinished, AiError } from '../lib/ai.js';

const notFound = () => ({ status: 404, jsonBody: { error: 'Ingredient not found' } });
async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

/** One row per recipe ingredient that is linked, for planSideFixes(). */
async function linkedRows() {
  const res = await query(
    `SELECT i.RecipeId, i.CatalogId, i.Name, c.NameFi, c.NameEn
     FROM dbo.RecipeIngredients i JOIN dbo.Ingredients c ON c.IngredientId = i.CatalogId`
  );
  return res.recordset;
}

/** Applies planSideFixes(): moves the name to the other column and updates the recipes' NameLang. */
async function applySideFixes() {
  let fixed = 0;
  for (const f of planSideFixes(await linkedRows())) {
    const moved = await transaction(async (newRequest) => {
      const res = await newRequest().input('id', sql.Int, f.id).input('name', sql.NVarChar(200), f.name).query(
        f.to === 'en'
          ? `UPDATE dbo.Ingredients SET NameEn = NameFi, NameFi = NULL
             WHERE IngredientId = @id AND NameEn IS NULL
               AND NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.NameEn = @name)`
          : `UPDATE dbo.Ingredients SET NameFi = NameEn, NameEn = NULL
             WHERE IngredientId = @id AND NameFi IS NULL
               AND NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.NameFi = @name)`
      );
      if (!res.rowsAffected[0]) return false;
      await newRequest().input('id', sql.Int, f.id).input('lang', sql.Char(2), f.to)
        .query('UPDATE dbo.RecipeIngredients SET NameLang = @lang WHERE CatalogId = @id');
      return true;
    });
    if (moved) fixed += 1;
  }
  return fixed;
}

app.http('catalogList', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'catalog',
  handler: requireAuth(async (request, context) => {
    try {
      const result = await query(
        `SELECT c.IngredientId, c.NameFi, c.NameEn,
                (SELECT COUNT(*) FROM dbo.RecipeIngredients i WHERE i.CatalogId = c.IngredientId) AS Uses
         FROM dbo.Ingredients c
         ORDER BY COALESCE(c.NameFi, c.NameEn);
         SELECT COUNT(*) AS NotLinked FROM dbo.RecipeIngredients WHERE CatalogId IS NULL;`
      );
      const fixable = planSideFixes(await linkedRows()).length;
      return {
        status: 200,
        jsonBody: { ingredients: result.recordsets[0], notLinked: result.recordsets[1][0].NotLinked, fixable }
      };
    } catch (err) {
      return serverError(context, err);
    }
  })
});

app.http('catalogUpdate', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'catalog/{id}',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound();
    const { value, error } = validateCatalogEdit(await readJson(request));
    if (error) return { status: 400, jsonBody: { error } };
    try {
      const clash = await query(
        `SELECT TOP 1 IngredientId, NameFi, NameEn FROM dbo.Ingredients
         WHERE IngredientId <> @id AND ((@fi IS NOT NULL AND NameFi = @fi) OR (@en IS NOT NULL AND NameEn = @en))`,
        (r) => r.input('id', sql.Int, id).input('fi', sql.NVarChar(200), value.nameFi).input('en', sql.NVarChar(200), value.nameEn)
      );
      if (clash.recordset.length) {
        const other = clash.recordset[0];
        return {
          status: 409,
          jsonBody: { error: 'That name is already in the catalog', conflictId: other.IngredientId, conflict: other }
        };
      }
      const updated = await query(
        'UPDATE dbo.Ingredients SET NameFi = @fi, NameEn = @en WHERE IngredientId = @id',
        (r) => r.input('id', sql.Int, id).input('fi', sql.NVarChar(200), value.nameFi).input('en', sql.NVarChar(200), value.nameEn)
      );
      return updated.rowsAffected[0] ? { status: 200, jsonBody: { ok: true } } : notFound();
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('catalogMerge', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'catalog/{id}/merge',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    const intoId = parseId((await readJson(request))?.intoId);
    if (!id || !intoId || id === intoId) return { status: 400, jsonBody: { error: 'Choose another ingredient to merge into' } };
    try {
      const ok = await transaction(async (newRequest) => {
        const rows = await newRequest().input('a', sql.Int, id).input('b', sql.Int, intoId).query(
          'SELECT IngredientId, NameFi, NameEn FROM dbo.Ingredients WHERE IngredientId IN (@a, @b)'
        );
        if (rows.recordset.length !== 2) return false;
        const from = rows.recordset.find((r) => r.IngredientId === id);
        const into = rows.recordset.find((r) => r.IngredientId === intoId);
        await newRequest().input('a', sql.Int, id).input('b', sql.Int, intoId).query(
          `UPDATE dbo.RecipeIngredients SET CatalogId = @b WHERE CatalogId = @a;
           DELETE FROM dbo.Ingredients WHERE IngredientId = @a;`
        );
        // Keep names the target was missing (after the old row is gone, so the unique indexes allow it).
        await newRequest().input('b', sql.Int, intoId)
          .input('fi', sql.NVarChar(200), into.NameFi ?? from.NameFi)
          .input('en', sql.NVarChar(200), into.NameEn ?? from.NameEn)
          .query('UPDATE dbo.Ingredients SET NameFi = @fi, NameEn = @en WHERE IngredientId = @b');
        return true;
      });
      return ok ? { status: 200, jsonBody: { ok: true } } : notFound();
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('catalogLinkAll', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'catalog/link-all',
  handler: requireAuth(async (request, context) => {
    const lang = (await readJson(request))?.lang === 'en' ? 'en' : 'fi';
    try {
      // Recipe by recipe, so names can take the language of the rest of their recipe.
      const rows = await query(
        `SELECT TOP 2000 IngredientId AS RowId, RecipeId, Name FROM dbo.RecipeIngredients
         WHERE CatalogId IS NULL ORDER BY RecipeId, SortOrder`
      );
      const byRecipe = new Map();
      for (const r of rows.recordset) byRecipe.set(r.RecipeId, [...(byRecipe.get(r.RecipeId) || []), r]);
      let linked = 0;
      for (const recipeRows of byRecipe.values()) {
        await transaction(async (newRequest) => {
          const links = await linkNames(newRequest, recipeRows.map((r) => r.Name), lang);
          for (const [i, row] of recipeRows.entries()) {
            if (!links[i].catalogId) continue;
            await newRequest().input('row', sql.Int, row.RowId).input('c', sql.Int, links[i].catalogId)
              .input('l', sql.Char(2), links[i].nameLang)
              .query('UPDATE dbo.RecipeIngredients SET CatalogId = @c, NameLang = @l WHERE IngredientId = @row');
            linked += 1;
          }
        });
      }
      const fixed = await applySideFixes();
      return { status: 200, jsonBody: { linked, fixed } };
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('catalogFixSides', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'catalog/fix-sides',
  handler: requireAuth(async (request, context) => {
    try {
      return { status: 200, jsonBody: { fixed: await applySideFixes() } };
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('catalogTranslate', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'catalog/translate',
  handler: requireAuth(async (request, context) => {
    const config = aiConfig();
    if (!config) return { status: 503, jsonBody: { error: 'AI is not set up' } };
    try {
      const missing = await query(
        `SELECT TOP 40 IngredientId, NameFi, NameEn FROM dbo.Ingredients
         WHERE NameFi IS NULL OR NameEn IS NULL ORDER BY IngredientId`
      );
      const rows = missing.recordset;
      if (!rows.length) return { status: 200, jsonBody: { translated: 0 } };
      const messages = [
        {
          role: 'system',
          content: 'Translate cooking ingredient names between Finnish and English. Use the basic dictionary form '
            + '(Finnish nominative singular, e.g. "kerma", "kananmuna"; English singular, e.g. "egg"). '
            + 'Answer with JSON only: [{"id":1,"fi":"...","en":"..."}] — one item per input row.'
        },
        { role: 'user', content: JSON.stringify(rows.map((r) => ({ id: r.IngredientId, fi: r.NameFi, en: r.NameEn }))) }
      ];
      // Counts as one AI use for this device (and one call toward the family total).
      const device = deviceFor(request, authConfig().secret);
      await query(
        "INSERT INTO dbo.AiUsage (DeviceId, Role, Calls) VALUES (@device, 'e', 1);",
        (r) => r.input('device', sql.VarChar(32), device.id)
      );
      const { content, finishReason } = await callChat(messages, config);
      if (!String(content ?? '').includes(']')) checkFinished(finishReason);
      let translated = 0;
      for (const t of parseTranslations(content, rows)) {
        try {
          // Only fill blanks, and never take a name another entry already uses.
          const res = await query(
            `UPDATE dbo.Ingredients
             SET NameFi = COALESCE(NameFi, CASE WHEN NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.NameFi = @fi) THEN @fi END),
                 NameEn = COALESCE(NameEn, CASE WHEN NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.NameEn = @en) THEN @en END)
             WHERE IngredientId = @id`,
            (r) => r.input('id', sql.Int, t.id).input('fi', sql.NVarChar(200), t.fi).input('en', sql.NVarChar(200), t.en)
          );
          translated += res.rowsAffected[0];
        } catch { /* skip this one */ }
      }
      return { status: 200, jsonBody: { translated, asked: rows.length } };
    } catch (err) {
      if (err instanceof AiError) return { status: err.status, jsonBody: { error: err.message } };
      return serverError(context, err);
    }
  }, { write: true })
});
