// GET /api/recipes?q=&category=  — list of visible recipes (never includes image bytes)
import { app } from '@azure/functions';
import { requireAuth } from '../lib/auth.js';
import { query, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';

app.http('recipesList', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'recipes',
  handler: requireAuth(async (request, context) => {
    try {
      const q = (request.query.get('q') || '').trim().slice(0, 100);
      const category = (request.query.get('category') || '').trim().slice(0, 50);

      const result = await query(
        `SELECT r.RecipeId, r.Title, r.Category, r.PrepMinutes, r.CookMinutes, r.BaseServings,
                CAST(CASE WHEN p.RecipeId IS NULL THEN 0 ELSE 1 END AS BIT) AS HasPhoto,
                p.UploadedAt AS PhotoUpdatedAt
         FROM dbo.Recipes r
         LEFT JOIN dbo.RecipePhotos p ON p.RecipeId = r.RecipeId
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
      return { status: 200, jsonBody: { recipes: result.recordset } };
    } catch (err) {
      return serverError(context, err);
    }
  })
});
