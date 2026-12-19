-- 004_ingredient_catalog.sql — shared bilingual ingredient catalog (Finnish + English names).
-- Recipes keep the ingredient text as typed and link it to a catalog row (CatalogId),
-- so the other language can show the translated name. Safe to re-run.

-- 1. Catalog
IF OBJECT_ID('dbo.Ingredients', 'U') IS NULL
CREATE TABLE dbo.Ingredients (
    IngredientId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ingredients PRIMARY KEY,
    NameFi       NVARCHAR(200) NULL,
    NameEn       NVARCHAR(200) NULL,
    CreatedAt    DATETIME2 NOT NULL CONSTRAINT DF_Ingredients_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_Ingredients_HasName CHECK (NameFi IS NOT NULL OR NameEn IS NOT NULL)
);

-- Each name only once per language (case-insensitive, like the rest of the database)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Ingredients_NameFi')
    EXEC('CREATE UNIQUE INDEX UX_Ingredients_NameFi ON dbo.Ingredients (NameFi) WHERE NameFi IS NOT NULL');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Ingredients_NameEn')
    EXEC('CREATE UNIQUE INDEX UX_Ingredients_NameEn ON dbo.Ingredients (NameEn) WHERE NameEn IS NOT NULL');

-- 2. Link from recipe ingredients (+ which language the typed text is in)
IF COL_LENGTH('dbo.RecipeIngredients', 'CatalogId') IS NULL
    ALTER TABLE dbo.RecipeIngredients ADD CatalogId INT NULL
        CONSTRAINT FK_RecipeIngredients_Ingredients REFERENCES dbo.Ingredients(IngredientId);
IF COL_LENGTH('dbo.RecipeIngredients', 'NameLang') IS NULL
    ALTER TABLE dbo.RecipeIngredients ADD NameLang CHAR(2) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_RecipeIngredients_CatalogId')
    EXEC('CREATE INDEX IX_RecipeIngredients_CatalogId ON dbo.RecipeIngredients (CatalogId)');

-- 3. Starter catalog of common ingredients (only pairs not already there)
EXEC(N'
INSERT INTO dbo.Ingredients (NameFi, NameEn)
SELECT s.Fi, s.En FROM (VALUES
  (N''kananmuna'', N''egg''),
  (N''maito'', N''milk''),
  (N''kerma'', N''cream''),
  (N''kuohukerma'', N''whipping cream''),
  (N''ruokakerma'', N''cooking cream''),
  (N''voi'', N''butter''),
  (N''margariini'', N''margarine''),
  (N''vehnäjauho'', N''wheat flour''),
  (N''ruisjauho'', N''rye flour''),
  (N''kaurahiutale'', N''rolled oats''),
  (N''kaurajauho'', N''oat flour''),
  (N''sokeri'', N''sugar''),
  (N''fariinisokeri'', N''brown sugar''),
  (N''tomusokeri'', N''icing sugar''),
  (N''suola'', N''salt''),
  (N''pippuri'', N''pepper''),
  (N''mustapippuri'', N''black pepper''),
  (N''vesi'', N''water''),
  (N''öljy'', N''oil''),
  (N''oliiviöljy'', N''olive oil''),
  (N''rypsiöljy'', N''rapeseed oil''),
  (N''leivinjauhe'', N''baking powder''),
  (N''ruokasooda'', N''baking soda''),
  (N''hiiva'', N''yeast''),
  (N''kuivahiiva'', N''dry yeast''),
  (N''vaniljasokeri'', N''vanilla sugar''),
  (N''kaneli'', N''cinnamon''),
  (N''kardemumma'', N''cardamom''),
  (N''inkivääri'', N''ginger''),
  (N''muskottipähkinä'', N''nutmeg''),
  (N''paprikajauhe'', N''paprika powder''),
  (N''currymauste'', N''curry powder''),
  (N''chili'', N''chili''),
  (N''valkosipuli'', N''garlic''),
  (N''sipuli'', N''onion''),
  (N''punasipuli'', N''red onion''),
  (N''kevätsipuli'', N''spring onion''),
  (N''purjo'', N''leek''),
  (N''porkkana'', N''carrot''),
  (N''peruna'', N''potato''),
  (N''bataatti'', N''sweet potato''),
  (N''tomaatti'', N''tomato''),
  (N''kurkku'', N''cucumber''),
  (N''paprika'', N''bell pepper''),
  (N''kesäkurpitsa'', N''zucchini''),
  (N''munakoiso'', N''eggplant''),
  (N''parsakaali'', N''broccoli''),
  (N''kukkakaali'', N''cauliflower''),
  (N''kaali'', N''cabbage''),
  (N''pinaatti'', N''spinach''),
  (N''salaatti'', N''lettuce''),
  (N''sieni'', N''mushroom''),
  (N''herkkusieni'', N''button mushroom''),
  (N''herne'', N''pea''),
  (N''maissi'', N''corn''),
  (N''papu'', N''bean''),
  (N''kikherne'', N''chickpea''),
  (N''linssi'', N''lentil''),
  (N''omena'', N''apple''),
  (N''banaani'', N''banana''),
  (N''sitruuna'', N''lemon''),
  (N''limetti'', N''lime''),
  (N''appelsiini'', N''orange''),
  (N''mustikka'', N''blueberry''),
  (N''mansikka'', N''strawberry''),
  (N''vadelma'', N''raspberry''),
  (N''puolukka'', N''lingonberry''),
  (N''tilli'', N''dill''),
  (N''persilja'', N''parsley''),
  (N''basilika'', N''basil''),
  (N''korianteri'', N''coriander''),
  (N''ruohosipuli'', N''chives''),
  (N''timjami'', N''thyme''),
  (N''rosmariini'', N''rosemary''),
  (N''oregano'', N''oregano''),
  (N''laakerinlehti'', N''bay leaf''),
  (N''lohi'', N''salmon''),
  (N''kala'', N''fish''),
  (N''tonnikala'', N''tuna''),
  (N''katkarapu'', N''shrimp''),
  (N''kana'', N''chicken''),
  (N''kananrinta'', N''chicken breast''),
  (N''jauheliha'', N''minced meat''),
  (N''naudanjauheliha'', N''ground beef''),
  (N''sianliha'', N''pork''),
  (N''naudanliha'', N''beef''),
  (N''pekoni'', N''bacon''),
  (N''makkara'', N''sausage''),
  (N''kinkku'', N''ham''),
  (N''juusto'', N''cheese''),
  (N''parmesaani'', N''parmesan''),
  (N''mozzarella'', N''mozzarella''),
  (N''fetajuusto'', N''feta cheese''),
  (N''tuorejuusto'', N''cream cheese''),
  (N''rahka'', N''quark''),
  (N''jogurtti'', N''yogurt''),
  (N''kermaviili'', N''sour cream''),
  (N''ranskankerma'', N''crème fraîche''),
  (N''piimä'', N''buttermilk''),
  (N''riisi'', N''rice''),
  (N''pasta'', N''pasta''),
  (N''spagetti'', N''spaghetti''),
  (N''makaroni'', N''macaroni''),
  (N''nuudeli'', N''noodle''),
  (N''leipä'', N''bread''),
  (N''korppujauho'', N''breadcrumbs''),
  (N''tortilla'', N''tortilla''),
  (N''liemikuutio'', N''stock cube''),
  (N''kasvisliemi'', N''vegetable stock''),
  (N''kanaliemi'', N''chicken stock''),
  (N''tomaattimurska'', N''crushed tomatoes''),
  (N''tomaattipyree'', N''tomato paste''),
  (N''ketsuppi'', N''ketchup''),
  (N''sinappi'', N''mustard''),
  (N''majoneesi'', N''mayonnaise''),
  (N''soijakastike'', N''soy sauce''),
  (N''etikka'', N''vinegar''),
  (N''hunaja'', N''honey''),
  (N''siirappi'', N''syrup''),
  (N''kaakaojauhe'', N''cocoa powder''),
  (N''suklaa'', N''chocolate''),
  (N''manteli'', N''almond''),
  (N''pähkinä'', N''nut''),
  (N''rusina'', N''raisin''),
  (N''kookosmaito'', N''coconut milk''),
  (N''tofu'', N''tofu''),
  (N''kaurajuoma'', N''oat drink'')
) AS s(Fi, En)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Ingredients i WHERE i.NameFi = s.Fi OR i.NameEn = s.En)');

-- Check: catalog size, and recipe ingredients still to link (the Ingredients page links them)
EXEC('SELECT (SELECT COUNT(*) FROM dbo.Ingredients) AS CatalogIngredients,
             (SELECT COUNT(*) FROM dbo.RecipeIngredients WHERE CatalogId IS NULL) AS NotLinkedYet');
