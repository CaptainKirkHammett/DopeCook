// GET /api/ingredients — the ingredient catalog for autofill: Finnish + English names,
// most used first, each with its most common unit in recipes.
import { app } from '@azure/functions';
import { requireAuth } from '../lib/auth.js';
import { query } from '../lib/db.js';
import { serverError } from '../lib/respond.js';

app.http('ingredientsList', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'ingredients',
  handler: requireAuth(async (request, context) => {
    try {
      const result = await query(
        `WITH used AS (
           SELECT i.CatalogId, NULLIF(LTRIM(RTRIM(i.Unit)), N'') AS Unit, COUNT(*) AS N
           FROM dbo.RecipeIngredients i
           JOIN dbo.Recipes r ON r.RecipeId = i.RecipeId AND r.IsHidden = 0
           WHERE i.CatalogId IS NOT NULL
           GROUP BY i.CatalogId, NULLIF(LTRIM(RTRIM(i.Unit)), N'')
         ),
         units AS (
           SELECT CatalogId, Unit, SUM(N) OVER (PARTITION BY CatalogId) AS Uses,
                  ROW_NUMBER() OVER (PARTITION BY CatalogId ORDER BY CASE WHEN Unit IS NULL THEN 1 ELSE 0 END, N DESC) AS rn
           FROM used
         )
         SELECT TOP 1000 c.IngredientId, c.NameFi, c.NameEn, u.Unit, ISNULL(u.Uses, 0) AS Uses,
                COALESCE(c.NameFi, c.NameEn) AS Name
         FROM dbo.Ingredients c
         LEFT JOIN units u ON u.CatalogId = c.IngredientId AND u.rn = 1
         ORDER BY ISNULL(u.Uses, 0) DESC, COALESCE(c.NameFi, c.NameEn)`
      );
      return { status: 200, jsonBody: { ingredients: result.recordset } };
    } catch (err) {
      return serverError(context, err);
    }
  })
});
