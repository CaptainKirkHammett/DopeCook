-- 002_multiple_photos.sql — allow up to 10 photos per recipe, one of them the cover.
-- Safe to re-run. The current site keeps working after this runs.
-- Statements that use the new columns run through EXEC so the whole script works in one go
-- in the Azure portal Query editor (no GO separators needed).

-- 1. New columns
IF COL_LENGTH('dbo.RecipePhotos', 'IsCover') IS NULL
    ALTER TABLE dbo.RecipePhotos ADD IsCover BIT NOT NULL CONSTRAINT DF_RecipePhotos_IsCover DEFAULT 0;
IF COL_LENGTH('dbo.RecipePhotos', 'SortOrder') IS NULL
    ALTER TABLE dbo.RecipePhotos ADD SortOrder INT NOT NULL CONSTRAINT DF_RecipePhotos_SortOrder DEFAULT 0;

-- 2. Existing photos (one per recipe so far) become their recipe's cover
EXEC('UPDATE p SET IsCover = 1
      FROM dbo.RecipePhotos p
      WHERE NOT EXISTS (SELECT 1 FROM dbo.RecipePhotos c WHERE c.RecipeId = p.RecipeId AND c.IsCover = 1)
        AND p.PhotoId = (SELECT MIN(x.PhotoId) FROM dbo.RecipePhotos x WHERE x.RecipeId = p.RecipeId)');

-- 3. Allow several photos per recipe
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_RecipePhotos_RecipeId')
    ALTER TABLE dbo.RecipePhotos DROP CONSTRAINT UQ_RecipePhotos_RecipeId;

-- 4. Fast lookup of a recipe's photos, and at most one cover per recipe
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_RecipePhotos_RecipeId')
    EXEC('CREATE INDEX IX_RecipePhotos_RecipeId ON dbo.RecipePhotos (RecipeId, SortOrder) INCLUDE (IsCover, UploadedAt)');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_RecipePhotos_OneCover')
    EXEC('CREATE UNIQUE INDEX UX_RecipePhotos_OneCover ON dbo.RecipePhotos (RecipeId) WHERE IsCover = 1');

-- Check: every recipe with photos should show exactly 1 cover
EXEC('SELECT RecipeId, COUNT(*) AS Photos, SUM(CAST(IsCover AS INT)) AS Covers
      FROM dbo.RecipePhotos GROUP BY RecipeId ORDER BY RecipeId');
