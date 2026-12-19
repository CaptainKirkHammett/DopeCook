// Dish photos: up to MAX_PHOTOS per recipe, exactly one of them the cover.
// All require the family login.
//   POST   /api/recipes/{id}/photos           body = image bytes; adds a photo (first one becomes the cover)
//   GET    /api/recipe-photos/{photoId}       image bytes (immutable per id, cached for a week)
//   DELETE /api/recipe-photos/{photoId}       removes a photo; if it was the cover, the next one takes over
//   POST   /api/recipe-photos/{photoId}/cover makes this photo the cover
//   GET    /api/photos/{recipeId}             the recipe's cover photo (used by list cards)
import { app } from '@azure/functions';
import { requireAuth } from '../lib/auth.js';
import { query, transaction, sql } from '../lib/db.js';
import { serverError } from '../lib/respond.js';
import { parseId } from '../lib/recipe.js';
import { validatePhoto, photoEtag, MAX_PHOTO_BYTES, MAX_PHOTOS } from '../lib/photo.js';

const notFound = (what = 'Recipe') => ({ status: 404, jsonBody: { error: `${what} not found` } });

/**
 * Serves one photo. `metaSql` must return PhotoId + UploadedAt (no bytes), so a phone
 * that already has this version gets a 304 without the image being read from the database.
 */
async function servePhoto(request, metaSql, bind) {
  const meta = await query(metaSql, bind);
  const m = meta.recordset[0];
  if (!m) return notFound('Photo');
  const etag = photoEtag(m.UploadedAt, m.PhotoId);
  const headers = { ETag: etag, 'Cache-Control': 'private, max-age=604800' };
  if (request.headers.get('if-none-match') === etag) return { status: 304, headers };

  const result = await query(
    'SELECT ContentType, ImageData FROM dbo.RecipePhotos WHERE PhotoId = @pid',
    (r) => r.input('pid', sql.Int, m.PhotoId)
  );
  const row = result.recordset[0];
  if (!row) return notFound('Photo');
  return {
    status: 200,
    headers: { ...headers, 'Content-Type': row.ContentType, 'X-Content-Type-Options': 'nosniff' },
    body: row.ImageData
  };
}

app.http('photoAdd', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'recipes/{id}/photos',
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
      const outcome = await transaction(async (newRequest) => {
        // Lock this recipe's photo rows so two uploads can't both pass the limit or both become cover.
        const state = await newRequest().input('id', sql.Int, id).query(
          `SELECT
             (SELECT COUNT(*) FROM dbo.Recipes WHERE RecipeId = @id) AS RecipeExists,
             (SELECT COUNT(*) FROM dbo.RecipePhotos WITH (UPDLOCK, HOLDLOCK) WHERE RecipeId = @id) AS PhotoCount,
             (SELECT COUNT(*) FROM dbo.RecipePhotos WITH (UPDLOCK, HOLDLOCK) WHERE RecipeId = @id AND IsCover = 1) AS CoverCount,
             (SELECT ISNULL(MAX(SortOrder), 0) FROM dbo.RecipePhotos WHERE RecipeId = @id) AS MaxSort`
        );
        const s = state.recordset[0];
        if (!s.RecipeExists) return { status: 404 };
        if (s.PhotoCount >= MAX_PHOTOS) return { status: 409 };

        const inserted = await newRequest()
          .input('id', sql.Int, id)
          .input('type', sql.NVarChar(50), check.contentType)
          .input('data', sql.VarBinary(sql.MAX), bytes)
          .input('cover', sql.Bit, s.CoverCount === 0)
          .input('sort', sql.Int, s.MaxSort + 1)
          .query(
            `INSERT INTO dbo.RecipePhotos (RecipeId, ContentType, ImageData, IsCover, SortOrder)
             OUTPUT INSERTED.PhotoId, INSERTED.IsCover, INSERTED.UploadedAt
             VALUES (@id, @type, @data, @cover, @sort)`
          );
        return { status: 201, photo: inserted.recordset[0] };
      });

      if (outcome.status === 404) return notFound();
      if (outcome.status === 409) return { status: 409, jsonBody: { error: `A recipe can have up to ${MAX_PHOTOS} photos` } };
      return { status: 201, jsonBody: { photo: outcome.photo } };
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('photoItemGet', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'recipe-photos/{photoId}',
  handler: requireAuth(async (request, context) => {
    const photoId = parseId(request.params.photoId);
    if (!photoId) return notFound('Photo');
    try {
      return await servePhoto(request,
        'SELECT PhotoId, UploadedAt FROM dbo.RecipePhotos WHERE PhotoId = @pid',
        (r) => r.input('pid', sql.Int, photoId));
    } catch (err) {
      return serverError(context, err);
    }
  })
});

app.http('photoItemDelete', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'recipe-photos/{photoId}',
  handler: requireAuth(async (request, context) => {
    const photoId = parseId(request.params.photoId);
    if (!photoId) return notFound('Photo');
    try {
      const found = await transaction(async (newRequest) => {
        const deleted = await newRequest().input('pid', sql.Int, photoId).query(
          `DELETE FROM dbo.RecipePhotos OUTPUT DELETED.RecipeId, DELETED.IsCover WHERE PhotoId = @pid`
        );
        const row = deleted.recordset[0];
        if (!row) return false;
        if (row.IsCover) {
          // Promote the next photo (by order) to cover, if any are left.
          await newRequest().input('rid', sql.Int, row.RecipeId).query(
            `UPDATE dbo.RecipePhotos SET IsCover = 1
             WHERE PhotoId = (SELECT TOP 1 PhotoId FROM dbo.RecipePhotos
                              WHERE RecipeId = @rid ORDER BY SortOrder, PhotoId)`
          );
        }
        return true;
      });
      return found ? { status: 200, jsonBody: { ok: true } } : notFound('Photo');
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('photoItemCover', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'recipe-photos/{photoId}/cover',
  handler: requireAuth(async (request, context) => {
    const photoId = parseId(request.params.photoId);
    if (!photoId) return notFound('Photo');
    try {
      const found = await transaction(async (newRequest) => {
        const updated = await newRequest().input('pid', sql.Int, photoId).query(
          `DECLARE @rid INT = (SELECT RecipeId FROM dbo.RecipePhotos WHERE PhotoId = @pid);
           IF @rid IS NOT NULL
           BEGIN
             -- Clear first, then set: the one-cover-per-recipe index never sees two covers.
             UPDATE dbo.RecipePhotos SET IsCover = 0 WHERE RecipeId = @rid AND IsCover = 1 AND PhotoId <> @pid;
             UPDATE dbo.RecipePhotos SET IsCover = 1 WHERE PhotoId = @pid;
           END
           SELECT @rid AS RecipeId;`
        );
        return updated.recordset[0]?.RecipeId != null;
      });
      return found ? { status: 200, jsonBody: { ok: true } } : notFound('Photo');
    } catch (err) {
      return serverError(context, err);
    }
  }, { write: true })
});

app.http('photoCoverGet', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'photos/{id}',
  handler: requireAuth(async (request, context) => {
    const id = parseId(request.params.id);
    if (!id) return notFound('Photo');
    try {
      return await servePhoto(request,
        `SELECT TOP 1 PhotoId, UploadedAt FROM dbo.RecipePhotos
         WHERE RecipeId = @id ORDER BY IsCover DESC, SortOrder, PhotoId`,
        (r) => r.input('id', sql.Int, id));
    } catch (err) {
      return serverError(context, err);
    }
  })
});
