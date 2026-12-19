// Common categories and tags in Finnish and English (the "light" translation: a fixed list).
// Known words switch language with the interface; anything else is shown as typed.
// Pure (no DOM), unit-tested. Each entry: [Finnish forms…], [English forms…]; the first form is shown.
import { normalize } from './search-normalize.js';

const PAIRS = [
  // categories (same as the suggestions in the recipe form)
  [['Pääruoka', 'Pääruoat', 'Pääruuat'], ['Main', 'Mains', 'Main course', 'Main dish']],
  [['Keitto', 'Keitot'], ['Soup', 'Soups']],
  [['Salaatti', 'Salaatit'], ['Salad', 'Salads']],
  [['Lisäke', 'Lisäkkeet'], ['Side', 'Sides', 'Side dish']],
  [['Leivonta', 'Leivonnaiset', 'Leivonnainen'], ['Baking', 'Baked goods', 'Bakes']],
  [['Jälkiruoka', 'Jälkiruoat', 'Jälkiruuat', 'Jälkkäri'], ['Dessert', 'Desserts']],
  [['Aamupala', 'Aamiainen'], ['Breakfast']],
  [['Välipala', 'Välipalat'], ['Snack', 'Snacks']],
  [['Juoma', 'Juomat'], ['Drink', 'Drinks', 'Beverage']],
  [['Alkuruoka', 'Alkuruoat', 'Alkupala'], ['Starter', 'Starters', 'Appetizer']],
  [['Kastike', 'Kastikkeet'], ['Sauce', 'Sauces']],
  [['Leipä', 'Leivät'], ['Bread']],
  [['Pasta'], ['Pasta']],
  [['Uuniruoka', 'Laatikko', 'Laatikot'], ['Oven bake', 'Casserole']],
  [['Iltapala'], ['Supper']],
  // common tags
  [['kala'], ['fish']],
  [['liha'], ['meat']],
  [['kana', 'broileri'], ['chicken']],
  [['nauta'], ['beef']],
  [['possu', 'sianliha'], ['pork']],
  [['äyriäiset'], ['seafood']],
  [['kasvis', 'kasvisruoka'], ['vegetarian', 'veggie']],
  [['vegaaninen', 'vegaani'], ['vegan']],
  [['gluteeniton'], ['gluten-free', 'gluten free']],
  [['laktoositon'], ['lactose-free', 'lactose free']],
  [['maidoton'], ['dairy-free', 'dairy free']],
  [['nopea', 'pikaruoka'], ['quick', 'fast']],
  [['helppo'], ['easy']],
  [['arki', 'arkiruoka'], ['weekday', 'everyday']],
  [['juhla', 'juhlaruoka'], ['party', 'festive']],
  [['joulu'], ['christmas']],
  [['pääsiäinen'], ['easter']],
  [['juhannus'], ['midsummer']],
  [['vappu'], ['may day']],
  [['kesä'], ['summer']],
  [['syksy'], ['autumn', 'fall']],
  [['talvi'], ['winter']],
  [['kevät'], ['spring']],
  [['grilli', 'grillaus'], ['bbq', 'barbecue', 'grill']],
  [['tulinen', 'tulista'], ['spicy', 'hot']],
  [['makea'], ['sweet']],
  [['suolainen'], ['savoury', 'savory']],
  [['terveellinen'], ['healthy']],
  [['lasten suosikki', 'lapsille'], ["kids' favourite", 'kids']],
  [['mummon resepti', 'mummon'], ["grandma's recipe", 'grandma']],
  [['perinneruoka', 'perinteinen'], ['traditional']],
  [['suomalainen'], ['finnish']],
  [['italialainen'], ['italian']],
  [['aasialainen'], ['asian']],
  [['meksikolainen'], ['mexican']],
  [['intialainen'], ['indian']],
  [['ranskalainen'], ['french']],
  [['uunissa', 'uuni'], ['oven']],
  [['pakaste', 'pakastettava'], ['freezer', 'freezer-friendly']],
  [['eväs', 'eväät'], ['packed lunch', 'lunchbox']]
];

const LOOKUP = new Map();
PAIRS.forEach(([fi, en], i) => {
  fi.forEach((w) => LOOKUP.set(normalize(w), { i, lang: 'fi' }));
  en.forEach((w) => { if (!LOOKUP.has(normalize(w))) LOOKUP.set(normalize(w), { i, lang: 'en' }); });
});

const found = (text) => LOOKUP.get(normalize(text));

/** One category or tag in the given language ('fi'/'en'); unknown words come back as typed. */
export function termLabel(text, lang) {
  const typed = String(text ?? '').trim();
  const hit = found(typed);
  if (!hit) return typed;
  const [fi, en] = PAIRS[hit.i];
  const forms = lang === 'en' ? en : fi;
  // Already one of this language's forms (e.g. "Keitot"): keep what was typed.
  if (forms.some((f) => normalize(f) === normalize(typed))) return typed;
  const out = forms[0];
  // Keep the typed capitalisation style: "kala" → "fish", "Kala" → "Fish".
  const upper = typed[0] && typed[0] === typed[0].toUpperCase() && typed[0] !== typed[0].toLowerCase();
  return upper ? out[0].toUpperCase() + out.slice(1) : out[0].toLowerCase() + out.slice(1);
}

/** Same key for both languages, so "Soup" and "Keitto" are one category. */
export function termKey(text) {
  const hit = found(text);
  return hit ? `#${hit.i}` : normalize(text);
}

/** Every known name of a word (both languages), for search. */
export function termAliases(text) {
  const hit = found(text);
  return hit ? [...PAIRS[hit.i][0], ...PAIRS[hit.i][1]] : [];
}

const splitTags = (tags) => String(tags ?? '').split(/[,;]/).map((s) => s.trim()).filter(Boolean);

/** A tags string ("kala, talvi") in the given language ("fish, winter"). */
export function tagsLabel(tags, lang) {
  return splitTags(tags).map((t) => termLabel(t, lang)).join(', ');
}

/** All alias words for a category + tags, for search. */
export function searchAliases(category, tags) {
  return [category, ...splitTags(tags)].flatMap(termAliases);
}
