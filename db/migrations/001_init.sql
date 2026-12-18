-- 001_init.sql — Family Recipe Book: initial schema
-- Safe to re-run: every object is created only if it does not exist.
-- Written without GO separators so it runs as-is in the Azure portal Query editor.

IF OBJECT_ID('dbo.Recipes', 'U') IS NULL
CREATE TABLE dbo.Recipes (
    RecipeId      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Recipes PRIMARY KEY,
    Title         NVARCHAR(200)  NOT NULL,
    Description   NVARCHAR(1000) NULL,
    BaseServings  DECIMAL(6,2)   NOT NULL CONSTRAINT CK_Recipes_BaseServings CHECK (BaseServings > 0),
    PrepMinutes   INT            NULL,
    CookMinutes   INT            NULL,
    Category      NVARCHAR(50)   NULL,
    Tags          NVARCHAR(400)  NULL,
    AddedBy       NVARCHAR(100)  NULL,
    IsHidden      BIT            NOT NULL CONSTRAINT DF_Recipes_IsHidden DEFAULT 0,
    CreatedAt     DATETIME2      NOT NULL CONSTRAINT DF_Recipes_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt     DATETIME2      NOT NULL CONSTRAINT DF_Recipes_UpdatedAt DEFAULT SYSUTCDATETIME()
);

IF OBJECT_ID('dbo.RecipeIngredients', 'U') IS NULL
CREATE TABLE dbo.RecipeIngredients (
    IngredientId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_RecipeIngredients PRIMARY KEY,
    RecipeId      INT            NOT NULL CONSTRAINT FK_RecipeIngredients_Recipes
                                 REFERENCES dbo.Recipes(RecipeId) ON DELETE CASCADE,
    SortOrder     INT            NOT NULL,
    Quantity      DECIMAL(10,3)  NULL,
    Unit          NVARCHAR(20)   NULL,
    Name          NVARCHAR(200)  NOT NULL,
    Note          NVARCHAR(200)  NULL,
    Scales        BIT            NOT NULL CONSTRAINT DF_RecipeIngredients_Scales DEFAULT 1
);

IF OBJECT_ID('dbo.RecipeSteps', 'U') IS NULL
CREATE TABLE dbo.RecipeSteps (
    StepId        INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_RecipeSteps PRIMARY KEY,
    RecipeId      INT            NOT NULL CONSTRAINT FK_RecipeSteps_Recipes
                                 REFERENCES dbo.Recipes(RecipeId) ON DELETE CASCADE,
    StepNumber    INT            NOT NULL,
    Instruction   NVARCHAR(2000) NOT NULL
);

IF OBJECT_ID('dbo.RecipePhotos', 'U') IS NULL
CREATE TABLE dbo.RecipePhotos (
    PhotoId       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_RecipePhotos PRIMARY KEY,
    RecipeId      INT            NOT NULL CONSTRAINT FK_RecipePhotos_Recipes
                                 REFERENCES dbo.Recipes(RecipeId) ON DELETE CASCADE,
    ContentType   NVARCHAR(50)   NOT NULL,
    ImageData     VARBINARY(MAX) NOT NULL,
    UploadedAt    DATETIME2      NOT NULL CONSTRAINT DF_RecipePhotos_UploadedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_RecipePhotos_RecipeId UNIQUE (RecipeId)
);

IF OBJECT_ID('dbo.LoginAttempts', 'U') IS NULL
CREATE TABLE dbo.LoginAttempts (
    AttemptId     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_LoginAttempts PRIMARY KEY,
    IpHash        VARCHAR(64)    NOT NULL,
    Succeeded     BIT            NOT NULL,
    AttemptedAt   DATETIME2      NOT NULL CONSTRAINT DF_LoginAttempts_AttemptedAt DEFAULT SYSUTCDATETIME()
);

IF OBJECT_ID('dbo.AiUsage', 'U') IS NULL
CREATE TABLE dbo.AiUsage (
    UsageId       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AiUsage PRIMARY KEY,
    CalledAt      DATETIME2      NOT NULL CONSTRAINT DF_AiUsage_CalledAt DEFAULT SYSUTCDATETIME(),
    InputTokens   INT            NULL,
    OutputTokens  INT            NULL
);

-- Indexes for the common lookups
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_RecipeIngredients_RecipeId')
    CREATE INDEX IX_RecipeIngredients_RecipeId ON dbo.RecipeIngredients(RecipeId, SortOrder);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_RecipeSteps_RecipeId')
    CREATE INDEX IX_RecipeSteps_RecipeId ON dbo.RecipeSteps(RecipeId, StepNumber);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_LoginAttempts_IpHash_AttemptedAt')
    CREATE INDEX IX_LoginAttempts_IpHash_AttemptedAt ON dbo.LoginAttempts(IpHash, AttemptedAt);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AiUsage_CalledAt')
    CREATE INDEX IX_AiUsage_CalledAt ON dbo.AiUsage(CalledAt);

-- Check: should list 6 tables
SELECT name FROM sys.tables ORDER BY name;
