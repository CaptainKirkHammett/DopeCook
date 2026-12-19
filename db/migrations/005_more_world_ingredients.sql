-- 005: more ingredients for the shared catalog — Middle Eastern, East/South-East Asian and Indian.
-- Data only (no schema change). Safe to run more than once:
--   * fills in the missing language for ingredients you already have (also fixes English names
--     that were saved as Finnish, e.g. "cumin" in the FI column),
--   * then adds the pairs that aren't there yet. Nothing is overwritten or deleted.
SET NOCOUNT ON;

DECLARE @pairs TABLE (Fi NVARCHAR(200) NOT NULL, En NVARCHAR(200) NOT NULL);
INSERT INTO @pairs (Fi, En) VALUES
    (N'kikherne', N'chickpea'),
    (N'kikhernejauho', N'chickpea flour'),
    (N'tahini', N'tahini'),
    (N'sumakki', N'sumac'),
    (N'za''atar', N'za''atar'),
    (N'bulgur', N'bulgur'),
    (N'couscous', N'couscous'),
    (N'granaattiomena', N'pomegranate'),
    (N'granaattiomenasiirappi', N'pomegranate molasses'),
    (N'harissa', N'harissa'),
    (N'ruusuvesi', N'rose water'),
    (N'appelsiininkukkavesi', N'orange blossom water'),
    (N'taateli', N'date'),
    (N'viikuna', N'fig'),
    (N'kuivattu aprikoosi', N'dried apricot'),
    (N'pistaasipähkinä', N'pistachio'),
    (N'manteli', N'almond'),
    (N'pinjansiemen', N'pine nut'),
    (N'seesaminsiemen', N'sesame seed'),
    (N'juustokumina', N'cumin'),
    (N'juustokuminansiemen', N'cumin seed'),
    (N'korianteri', N'coriander'),
    (N'korianterinsiemen', N'coriander seed'),
    (N'jauhettu korianteri', N'ground coriander'),
    (N'kardemumma', N'cardamom'),
    (N'sahrami', N'saffron'),
    (N'kurkuma', N'turmeric'),
    (N'paprikajauhe', N'paprika'),
    (N'savupaprika', N'smoked paprika'),
    (N'cayennepippuri', N'cayenne pepper'),
    (N'chilihiutale', N'chili flakes'),
    (N'aleppopippuri', N'Aleppo pepper'),
    (N'ras el hanout', N'ras el hanout'),
    (N'baharat', N'baharat'),
    (N'halloumi', N'halloumi'),
    (N'labneh', N'labneh'),
    (N'kreikkalainen jogurtti', N'Greek yogurt'),
    (N'minttu', N'mint'),
    (N'säilötty sitruuna', N'preserved lemon'),
    (N'oliivi', N'olive'),
    (N'munakoiso', N'eggplant'),
    (N'kesäkurpitsa', N'zucchini'),
    (N'okra', N'okra'),
    (N'linssi', N'lentil'),
    (N'punainen linssi', N'red lentil'),
    (N'vihreä linssi', N'green lentil'),
    (N'härkäpapu', N'fava bean'),
    (N'lammas', N'lamb'),
    (N'lampaan jauheliha', N'ground lamb'),
    (N'pitaleipä', N'pita bread'),
    (N'filotaikina', N'filo pastry'),
    (N'soijakastike', N'soy sauce'),
    (N'tumma soijakastike', N'dark soy sauce'),
    (N'kalakastike', N'fish sauce'),
    (N'osterikastike', N'oyster sauce'),
    (N'hoisinkastike', N'hoisin sauce'),
    (N'sriracha', N'sriracha'),
    (N'seesamiöljy', N'sesame oil'),
    (N'riisiviinietikka', N'rice vinegar'),
    (N'mirin', N'mirin'),
    (N'sake', N'sake'),
    (N'misotahna', N'miso paste'),
    (N'gochujang', N'gochujang'),
    (N'kimchi', N'kimchi'),
    (N'nori', N'nori'),
    (N'wakame', N'wakame'),
    (N'kombu', N'kombu'),
    (N'dashi', N'dashi'),
    (N'tofu', N'tofu'),
    (N'tempeh', N'tempeh'),
    (N'edamame', N'edamame'),
    (N'pak choi', N'bok choy'),
    (N'kiinankaali', N'napa cabbage'),
    (N'pavunidut', N'bean sprouts'),
    (N'vesikastanja', N'water chestnut'),
    (N'bambunverso', N'bamboo shoot'),
    (N'shiitakesieni', N'shiitake mushroom'),
    (N'enokisieni', N'enoki mushroom'),
    (N'inkivääri', N'ginger'),
    (N'galangal', N'galangal'),
    (N'sitruunaruoho', N'lemongrass'),
    (N'kaffirlimetinlehti', N'kaffir lime leaf'),
    (N'thaibasilika', N'Thai basil'),
    (N'kookosmaito', N'coconut milk'),
    (N'kookoskerma', N'coconut cream'),
    (N'kookoshiutale', N'desiccated coconut'),
    (N'punainen currytahna', N'red curry paste'),
    (N'vihreä currytahna', N'green curry paste'),
    (N'keltainen currytahna', N'yellow curry paste'),
    (N'tamarindi', N'tamarind'),
    (N'tamarinditahna', N'tamarind paste'),
    (N'palmusokeri', N'palm sugar'),
    (N'jasmiiniriisi', N'jasmine rice'),
    (N'basmatiriisi', N'basmati rice'),
    (N'sushiriisi', N'sushi rice'),
    (N'riisinuudeli', N'rice noodles'),
    (N'munanuudeli', N'egg noodles'),
    (N'udon-nuudeli', N'udon noodles'),
    (N'soba-nuudeli', N'soba noodles'),
    (N'ramen-nuudeli', N'ramen noodles'),
    (N'riisipaperi', N'rice paper'),
    (N'wonton-levy', N'wonton wrapper'),
    (N'pankojauho', N'panko'),
    (N'maissitärkkelys', N'cornstarch'),
    (N'viiden mausteen sekoitus', N'five-spice powder'),
    (N'tähtianis', N'star anise'),
    (N'sichuaninpippuri', N'Sichuan pepper'),
    (N'chiliöljy', N'chili oil'),
    (N'chilikastike', N'chili sauce'),
    (N'makea chilikastike', N'sweet chili sauce'),
    (N'wasabi', N'wasabi'),
    (N'marinoitu inkivääri', N'pickled ginger'),
    (N'cashewpähkinä', N'cashew'),
    (N'maapähkinä', N'peanut'),
    (N'maapähkinävoi', N'peanut butter'),
    (N'salottisipuli', N'shallot'),
    (N'lintusilmächili', N'bird''s eye chili'),
    (N'limetti', N'lime'),
    (N'limetinmehu', N'lime juice'),
    (N'garam masala', N'garam masala'),
    (N'currymauste', N'curry powder'),
    (N'tandoorimauste', N'tandoori masala'),
    (N'sinapinsiemen', N'mustard seed'),
    (N'fenkreikki', N'fenugreek'),
    (N'fenkolinsiemen', N'fennel seed'),
    (N'asafoetida', N'asafoetida'),
    (N'curryn lehti', N'curry leaf'),
    (N'mausteneilikka', N'clove'),
    (N'kanelitanko', N'cinnamon stick'),
    (N'laakerinlehti', N'bay leaf'),
    (N'ghee', N'ghee'),
    (N'paneer', N'paneer'),
    (N'maustamaton jogurtti', N'plain yogurt'),
    (N'mungpapu', N'mung bean'),
    (N'kidneypapu', N'kidney bean'),
    (N'mustapapu', N'black bean'),
    (N'naan-leipä', N'naan'),
    (N'chapati', N'chapati'),
    (N'tomaattimurska', N'crushed tomatoes'),
    (N'tomaattipyree', N'tomato paste'),
    (N'mangochutney', N'mango chutney'),
    (N'inkivääri-valkosipulitahna', N'ginger garlic paste'),
    (N'vihreä chili', N'green chili'),
    (N'kashmirinchili', N'Kashmiri chili'),
    (N'korianterinlehti', N'cilantro');

-- 1. English name saved in the Finnish column ("cumin" as NameFi): put both names right.
UPDATE i SET NameFi = p.Fi, NameEn = p.En
FROM dbo.Ingredients i JOIN @pairs p ON i.NameFi = p.En AND i.NameEn IS NULL
WHERE p.Fi <> p.En
  AND NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.IngredientId <> i.IngredientId AND (x.NameFi = p.Fi OR x.NameEn = p.En));
UPDATE r SET NameLang = 'en'
FROM dbo.RecipeIngredients r JOIN dbo.Ingredients i ON i.IngredientId = r.CatalogId
JOIN @pairs p ON i.NameEn = p.En
WHERE r.NameLang = 'fi' AND r.Name = p.En AND p.Fi <> p.En;

-- 2. Finnish name saved in the English column: same fix the other way.
UPDATE i SET NameFi = p.Fi, NameEn = p.En
FROM dbo.Ingredients i JOIN @pairs p ON i.NameEn = p.Fi AND i.NameFi IS NULL
WHERE p.Fi <> p.En
  AND NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.IngredientId <> i.IngredientId AND (x.NameFi = p.Fi OR x.NameEn = p.En));
UPDATE r SET NameLang = 'fi'
FROM dbo.RecipeIngredients r JOIN dbo.Ingredients i ON i.IngredientId = r.CatalogId
JOIN @pairs p ON i.NameFi = p.Fi
WHERE r.NameLang = 'en' AND r.Name = p.Fi AND p.Fi <> p.En;

-- 3. Fill in a missing translation.
UPDATE i SET NameEn = p.En
FROM dbo.Ingredients i JOIN @pairs p ON i.NameFi = p.Fi
WHERE i.NameEn IS NULL AND NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.NameEn = p.En);
UPDATE i SET NameFi = p.Fi
FROM dbo.Ingredients i JOIN @pairs p ON i.NameEn = p.En
WHERE i.NameFi IS NULL AND NOT EXISTS (SELECT 1 FROM dbo.Ingredients x WHERE x.NameFi = p.Fi);

-- 4. Add the rest.
INSERT INTO dbo.Ingredients (NameFi, NameEn)
SELECT p.Fi, p.En FROM @pairs p
WHERE NOT EXISTS (SELECT 1 FROM dbo.Ingredients i WHERE i.NameFi = p.Fi OR i.NameEn = p.En);

SELECT (SELECT COUNT(*) FROM dbo.Ingredients) AS CatalogIngredients,
       (SELECT COUNT(*) FROM @pairs) AS PairsInThisScript,
       (SELECT COUNT(*) FROM dbo.Ingredients WHERE NameFi IS NULL OR NameEn IS NULL) AS StillNeedTranslation;
