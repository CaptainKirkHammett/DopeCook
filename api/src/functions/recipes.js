// Recipe endpoints. All require the family login.
//   GET  /api/recipes?q=&category=   list (never includes image bytes)
//   GET  /api/recipes/{id}           one recipe with ingredients and steps
//   POST /api/recipes                create
//   PUT  /api/recipes/{id}           update (replaces ingredients and steps)
//   POST /api/recipes/{id}/hide      soft delete ("Delete" in the UI)
//   POST /api/recipes/{id}/unhide    restore
//   GET  /api/deleted-recipes        recently deleted (hidden) recipes, newest first
//   POST /api/recipes/{id}/tried     { tried: true|false } — mark as cooked / to try
import { app } from '@azure/functions';
import { requireAuth } from '../lib/auth.js';
import { query, transaction, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';
import { validateRecipe, parseId } from '../lib/recipe.js';
import { linkNames } from '../lib/catalog.js';

const notFound = () => ({ status: 404, jsonBody: { error: 'Recipe not found' } });
const badRequest = (errors) => ({ status: 400, jsonBody: { error: errors.join('. '), errors } });

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

app.http('recipesList', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'recipes',
  handler: requireAuth(async (request, context) => {
    try {
      const q = (request.query.get('q') || '').trim().slice(0, 100);
      const category = (request.query.get('category') || '').trim().slice(0, 50);

      const result = await query(
        `SELECT r.RecipeId, r.Title, r.Category, r.Tags, r.PrepMinutes, r.CookMinutes, r.BaseServings, r.Tried,
                -- ingredient names in every language, so the phone can search and match without another request
                (SELECT STRING_AGG(CAST(CONCAT_WS(N' | ', i.Name, c.NameFi, c.NameEn) AS NVARCHAR(MAX)), N' | ')
                 FROM dbo.RecipeIngredients i LEFT JOIN dbo.Ingredients c ON c.IngredientId = i.CatalogId
                 WHERE i.RecipeId = r.RecipeId) AS IngredientNames,
                (SELECT i.Name AS n, c.NameFi AS fi, c.NameEn AS en, i.NameLang AS l
                 FROM dbo.RecipeIngredients i LEFT JOIN dbo.Ingredients c ON c.IngredientId = i.CatalogId
                 WHERE i.RecipeId = r.RecipeId ORDER BY i.SortOrder
                 FOR JSON PATH) AS IngredientsJson,
                CAST(CASE WHEN p.RecipeId IS NULL THEN 0 ELSE 1 END AS BIT) AS HasPhoto,
                p.UploadedAt AS PhotoUpdatedAt, r.UpdatedAt
         FROM dbo.Recipes r
         LEFT JOIN dbo.RecipePhotos p ON p.RecipeId = r.RecipeId AND p.IsCover = 1
         WHERE r.IsHidden = 0
           AND (@category = N'' OR r.Category = @category)
           AND (@q = N''
                OR r.Title LIKE N'%' + @q + N'%'
                OR r.Tags  LIKE N'%' + @q + N'%'
                OR EXISTS (SELECT 1 FROM dbo.RecipeIngredients i
                           WHERE i.RecipeId = r.RecipeId AND i.Name LIKE N'%' + @q + N'%'))
         ORDER BY r.Title`,
        (r) => r.input('q', sql.NVarChar(100), q).input('category', sql.NVarChar(50), category)
      );
      // The ingredient list comes back as JSON text from SQL; turn it into an array.
      const recipes = result.recordset.map(({ IngredientsJson, ...r }) => {
        let ingredients = [];
        try { ingredients = JSON.parse(IngredientsJson || '[]'); } catch { /* keep empty */ }
        return { ...r, Ingredients: ingredients };
      });
      return { status: 200, jsonBody: { recipes } };
    } catch (err) {
      return serverError(context, err);
    }
  })
});

app.http('recipesGet', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'recipes/{id}',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound();
    try {
      // One round trip, five result sets.
      const result = await query(
        `SELECT r.RecipeId, r.Title, r.Description, r.BaseServings, r.PrepMinutes, r.CookMinutes,
                r.Category, r.Tags, r.AddedBy, r.IsHidden, r.Tried, r.CreatedAt, r.UpdatedAt,
                CAST(CASE WHEN p.RecipeId IS NULL THEN 0 ELSE 1 END AS BIT) AS HasPhoto,
                p.UploadedAt AS PhotoUpdatedAt
         FROM dbo.Recipes r
         LEFT JOIN dbo.RecipePhotos p ON p.RecipeId = r.RecipeId AND p.IsCover = 1
         WHERE r.RecipeId = @id;

         SELECT i.Quantity, i.Unit, i.Name, i.Note, i.Scales, i.CatalogId, i.NameLang,
                c.NameFi AS CatalogFi, c.NameEn AS CatalogEn
         FROM dbo.RecipeIngredients i LEFT JOIN dbo.Ingredients c ON c.IngredientId = i.CatalogId
         WHERE i.RecipeId = @id ORDER BY i.SortOrder;

         SELECT Instruction
         FROM dbo.RecipeSteps WHERE RecipeId = @id ORDER BY StepNumber;

         SELECT PhotoId, IsCover, UploadedAt
         FROM dbo.RecipePhotos WHERE RecipeId = @id ORDER BY IsCover DESC, SortOrder, PhotoId;

         SELECT Url, Title
         FROM dbo.RecipeLinks WHERE RecipeId = @id ORDER BY SortOrder;`,
        (r) => r.input('id', sql.Int, id)
      );
      const [recipes, ingredients, steps, photos, links = []] = result.recordsets;
      if (!recipes.length) return notFound();
      return {
        status: 200,
        jsonBody: {
          recipe: {
            ...recipes[0],
            ingredients: ingredients.map((i) => ({ ...i, Quantity: i.Quantity === null ? null : Number(i.Quantity) })),
            steps: steps.map((s) => s.Instruction),
            photos, // cover first; image bytes are fetched separately per PhotoId
            links: links.map((l) => ({ url: l.Url, title: l.Title }))
          }
        }
      };
    } catch (err) {
      return serverError(context, err);
    }
  })
});

// Writes ingredients, steps and links for a recipe inside an open transaction,
// linking every ingredient to the shared catalog (created there if new).
async function writeChildren(newRequest, id, recipe, lang) {
  await newRequest().input('id', sql.Int, id).query(
    `DELETE FROM dbo.RecipeIngredients WHERE RecipeId = @id;
     DELETE FROM dbo.RecipeSteps WHERE RecipeId = @id;`
  );
  const links = await linkNames(newRequest, recipe.ingredients.map((i) => i.name), lang);
  for (const [index, ing] of recipe.ingredients.entries()) {
    const { catalogId, nameLang } = links[index];
    await newRequest()
      .input('catalogId', sql.Int, catalogId)
      .input('nameLang', sql.Char(2), nameLang)
      .input('id', sql.Int, id)
      .input('sort', sql.Int, index + 1)
      .input('quantity', sql.Decimal(10, 3), ing.quantity)
      .input('unit', sql.NVarChar(20), ing.unit)
      .input('name', sql.NVarChar(200), ing.name)
      .input('note', sql.NVarChar(200), ing.note)
      .input('scales', sql.Bit, ing.scales)
      .query(`INSERT INTO dbo.RecipeIngredients (RecipeId, SortOrder, Quantity, Unit, Name, Note, Scales, CatalogId, NameLang)
              VALUES (@id, @sort, @quantity, @unit, @name, @note, @scales, @catalogId, @nameLang)`);
  }
  for (const [index, instruction] of recipe.steps.entries()) {
    await newRequest()
      .input('id', sql.Int, id)
      .input('num', sql.Int, index + 1)
      .input('text', sql.NVarChar(2000), instruction)
      .query('INSERT INTO dbo.RecipeSteps (RecipeId, StepNumber, Instruction) VALUES (@id, @num, @text)');
  }
  // Links (null = not sent: keep what's saved)
  if (recipe.links) {
    await newRequest().input('id', sql.Int, id).query('DELETE FROM dbo.RecipeLinks WHERE RecipeId = @id;');
    for (const [index, link] of recipe.links.entries()) {
      await newRequest()
        .input('id', sql.Int, id)
        .input('sort', sql.Int, index + 1)
        .input('url', sql.NVarChar(2000), link.url)
        .input('title', sql.NVarChar(300), link.title)
        .query('INSERT INTO dbo.RecipeLinks (RecipeId, SortOrder, Url, Title) VALUES (@id, @sort, @url, @title)');
    }
  }
}

function bindRecipe(request, r) {
  return request
    .input('title', sql.NVarChar(200), r.title)
    .input('description', sql.NVarChar(1000), r.description)
    .input('baseServings', sql.Decimal(6, 2), r.baseServings)
    .input('prep', sql.Int, r.prepMinutes)
    .input('cook', sql.Int, r.cookMinutes)
    .input('category', sql.NVarChar(50), r.category)
    .input('tags', sql.NVarChar(400), r.tags)
    .input('addedBy', sql.NVarChar(100), r.addedBy)
    .input('tried', sql.Bit, r.tried);
}

app.http('recipesCreate', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'recipes',
  handler: requireAuth(async (request, context) => {
    const body = await readJson(request);
    const { value, errors } = validateRecipe(body);
    if (errors) return badRequest(errors);
    const lang = body?.lang === 'en' ? 'en' : 'fi';
    try {
      const id = await transaction(async (newRequest) => {
        const inserted = await bindRecipe(newRequest(), value).query(
          `INSERT INTO dbo.Recipes (Title, Description, BaseServings, PrepMinutes, CookMinutes, Category, Tags, AddedBy, Tried)
           OUTPUT INSERTED.RecipeId
           VALUES (@title, @description, @baseServings, @prep, @cook, @category, @tags, @addedBy, @tried)`
        );
        const newId = inserted.recordset[0].RecipeId;
        await writeChildren(newRequest, newId, value, lang);
        return newId;
      });
      return { status: 201, jsonBody: { recipeId: id } };
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('recipesUpdate', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'recipes/{id}',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound();
    const body = await readJson(request);
    const { value, errors } = validateRecipe(body);
    if (errors) return badRequest(errors);
    const lang = body?.lang === 'en' ? 'en' : 'fi';
    try {
      const found = await transaction(async (newRequest) => {
        const updated = await bindRecipe(newRequest(), value).input('id', sql.Int, id).query(
          `UPDATE dbo.Recipes
           SET Title = @title, Description = @description, BaseServings = @baseServings,
               PrepMinutes = @prep, CookMinutes = @cook, Category = @category, Tags = COALESCE(@tags, Tags), -- tags are no longer edited; keep old ones
               AddedBy = @addedBy, Tried = @tried, UpdatedAt = SYSUTCDATETIME()
           WHERE RecipeId = @id`
        );
        if (updated.rowsAffected[0] === 0) return false;
        await writeChildren(newRequest, id, value, lang);
        return true;
      });
      return found ? { status: 200, jsonBody: { recipeId: id } } : notFound();
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

for (const [name, hidden] of [['hide', true], ['unhide', false]]) {
  app.http(`recipes_${name}`, {
    methods: ['POST'],
    authLevel: 'anonymous',
    route: `recipes/{id}/${name}`,
    handler: requireAuth(async (request, context) => {
      const id = parseId(request.params.id);
      if (!id) return notFound();
      try {
        const result = await query(
          'UPDATE dbo.Recipes SET IsHidden = @hidden, UpdatedAt = SYSUTCDATETIME() WHERE RecipeId = @id',
          (r) => r.input('id', sql.Int, id).input('hidden', sql.Bit, hidden)
        );
        return result.rowsAffected[0] ? { status: 200, jsonBody: { ok: true } } : notFound();
      } catch (err) {
        return serverError(context, err);
      }
    }, { write: true })
  });
}

app.http('recipesDeleted', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'deleted-recipes',
  handler: requireAuth(async (request, context) => {
    try {
      const result = await query(
        `SELECT r.RecipeId, r.Title, r.Category, r.AddedBy, r.UpdatedAt AS DeletedAt
         FROM dbo.Recipes r
         WHERE r.IsHidden = 1
         ORDER BY r.UpdatedAt DESC`
      );
      return { status: 200, jsonBody: { recipes: result.recordset } };
    } catch (err) {
      return serverError(context, err);
    }
  })
});

app.http('recipesTried', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'recipes/{id}/tried',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound();
    const body = await readJson(request);
    const tried = body?.tried !== false;
    try {
      const result = await query(
        'UPDATE dbo.Recipes SET Tried = @tried, UpdatedAt = SYSUTCDATETIME() WHERE RecipeId = @id',
        (r) => r.input('id', sql.Int, id).input('tried', sql.Bit, tried)
      );
      return result.rowsAffected[0] ? { status: 200, jsonBody: { ok: true, tried } } : notFound();
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});
