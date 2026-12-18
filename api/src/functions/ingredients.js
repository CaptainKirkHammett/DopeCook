// GET /api/ingredients — ingredient names already used in (non-deleted) recipes, most used first,
// each with its most common unit. Feeds the autofill in the recipe form.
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
      // The database's default collation is case-insensitive, so "Salmon" and "salmon" group together.
      const result = await query(
        `WITH used AS (
           SELECT LTRIM(RTRIM(i.Name)) AS Name, NULLIF(LTRIM(RTRIM(i.Unit)), N'') AS Unit, COUNT(*) AS N
           FROM dbo.RecipeIngredients i
           JOIN dbo.Recipes r ON r.RecipeId = i.RecipeId AND r.IsHidden = 0
           GROUP BY LTRIM(RTRIM(i.Name)), NULLIF(LTRIM(RTRIM(i.Unit)), N'')
         ),
         ranked AS (
           SELECT Name, Unit, SUM(N) OVER (PARTITION BY Name) AS Uses,
                  ROW_NUMBER() OVER (PARTITION BY Name ORDER BY CASE WHEN Unit IS NULL THEN 1 ELSE 0 END, N DESC) AS rn
           FROM used
         )
         SELECT TOP 500 Name, Unit, Uses FROM ranked WHERE rn = 1 ORDER BY Uses DESC, Name`
      );
      return { status: 200, jsonBody: { ingredients: result.recordset } };
    } catch (err) {
      return serverError(context, err);
    }
  })
});
