-- 006: AI daily limits per device and password type.
-- Adds who used the AI to dbo.AiUsage: a random device ID (from a signed cookie, no personal data),
-- the password type (e = full, v = read-only) and how many AI calls the use made (an "Ask AI" or
-- "Load 20 more" tap makes up to 2). Older rows keep NULL / 1. Safe to run more than once.
-- Written without GO separators so it runs as-is in the Azure portal Query editor: statements
-- that use the new columns run through EXEC, so they are compiled after the columns exist.
SET NOCOUNT ON;

IF COL_LENGTH('dbo.AiUsage', 'DeviceId') IS NULL
    ALTER TABLE dbo.AiUsage ADD DeviceId VARCHAR(32) NULL;
IF COL_LENGTH('dbo.AiUsage', 'Role') IS NULL
    ALTER TABLE dbo.AiUsage ADD Role CHAR(1) NULL;
IF COL_LENGTH('dbo.AiUsage', 'Calls') IS NULL
    ALTER TABLE dbo.AiUsage ADD Calls TINYINT NOT NULL CONSTRAINT DF_AiUsage_Calls DEFAULT 1;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AiUsage_CalledAt' AND object_id = OBJECT_ID('dbo.AiUsage'))
    EXEC('CREATE INDEX IX_AiUsage_CalledAt ON dbo.AiUsage (CalledAt) INCLUDE (DeviceId, Calls)');

EXEC('SELECT COUNT(*) AS AiUsageRows,
             SUM(CASE WHEN DeviceId IS NULL THEN 1 ELSE 0 END) AS RowsFromBeforeThisChange
      FROM dbo.AiUsage');
