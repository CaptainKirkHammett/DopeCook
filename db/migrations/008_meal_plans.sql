-- 008: shared meal plans ("Ruokalista"): a set of N main dishes, visible to the whole family.
-- MealPlans: one row per accepted set (the newest is the current one).
-- MealPlanItems: the dishes. Own recipes point to dbo.Recipes; new AI dishes keep their details
-- as JSON (name, description, ingredients). Cooked = ticked off when eaten.
-- Safe to run more than once. Written without GO separators (Azure portal Query editor).
SET NOCOUNT ON;

IF OBJECT_ID('dbo.MealPlans', 'U') IS NULL
    CREATE TABLE dbo.MealPlans (
        PlanId     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_MealPlans PRIMARY KEY,
        Servings   DECIMAL(6,2) NOT NULL,
        Wish       NVARCHAR(200) NULL,
        AcceptedAt DATETIME2 NOT NULL CONSTRAINT DF_MealPlans_AcceptedAt DEFAULT SYSUTCDATETIME()
    );

IF OBJECT_ID('dbo.MealPlanItems', 'U') IS NULL
    CREATE TABLE dbo.MealPlanItems (
        ItemId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_MealPlanItems PRIMARY KEY,
        PlanId    INT NOT NULL CONSTRAINT FK_MealPlanItems_Plans REFERENCES dbo.MealPlans (PlanId) ON DELETE CASCADE,
        SortOrder INT NOT NULL,
        RecipeId  INT NULL CONSTRAINT FK_MealPlanItems_Recipes REFERENCES dbo.Recipes (RecipeId) ON DELETE SET NULL,
        Title     NVARCHAR(200) NOT NULL,
        IdeaJson  NVARCHAR(MAX) NULL,
        Shares    NVARCHAR(400) NULL,
        Cooked    BIT NOT NULL CONSTRAINT DF_MealPlanItems_Cooked DEFAULT 0
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MealPlanItems_PlanId' AND object_id = OBJECT_ID('dbo.MealPlanItems'))
    EXEC('CREATE INDEX IX_MealPlanItems_PlanId ON dbo.MealPlanItems (PlanId, SortOrder)');

EXEC('SELECT (SELECT COUNT(*) FROM dbo.MealPlans) AS MealPlans, (SELECT COUNT(*) FROM dbo.MealPlanItems) AS MealPlanItems');
