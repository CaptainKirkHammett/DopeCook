// Dish photos. All require the family login.
//   PUT    /api/recipes/{id}/photo   body = image bytes (JPEG/WebP/PNG, ≤ 1 MB); replaces any existing photo
//   DELETE /api/recipes/{id}/photo
//   GET    /api/photos/{recipeId}    image bytes, cached on the phone for a week (ETag for revalidation)
import { app } from '@azure/functions';
import { requireAuth } from '../lib/auth.js';
import { query, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';
import { parseId } from '../lib/recipe.js';
import { validatePhoto, photoEtag, MAX_PHOTO_BYTES } from '../lib/photo.js';

const notFound = (what = 'Recipe') => ({ status: 404, jsonBody: { error: `${what} not found` } });

app.http('photoUpload', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'recipes/{id}/photo',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound();

    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_PHOTO_BYTES) return { status: 413, jsonBody: { error: 'Photo is too large (max 1 MB after resizing)' } };

    let bytes;
    try {
      bytes = Buffer.from(await request.arrayBuffer());
    } catch {
      return { status: 400, jsonBody: { error: 'Could not read the photo' } };
    }
    const check = validatePhoto(bytes);
    if (check.error) return { status: check.status, jsonBody: { error: check.error } };

    try {
      const result = await query(
        `IF NOT EXISTS (SELECT 1 FROM dbo.Recipes WHERE RecipeId = @id)
           SELECT CAST(NULL AS DATETIME2) AS UploadedAt;
         ELSE
         BEGIN
           MERGE dbo.RecipePhotos AS t
           USING (SELECT @id AS RecipeId) AS s ON t.RecipeId = s.RecipeId
           WHEN MATCHED THEN UPDATE SET ContentType = @type, ImageData = @data, UploadedAt = SYSUTCDATETIME()
           WHEN NOT MATCHED THEN INSERT (RecipeId, ContentType, ImageData) VALUES (@id, @type, @data);
           SELECT UploadedAt FROM dbo.RecipePhotos WHERE RecipeId = @id;
         END`,
        (r) => r.input('id', sql.Int, id)
          .input('type', sql.NVarChar(50), check.contentType)
          .input('data', sql.VarBinary(sql.MAX), bytes)
      );
      const uploadedAt = result.recordset[0]?.UploadedAt;
      if (!uploadedAt) return notFound();
      return { status: 200, jsonBody: { ok: true, photoUpdatedAt: uploadedAt } };
    } catch (err) {
      return serverError(context, err);
    }
  })
});

app.http('photoDelete', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'recipes/{id}/photo',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound();
    try {
      await query('DELETE FROM dbo.RecipePhotos WHERE RecipeId = @id', (r) => r.input('id', sql.Int, id));
      return { status: 200, jsonBody: { ok: true } };
    } catch (err) {
      return serverError(context, err);
    }
  })
});

app.http('photoGet', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'photos/{id}',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound('Photo');
    try {
      // Check the version first so a cached photo doesn't load the bytes at all.
      const meta = await query(
        'SELECT UploadedAt FROM dbo.RecipePhotos WHERE RecipeId = @id',
        (r) => r.input('id', sql.Int, id)
      );
      if (!meta.recordset.length) return notFound('Photo');
      const etag = photoEtag(meta.recordset[0].UploadedAt);
      const cacheHeaders = { ETag: etag, 'Cache-Control': 'private, max-age=604800' };
      if (request.headers.get('if-none-match') === etag) return { status: 304, headers: cacheHeaders };

      const result = await query(
        'SELECT ContentType, ImageData FROM dbo.RecipePhotos WHERE RecipeId = @id',
        (r) => r.input('id', sql.Int, id)
      );
      const row = result.recordset[0];
      if (!row) return notFound('Photo');
      return {
        status: 200,
        headers: { ...cacheHeaders, 'Content-Type': row.ContentType, 'X-Content-Type-Options': 'nosniff' },
        body: row.ImageData
      };
    } catch (err) {
      return serverError(context, err);
    }
  })
});
