-- 007: links on recipes (e.g. the original recipe page or a video).
-- One row per link; deleted together with its recipe. Safe to run more than once.
-- Written without GO separators so it runs as-is in the Azure portal Query editor.
SET NOCOUNT ON;

IF OBJECT_ID('dbo.RecipeLinks', 'U') IS NULL
    CREATE TABLE dbo.RecipeLinks (
        LinkId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_RecipeLinks PRIMARY KEY,
        RecipeId  INT NOT NULL CONSTRAINT FK_RecipeLinks_Recipes REFERENCES dbo.Recipes (RecipeId) ON DELETE CASCADE,
        SortOrder INT NOT NULL,
        Url       NVARCHAR(2000) NOT NULL,
        Title     NVARCHAR(300) NULL
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_RecipeLinks_RecipeId' AND object_id = OBJECT_ID('dbo.RecipeLinks'))
    EXEC('CREATE INDEX IX_RecipeLinks_RecipeId ON dbo.RecipeLinks (RecipeId, SortOrder)');

EXEC('SELECT COUNT(*) AS RecipeLinks FROM dbo.RecipeLinks');
