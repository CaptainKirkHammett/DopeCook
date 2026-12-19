-- 003_tried_status.sql — mark recipes as "cooked" (tried) or "new, to try".
-- Safe to re-run. Existing recipes count as already cooked. The current site keeps working after this.
IF COL_LENGTH('dbo.Recipes', 'Tried') IS NULL
    ALTER TABLE dbo.Recipes ADD Tried BIT NOT NULL CONSTRAINT DF_Recipes_Tried DEFAULT 1;

-- Check: how many recipes are cooked (1) vs. to try (0)
EXEC('SELECT Tried, COUNT(*) AS Recipes FROM dbo.Recipes GROUP BY Tried');
