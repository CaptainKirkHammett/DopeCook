// Shopping list for a meal plan: adds up the ingredients of all dishes, scaled to the servings,
// leaves out salt/pepper/water and what you have at home, and sorts by store section.
// Pure functions (no DOM), unit-tested. Exact amounts are calculated here, not by the AI.
import { covers, words } from './matching.js';
import { normalize } from './search.js';
import { scaleQuantity, formatAmount, toFraction } from './scaling.js';

// Always at home, never on the list (oil and sugar stay: they do run out).
const SKIP = ['salt', 'pepper', 'black pepper', 'white pepper', 'water', 'suola', 'pippuri', 'mustapippuri', 'valkopippuri', 'vesi'];

// Units by what they measure. Volume in ml, mass in g; counts keep their own (canonical) unit.
const VOLUME_ML = { ml: 1, dl: 100, l: 1000, litre: 1000, liter: 1000, litra: 1000, tl: 5, tsp: 5, rkl: 15, tbsp: 15, cup: 240, cups: 240, kuppi: 240 };
const MASS_G = { g: 1, gram: 1, grams: 1, gramma: 1, kg: 1000 };
const COUNT_CANON = {
  '': '', pcs: 'kpl', pc: 'kpl', piece: 'kpl', pieces: 'kpl', kpl: 'kpl',
  clove: 'kynsi', cloves: 'kynsi', kynsi: 'kynsi', can: 'tölkki', cans: 'tölkki', 'tölkki': 'tölkki',
  slice: 'viipale', slices: 'viipale', viipale: 'viipale', bunch: 'nippu', bunches: 'nippu', nippu: 'nippu',
  pinch: 'ripaus', pinches: 'ripaus', ripaus: 'ripaus', prk: 'prk', pss: 'pss'
};
const unitKey = (u) => String(u ?? '').trim().toLowerCase().replace(/\.$/, '');

/** Volume in ml for display: l, dl, then spoons. Returns [amount, unit] in Finnish units (shown via displayUnit). */
function volumeParts(ml) {
  if (ml >= 1000) return [formatAmount(ml / 1000, 'l'), 'l'];
  if (ml >= 100) return [formatAmount(ml / 100, 'dl'), 'dl'];
  if (ml >= 15) return [toFraction(Math.max(0.25, Math.round((ml / 15) * 4) / 4)), 'rkl'];
  return [toFraction(Math.max(0.25, Math.round((ml / 5) * 4) / 4)), 'tl'];
}
const massParts = (g) => (g >= 1000 ? [formatAmount(g / 1000, 'kg'), 'kg'] : [formatAmount(g, 'g'), 'g']);

// Store sections, checked in this order: spices first ("paprikajauhe" is a spice, "paprika" a
// vegetable), produce before dairy and meat ("eggplant" ≠ egg, "porkkana" ≠ kana).
// Stems are normalised (no ä/ö). Short stems (< 5 letters) match whole words only; longer ones also
// the start of a word, and stems of 4+ letters the end of a Finnish compound ("naudanliha").
export const SECTIONS = [
  ['spices', ['mauste', 'spice', 'kumina', 'cumin', 'kaneli', 'cinnamon', 'paprikajauhe', 'paprika powder', 'smoked paprika', 'savupaprika', 'kurkuma', 'turmeric', 'curry', 'garam', 'oregano', 'timjami', 'thyme', 'laakerinlehti', 'bay leaf', 'kardemumma', 'cardamom', 'muskotti', 'nutmeg', 'chilihiutale', 'chili flake', 'sumac', 'sumakki', 'zaatar', 'neilikka', 'clove powder', 'fenkoli', 'tahtianis', 'star anise', 'vanilja', 'vanilla']],
  ['cans', ['tolkki', 'canned', 'tomaattimurska', 'crushed tomato', 'tomaattipyree', 'tomato paste', 'kastike', 'sauce', 'liemi', 'stock', 'fondi', 'kookosmaito', 'coconut milk', 'kookoskerma', 'etikka', 'vinegar', 'sinappi', 'mustard', 'ketsuppi', 'ketchup', 'soija', 'soy', 'tahna', 'paste', 'tahini', 'oljy', 'oil', 'hunaja', 'honey', 'siirappi', 'syrup', 'majoneesi', 'mayonnaise', 'pesto', 'oliivi', 'olive', 'maapahkinavoi', 'peanut butter']],
  ['produce', ['sipuli', 'onion', 'valkosipuli', 'garlic', 'peruna', 'potato', 'porkkana', 'carrot', 'tomaatti', 'tomato', 'kurkku', 'cucumber', 'paprika', 'bell pepper', 'salaatti', 'lettuce', 'kaali', 'cabbage', 'tilli', 'dill', 'persilja', 'parsley', 'korianteri', 'coriander', 'cilantro', 'basilika', 'basil', 'inkivaari', 'ginger', 'sitruuna', 'lemon', 'limetti', 'lime', 'omena', 'apple', 'banaani', 'banana', 'sieni', 'mushroom', 'herkkusieni', 'chili', 'purjo', 'leek', 'selleri', 'celery', 'pinaatti', 'spinach', 'avokado', 'avocado', 'parsakaali', 'broccoli', 'kukkakaali', 'cauliflower', 'kesakurpitsa', 'zucchini', 'courgette', 'munakoiso', 'eggplant', 'aubergine', 'herne', 'pea', 'maissi', 'corn', 'minttu', 'mint', 'lanttu', 'swede', 'punajuuri', 'beetroot', 'nauris', 'turnip', 'ruohosipuli', 'chive', 'kevatsipuli', 'spring onion', 'salottisipuli', 'shallot', 'bataatti', 'sweet potato', 'kurpitsa', 'pumpkin', 'squash', 'marja', 'berry', 'mustikka', 'blueberry', 'mansikka', 'strawberry', 'appelsiini', 'orange', 'rucola', 'arugula', 'idut', 'sprout', 'sitruunaruoho', 'lemongrass', 'pak choi']],
  ['dairy', ['maito', 'milk', 'kerma', 'cream', 'juusto', 'cheese', 'voi', 'butter', 'jogurtti', 'yogurt', 'yoghurt', 'rahka', 'kananmuna', 'muna', 'egg', 'smetana', 'creme fraiche', 'ranskankerma', 'piima', 'feta', 'mozzarella', 'parmesan', 'halloumi', 'raejuusto', 'tuorejuusto', 'mascarpone', 'ricotta', 'kermaviili', 'ghee', 'paneer', 'labneh']],
  ['meat', ['liha', 'meat', 'jauheliha', 'minced', 'ground beef', 'nauta', 'beef', 'sika', 'pork', 'possu', 'kana', 'kanan', 'chicken', 'broileri', 'kalkkuna', 'turkey', 'lohi', 'salmon', 'kala', 'fish', 'katkarapu', 'shrimp', 'prawn', 'tonnikala', 'tuna', 'pekoni', 'bacon', 'makkara', 'sausage', 'kinkku', 'ham', 'lammas', 'lamb', 'turska', 'cod', 'silakka', 'muikku', 'simpukka', 'mussel', 'tofu', 'tempeh', 'halloumi']],
  ['dry', ['jauho', 'flour', 'sokeri', 'sugar', 'riisi', 'rice', 'pasta', 'makaroni', 'macaroni', 'spagetti', 'spaghetti', 'nuudeli', 'noodle', 'linssi', 'lentil', 'papu', 'pavut', 'bean', 'kikherne', 'chickpea', 'kaura', 'oat', 'leivinjauhe', 'baking powder', 'sooda', 'soda', 'hiiva', 'yeast', 'couscous', 'bulgur', 'quinoa', 'manteli', 'almond', 'pahkina', 'nut', 'siemen', 'seed', 'rusina', 'raisin', 'korppujauho', 'breadcrumb', 'panko', 'tarkkelys', 'starch', 'kaakao', 'cocoa', 'suklaa', 'chocolate']],
  ['bread', ['leipa', 'bread', 'tortilla', 'pita', 'naan', 'sampyla', 'roll', 'baguette', 'lavash', 'lehtitaikina', 'puff pastry', 'filo', 'taikina', 'dough']]
];
/** Display order: roughly the way through a Finnish grocery store. */
export const SECTION_ORDER = ['produce', 'bread', 'meat', 'dairy', 'dry', 'cans', 'spices', 'other'];

/** Store section of an ingredient name (one of SECTION_ORDER). */
export function sectionOf(name) {
  const n = normalize(name);
  const tokens = words(name);
  const hit = (s) => (s.includes(' ')
    ? n.includes(s)
    : tokens.some((t) => t === s || (s.length >= 5 && t.startsWith(s)) || (s.length >= 4 && t.length > s.length + 2 && t.endsWith(s))));
  for (const [key, stems] of SECTIONS) {
    if (stems.some(hit)) return key;
  }
  return 'other';
}

const skip = (names) => names.some((n) => SKIP.some((s) => words(s).join(' ') === words(n).join(' ')));

/**
 * Builds the list.
 *   dishes: [{ servings (base), ingredients: [{ key, name, names, quantity, unit, scales }] }]
 *     key: catalog id or the name (same key = same thing); name: shown name; names: all its names
 *   servings: servings to cook; have: what you have at home (left out); unitLabel: display a unit
 * Returns [{ section, name, amount }] sorted by section, then name.
 */
export function buildShoppingList(dishes, { servings = 8, have = [], unitLabel = (u) => u } = {}) {
  const groups = [];
  // Same words, allowing a Finnish plural -t on the last word ("sipulit" = "sipuli").
  const same = (a, b) => {
    const x = words(a).join(' ');
    const y = words(b).join(' ');
    return x !== '' && (x === y || (x.length >= 4 && (`${x}t` === y || `${y}t` === x)));
  };
  // The same thing can come with a catalog id (own recipes) or only a name (AI dishes, typed names):
  // it joins a row with the same id, or one that shares any of its names.
  const findGroup = (key, names) => groups.find((g) => (key != null && g.keys.has(key))
    || g.names.some((a) => names.some((b) => same(a, b))));
  for (const dish of dishes) {
    for (const ing of dish.ingredients || []) {
      const name = String(ing.name ?? '').trim();
      if (!name) continue;
      const names = [...new Set([name, ...(ing.names || [])].filter(Boolean))];
      if (skip(names) || have.some((h) => names.some((n) => covers(h, n)))) continue;
      const key = ing.key ?? null;
      let g = findGroup(key, names);
      if (!g) {
        g = { name, names: [], keys: new Set(), ml: 0, g: 0, counts: new Map(), unknown: false, hasAmount: false };
        groups.push(g);
      }
      if (key != null) g.keys.add(key);
      for (const n of names) if (!g.names.includes(n)) g.names.push(n);
      const q = scaleQuantity(ing.quantity, { baseServings: dish.servings, servings, scales: ing.scales !== false });
      const u = unitKey(ing.unit);
      if (q === null || !Number.isFinite(q)) { g.unknown = true; continue; }
      // Show the name from a recipe that has an amount (your own wording, in your language).
      if (!g.hasAmount) { g.name = name; g.hasAmount = true; }
      if (u in VOLUME_ML) g.ml += q * VOLUME_ML[u];
      else if (u in MASS_G) g.g += q * MASS_G[u];
      else {
        const cu = u in COUNT_CANON ? COUNT_CANON[u] : u;
        g.counts.set(cu, (g.counts.get(cu) || 0) + q);
      }
    }
  }
  const rows = groups.map((g) => {
    const parts = [];
    if (g.g > 0) parts.push(massParts(g.g));
    if (g.ml > 0) parts.push(volumeParts(g.ml));
    for (const [u, q] of g.counts) if (q > 0) parts.push([formatAmount(q, u || 'kpl'), u]);
    const amount = parts.map(([a, u]) => [a, u && unitLabel(u)].filter(Boolean).join(' ')).join(' + ');
    return { section: sectionOf(g.names.join(' ')), name: g.name, amount };
  });
  return rows.sort((a, b) => SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section) || a.name.localeCompare(b.name, 'fi'));
}

/** Lines for Google Keep: one item per line, "kerma 3 dl". */
export const shoppingLines = (rows) => rows.map((r) => [r.name, r.amount].filter(Boolean).join(' '));
