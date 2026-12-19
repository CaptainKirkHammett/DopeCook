// Interface language: Finnish (default) or English. Stored per phone.
// t('key', { n: 3 }) returns the text in the current language; values can be functions for plurals.
import { getPref, setPref } from './cache.js';

export const LANGS = ['fi', 'en'];
let lang = LANGS.includes(getPref('lang')) ? getPref('lang') : 'fi';
const listeners = new Set();

export const currentLang = () => lang;
export function setLang(next) {
  if (!LANGS.includes(next) || next === lang) return;
  lang = next;
  setPref('lang', next);
  document.documentElement.lang = next;
  listeners.forEach((fn) => fn(next));
}
export const onLangChange = (fn) => listeners.add(fn);

const plural = (one, many) => ({ n }) => (n === 1 ? one : many).replace('{n}', n);

const STRINGS = {
  fi: {
    // header / general
    'app.tagline': 'Reseptilabra',
    'nav.logout': 'Kirjaudu ulos',
    'nav.viewOnly': 'Vain luku',
    'nav.waking': 'Herätellään reseptikirjaa…',
    'nav.allRecipes': '← Kaikki reseptit',
    'nav.cancel': '← Peruuta',
    'common.loading': 'Ladataan…',
    'common.updating': 'Päivitetään…',
    'common.savedCopy': ({ error }) => `Näytetään tallennettu kopio. ${error}`,
    'common.notFound': 'Ei löytynyt',
    'common.backToRecipes': 'Takaisin resepteihin',
    'common.undo': 'Kumoa',
    'common.open': 'Avaa',
    'common.min': ({ n }) => `${n} min`,
    'lang.switch': 'In English',
    'lang.switchLabel': 'Switch to English',
    // errors
    'err.offline': 'Ei verkkoyhteyttä.',
    'err.unreachable': 'Reseptikirjaan ei saada juuri nyt yhteyttä.',
    'err.waking': 'Reseptikirja on heräämässä. Yritä hetken päästä uudelleen.',
    'err.generic': 'Jokin meni pieleen.',
    'err.readOnly': 'Sinulla on vain lukuoikeus: voit katsella reseptejä mutta et muuttaa niitä.',
    'err.notFound': 'Ei löytynyt.',
    // login
    'login.welcome': 'Tervetuloa',
    'login.password': 'Perheen salasana',
    'login.submit': 'Avaa reseptikirja',
    'login.wrong': 'Väärä salasana',
    'login.tooMany': 'Liian monta yritystä. Yritä uudelleen 15 minuutin päästä.',
    'login.unreachable': 'Palvelimeen ei saada yhteyttä',
    // list
    'list.add': '+ Lisää resepti',
    'list.cook': 'Mitä voisi kokata?',
    'list.searchPlaceholder': 'Hae reseptejä tai raaka-aineita',
    'list.searchLabel': 'Hae reseptejä',
    'list.filterLabel': 'Suodata kategorian mukaan',
    'list.all': 'Kaikki',
    'list.toTry': '🧪 Kokeilematta',
    'list.emptyTitle': 'Ei vielä reseptejä',
    'list.emptyEditor': 'Lisää ensimmäinen!',
    'list.emptyViewer': 'Mitään ei ole vielä lisätty.',
    'list.count': ({ shown, total }) => `${shown} / ${total} reseptiä`,
    'list.nothingTitle': 'Mitään ei löytynyt',
    'list.nothingText': 'Kokeile toista sanaa, tai ',
    'list.clear': 'tyhjennä haku',
    'list.deletedLink': 'Äskettäin poistetut',
    'list.install': '📲 Asenna sovellus',
    // badges
    'badge.toTry': 'Kokeilematta',
    // recipe
    'recipe.loading': 'Ladataan reseptiä…',
    'recipe.servings': 'Annokset',
    'recipe.fewer': 'Vähemmän annoksia',
    'recipe.more': 'Enemmän annoksia',
    'recipe.reset': 'Palauta',
    'recipe.addedBy': ({ name }) => `Lisännyt ${name}`,
    'recipe.cookingMode': 'Kokkaustila',
    'recipe.stopCooking': 'Lopeta kokkaus',
    'recipe.cookingHint': 'Napauta raaka-aineita ja vaiheita merkitäksesi ne tehdyiksi.',
    'recipe.screenOn': ' Näyttö pysyy päällä.',
    'recipe.ingredients': 'Raaka-aineet',
    'recipe.steps': 'Valmistus',
    'recipe.tags': ({ tags }) => `Tunnisteet: ${tags}`,
    'recipe.edit': 'Muokkaa',
    'recipe.delete': 'Poista',
    'recipe.deleteConfirm': 'Poistetaanko resepti? Voit palauttaa sen myöhemmin kohdasta "Äskettäin poistetut".',
    'recipe.deleted': 'Resepti poistettu.',
    'recipe.isDeleted': 'Tämä resepti on poistettu',
    'recipe.isDeletedText': 'Se säilyy Äskettäin poistetuissa, kunnes palautat sen.',
    'recipe.restore': 'Palauta se',
    'recipe.notCookedYet': ' Uusi resepti — ei vielä kokattu',
    'recipe.weCookedIt': '✓ Kokattiin!',
    'recipe.markedCooked': 'Merkitty kokatuksi ✓',
    'recipe.openPhoto': ({ title }) => `Avaa kuva: ${title}`,
    'recipe.openPhotoN': ({ i, n }) => `Avaa kuva ${i} / ${n}`,
    'recipe.photosOf': ({ title }) => `Kuvat: ${title}`,
    'recipe.photoAlt': ({ title, i }) => `${title}, kuva ${i}`,
    'recipe.galleryHint': ({ n }) => `${n} kuvaa · pyyhkäise nähdäksesi lisää, napauta suurentaaksesi`,
    // lightbox
    'lightbox.close': 'Sulje kuva',
    'lightbox.prev': 'Edellinen kuva',
    'lightbox.next': 'Seuraava kuva',
    'lightbox.alt': ({ title, i, n }) => `${title} (kuva ${i} / ${n})`,
    // edit form
    'edit.new': 'Uusi resepti',
    'edit.edit': 'Muokkaa reseptiä',
    'edit.title': 'Nimi',
    'edit.description': 'Lyhyt kuvaus (valinnainen)',
    'edit.servings': 'Annokset',
    'edit.prep': 'Valmistelu (min)',
    'edit.cook': 'Kypsennys (min)',
    'edit.category': 'Kategoria',
    'edit.addedBy': 'Lisääjä',
    'edit.tags': 'Tunnisteet (pilkulla erotettuna)',
    'edit.status': 'Tila',
    'edit.cooked': 'Olemme kokanneet tämän',
    'edit.toTry': '🧪 Uusi — kokeilematta',
    'edit.photos': 'Kuvat',
    'edit.ingredients': 'Raaka-aineet',
    'edit.ingredientsHint': 'Jätä määrä tyhjäksi esim. "suolaa maun mukaan". Poista "Skaalautuu"-valinta, jos määrä ei saa muuttua annosmäärän mukana.',
    'edit.addIngredient': '+ Lisää raaka-aine',
    'edit.steps': 'Valmistusvaiheet',
    'edit.addStep': '+ Lisää vaihe',
    'edit.save': 'Tallenna resepti',
    'edit.saveChanges': 'Tallenna muutokset',
    'edit.amount': 'Määrä',
    'edit.unit': 'Yksikkö',
    'edit.ingredient': 'Raaka-aine',
    'edit.note': 'Huomio (valinnainen)',
    'edit.scales': ' Skaalautuu',
    'edit.amountLabel': ({ i }) => `Määrä, raaka-aine ${i}`,
    'edit.unitLabel': ({ i }) => `Yksikkö, raaka-aine ${i}`,
    'edit.ingredientLabel': ({ i }) => `Raaka-aine ${i}`,
    'edit.noteLabel': ({ i }) => `Huomio, raaka-aine ${i}`,
    'edit.stepLabel': ({ i }) => `Vaihe ${i}`,
    'edit.moveUp': 'Siirrä ylös',
    'edit.moveDown': 'Siirrä alas',
    'edit.remove': 'Poista',
    'edit.badAmount': ({ amount, name }) => `Määrä "${amount}" raaka-aineelle ${name} ei ole luku (kokeile 1,5 tai 1/2)`,
    'edit.photoFailed': ({ n, error }) => `Resepti tallennettiin, mutta ${n} kuvamuutos${n > 1 ? 'ta' : ''} epäonnistui: ${error}`,
    'edit.uploading': 'Ladataan kuvaa…',
    'edit.uploadingN': ({ i, n }) => `Ladataan kuvaa ${i} / ${n}…`,
    'edit.draftDescription': 'Idea "Mitä voisi kokata?" -sivulta — tarkista määrät ennen tallennusta.',
    // photos in form
    'photos.preparing': 'Valmistellaan kuvaa…',
    'photos.preparingN': ({ i, n }) => `Valmistellaan kuvaa ${i} / ${n}…`,
    'photos.added': ({ n }) => `${n} lisätty. Ne ladataan, kun tallennat.`,
    'photos.failed': ({ n }) => `${n} kuvaa ei voitu lukea.`,
    'photos.limit': ({ n }) => `Enintään ${n} kuvaa reseptiä kohden.`,
    'photos.alt': ({ i }) => `Kuva ${i}`,
    'photos.altCover': ({ i }) => `Kuva ${i} (kansikuva)`,
    'photos.cover': 'Kansi',
    'photos.makeCover': ({ i }) => `Tee kuvasta ${i} kansikuva`,
    'photos.remove': ({ i }) => `Poista kuva ${i}`,
    'photos.addMore': 'Lisää kuvia',
    'photos.take': 'Ota tai valitse kuvia',
    'photos.coverHint': 'Napauta ★ valitaksesi kansikuvan, joka näkyy reseptilistassa.',
    'photos.unreadable': 'Kuvaa ei voitu lukea. Ota se uudelleen tai valitse JPEG-kuva.',
    'photos.unprocessable': 'Kuvaa ei voitu käsitellä tällä puhelimella.',
    // deleted
    'deleted.title': 'Äskettäin poistetut',
    'deleted.hint': 'Poistetut reseptit kuvineen säilyvät täällä, kunnes palautat ne.',
    'deleted.empty': 'Täällä ei ole mitään. Poistetut reseptit näkyvät täällä, jotta ne voi palauttaa.',
    'deleted.restore': 'Palauta',
    'deleted.restored': ({ title }) => `"${title}" palautettu.`,
    'deleted.by': ({ name }) => `lisännyt ${name}`,
    'deleted.at': ({ date }) => `poistettu ${date}`,
    // cook page
    'cook.title': 'Mitä voisi kokata?',
    'cook.have': 'Mitä teillä on?',
    'cook.placeholder': 'esim. kananmunat, maito, perunat',
    'cook.inputLabel': 'Lisää raaka-aine, joka teillä on',
    'cook.add': 'Lisää',
    'cook.chipsLabel': 'Raaka-aineet, jotka teillä on',
    'cook.removeChip': ({ name }) => `Poista ${name}`,
    'cook.basics': ' Älä laske perusaineita (suola, pippuri, öljy, vesi, sokeri)',
    'cook.clearAll': 'Tyhjennä kaikki',
    'cook.canMake': 'Voitte tehdä',
    'cook.startHint': 'Lisää mitä kotona on, niin näet reseptit, jotka voitte tehdä.',
    'cook.loadingRecipes': 'Ladataan reseptejä…',
    'cook.noneUse': 'Mikään resepti ei vielä käytä näitä.',
    'cook.missing': 'Puuttuu: ',
    'cook.everything': 'Kaikki löytyy!',
    'cook.matchLabel': ({ have, total }) => `${have} / ${total} raaka-ainetta`,
    'cook.shoppingList': 'Ostoslista',
    'cook.pickLabel': ({ title }) => `Lisää reseptin ${title} puuttuvat raaka-aineet ostoslistaan`,
    'cook.pickHint': 'Valitse "Ostoslista" resepteistä kopioidaksesi, mitä pitää ostaa.',
    'cook.copy': ({ items, recipes }) => `📋 Kopioi ${items} puuttuva${items === 1 ? '' : 'a'} (${recipes} resepti${recipes === 1 ? '' : 'ä'})`,
    'cook.copied': ({ n }) => `Kopioitu ${n} kpl. Google Keepin listassa: paina pitkään → Liitä (ei näppäimistön liitä-nappia).`,
    'cook.copyFailed': 'Kopiointi ei onnistunut tällä puhelimella. Paina pitkään alla olevaa listaa kopioidaksesi.',
    'cook.aiIntro': 'Haluatko lisää ideoita? Tekoäly voi järjestää reseptinne ja ehdottaa uusia ruokia siitä, mitä teillä on.',
    'cook.askAi': '✨ Kysy tekoälyltä ideoita',
    'cook.addFirst': 'Lisää ensin muutama raaka-aine.',
    'cook.thinking': 'Mietitään…',
    'cook.fromBook': 'Reseptikirjastanne',
    'cook.newIdeas': 'Uusia ideoita',
    'cook.uses': 'Käyttää: ',
    'cook.saveIdea': 'Tallenna uutena reseptinä',
    'cook.noIdeas': 'Ei ideoita tällä kertaa. Kokeile lisätä raaka-aineita.',
    'cook.remaining': ({ n }) => `${n} tekoälypyyntöä jäljellä tänään.`,
    'cook.worksWithoutAi': 'Yllä olevat osumat toimivat ilman tekoälyä.'
  },
  en: {
    'app.tagline': 'Recipe lab',
    'nav.logout': 'Log out',
    'nav.viewOnly': 'View only',
    'nav.waking': 'Waking up the recipe book…',
    'nav.allRecipes': '← All recipes',
    'nav.cancel': '← Cancel',
    'common.loading': 'Loading…',
    'common.updating': 'Updating…',
    'common.savedCopy': ({ error }) => `Showing the saved copy. ${error}`,
    'common.notFound': 'Not found',
    'common.backToRecipes': 'Back to recipes',
    'common.undo': 'Undo',
    'common.open': 'Open',
    'common.min': ({ n }) => `${n} min`,
    'lang.switch': 'Suomeksi',
    'lang.switchLabel': 'Vaihda suomeksi',
    'err.offline': "You're offline.",
    'err.unreachable': "Can't reach the recipe book right now.",
    'err.waking': 'The recipe book is waking up. Try again in a moment.',
    'err.generic': 'Something went wrong.',
    'err.readOnly': 'Read-only access: you can view recipes but not change them.',
    'err.notFound': 'Not found.',
    'login.welcome': 'Welcome',
    'login.password': 'Family password',
    'login.submit': 'Open the recipe book',
    'login.wrong': 'Wrong password',
    'login.tooMany': 'Too many attempts. Try again in 15 minutes.',
    'login.unreachable': 'Could not reach the server',
    'list.add': '+ Add recipe',
    'list.cook': 'What can we cook?',
    'list.searchPlaceholder': 'Search recipes or ingredients',
    'list.searchLabel': 'Search recipes',
    'list.filterLabel': 'Filter by category',
    'list.all': 'All',
    'list.toTry': '🧪 To try',
    'list.emptyTitle': 'No recipes yet',
    'list.emptyEditor': 'Add the first one!',
    'list.emptyViewer': 'Nothing has been added yet.',
    'list.count': ({ shown, total }) => `${shown} of ${total} recipes`,
    'list.nothingTitle': 'Nothing found',
    'list.nothingText': 'Try another word, or ',
    'list.clear': 'clear the search',
    'list.deletedLink': 'Recently deleted',
    'list.install': '📲 Install app',
    'badge.toTry': 'To try',
    'recipe.loading': 'Loading recipe…',
    'recipe.servings': 'Servings',
    'recipe.fewer': 'Fewer servings',
    'recipe.more': 'More servings',
    'recipe.reset': 'Reset',
    'recipe.addedBy': ({ name }) => `Added by ${name}`,
    'recipe.cookingMode': 'Cooking mode',
    'recipe.stopCooking': 'Stop cooking',
    'recipe.cookingHint': 'Tap ingredients and steps to tick them off.',
    'recipe.screenOn': ' The screen stays on.',
    'recipe.ingredients': 'Ingredients',
    'recipe.steps': 'Steps',
    'recipe.tags': ({ tags }) => `Tags: ${tags}`,
    'recipe.edit': 'Edit',
    'recipe.delete': 'Delete',
    'recipe.deleteConfirm': 'Delete this recipe? You can restore it later from "Recently deleted".',
    'recipe.deleted': 'Recipe deleted.',
    'recipe.isDeleted': 'This recipe is deleted',
    'recipe.isDeletedText': 'It is kept in Recently deleted until you restore it.',
    'recipe.restore': 'Restore it',
    'recipe.notCookedYet': ' New recipe — not cooked yet',
    'recipe.weCookedIt': '✓ We cooked it',
    'recipe.markedCooked': 'Marked as cooked ✓',
    'recipe.openPhoto': ({ title }) => `Open photo of ${title}`,
    'recipe.openPhotoN': ({ i, n }) => `Open photo ${i} of ${n}`,
    'recipe.photosOf': ({ title }) => `Photos of ${title}`,
    'recipe.photoAlt': ({ title, i }) => `${title}, photo ${i}`,
    'recipe.galleryHint': ({ n }) => `${n} photos · swipe to see more, tap to enlarge`,
    'lightbox.close': 'Close photo',
    'lightbox.prev': 'Previous photo',
    'lightbox.next': 'Next photo',
    'lightbox.alt': ({ title, i, n }) => `${title} (photo ${i} of ${n})`,
    'edit.new': 'New recipe',
    'edit.edit': 'Edit recipe',
    'edit.title': 'Title',
    'edit.description': 'Short description (optional)',
    'edit.servings': 'Servings',
    'edit.prep': 'Prep (min)',
    'edit.cook': 'Cook (min)',
    'edit.category': 'Category',
    'edit.addedBy': 'Added by',
    'edit.tags': 'Tags (comma separated)',
    'edit.status': 'Status',
    'edit.cooked': "We've cooked it",
    'edit.toTry': '🧪 New — to try',
    'edit.photos': 'Photos',
    'edit.ingredients': 'Ingredients',
    'edit.ingredientsHint': 'Leave the amount empty for things like "salt to taste". Untick "Scales" for amounts that shouldn\'t change with servings.',
    'edit.addIngredient': '+ Add ingredient',
    'edit.steps': 'Steps',
    'edit.addStep': '+ Add step',
    'edit.save': 'Save recipe',
    'edit.saveChanges': 'Save changes',
    'edit.amount': 'Amount',
    'edit.unit': 'Unit',
    'edit.ingredient': 'Ingredient',
    'edit.note': 'Note (optional)',
    'edit.scales': ' Scales',
    'edit.amountLabel': ({ i }) => `Amount, ingredient ${i}`,
    'edit.unitLabel': ({ i }) => `Unit, ingredient ${i}`,
    'edit.ingredientLabel': ({ i }) => `Ingredient ${i}`,
    'edit.noteLabel': ({ i }) => `Note, ingredient ${i}`,
    'edit.stepLabel': ({ i }) => `Step ${i}`,
    'edit.moveUp': 'Move up',
    'edit.moveDown': 'Move down',
    'edit.remove': 'Remove',
    'edit.badAmount': ({ amount, name }) => `Amount "${amount}" for ${name} isn't a number (try 1,5 or 1/2)`,
    'edit.photoFailed': ({ n, error }) => `Recipe saved, but ${n} photo change${n > 1 ? 's' : ''} failed: ${error}`,
    'edit.uploading': 'Uploading photo…',
    'edit.uploadingN': ({ i, n }) => `Uploading photo ${i} of ${n}…`,
    'edit.draftDescription': 'Idea from "What can we cook?" — check amounts before saving.',
    'photos.preparing': 'Preparing photo…',
    'photos.preparingN': ({ i, n }) => `Preparing photo ${i} of ${n}…`,
    'photos.added': ({ n }) => `${n} added. They're uploaded when you save.`,
    'photos.failed': ({ n }) => `${n} couldn't be read.`,
    'photos.limit': ({ n }) => `Only ${n} photos per recipe.`,
    'photos.alt': ({ i }) => `Photo ${i}`,
    'photos.altCover': ({ i }) => `Photo ${i} (cover)`,
    'photos.cover': 'Cover',
    'photos.makeCover': ({ i }) => `Make photo ${i} the cover`,
    'photos.remove': ({ i }) => `Remove photo ${i}`,
    'photos.addMore': 'Add more photos',
    'photos.take': 'Take or choose photos',
    'photos.coverHint': 'Tap ★ to choose the cover photo shown in the recipe list.',
    'photos.unreadable': "Couldn't read this photo. Try taking it again or choose a JPEG.",
    'photos.unprocessable': "Couldn't process this photo on this phone.",
    'deleted.title': 'Recently deleted',
    'deleted.hint': 'Deleted recipes are kept here, with their photos, until you restore them.',
    'deleted.empty': 'Nothing here. Deleted recipes show up here so they can be restored.',
    'deleted.restore': 'Restore',
    'deleted.restored': ({ title }) => `"${title}" restored.`,
    'deleted.by': ({ name }) => `by ${name}`,
    'deleted.at': ({ date }) => `deleted ${date}`,
    'cook.title': 'What can we cook?',
    'cook.have': 'What do you have?',
    'cook.placeholder': 'e.g. eggs, milk, potatoes',
    'cook.inputLabel': 'Add an ingredient you have',
    'cook.add': 'Add',
    'cook.chipsLabel': 'Ingredients you have',
    'cook.removeChip': ({ name }) => `Remove ${name}`,
    'cook.basics': " Don't count basics (salt, pepper, oil, water, sugar)",
    'cook.clearAll': 'Clear all',
    'cook.canMake': 'You can make',
    'cook.startHint': 'Add what you have at home, and recipes you can make will show up here.',
    'cook.loadingRecipes': 'Loading recipes…',
    'cook.noneUse': 'None of your recipes use these yet.',
    'cook.missing': 'Missing: ',
    'cook.everything': 'You have everything!',
    'cook.matchLabel': ({ have, total }) => `${have} of ${total} ingredients`,
    'cook.shoppingList': 'Shopping list',
    'cook.pickLabel': ({ title }) => `Add missing ingredients of ${title} to the shopping list`,
    'cook.pickHint': 'Tick "Shopping list" on recipes to copy what you need to buy.',
    'cook.copy': ({ items, recipes }) => `📋 Copy ${items} missing ingredient${items === 1 ? '' : 's'} (${recipes} recipe${recipes === 1 ? '' : 's'})`,
    'cook.copied': ({ n }) => `Copied ${n} item${n === 1 ? '' : 's'}. In a Google Keep checklist, long-press → Paste (not the keyboard's paste button).`,
    'cook.copyFailed': "Couldn't copy on this phone. Long-press to copy the list below.",
    'cook.aiIntro': 'Want more ideas? AI can rank your recipes and suggest new dishes from what you have.',
    'cook.askAi': '✨ Ask AI for ideas',
    'cook.addFirst': 'Add a few ingredients first.',
    'cook.thinking': 'Thinking…',
    'cook.fromBook': 'From your recipe book',
    'cook.newIdeas': 'New ideas',
    'cook.uses': 'Uses: ',
    'cook.saveIdea': 'Save as new recipe',
    'cook.noIdeas': 'No ideas this time. Try adding more ingredients.',
    'cook.remaining': ({ n }) => `${n} AI requests left today.`,
    'cook.worksWithoutAi': 'The matches above work without AI.'
  }
};

void plural; // reserved for future plural forms

export function t(key, params = {}) {
  const value = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  return typeof value === 'function' ? value(params) : value;
}

/** For tests: every key must exist in both languages. */
export const _strings = STRINGS;

// ---- Units and numbers ----

// The same unit in both languages. Stored recipes keep what was typed; only the display changes.
const UNIT_PAIRS = [
  ['tsp', 'tl'], ['tbsp', 'rkl'], ['pcs', 'kpl'], ['cup', 'kuppi'], ['pinch', 'ripaus'],
  ['can', 'tölkki'], ['clove', 'kynsi'], ['slice', 'viipale']
];
const TO_FI = new Map(UNIT_PAIRS);
const TO_EN = new Map(UNIT_PAIRS.map(([en, fi]) => [fi, en]));

/** Unit shown in the current language: "tsp" → "tl" in Finnish, "rkl" → "tbsp" in English. */
export function displayUnit(unit) {
  if (!unit) return unit;
  const key = String(unit).trim().toLowerCase();
  if (lang === 'fi') return TO_FI.get(key) ?? unit;
  return TO_EN.get(key) ?? unit;
}

/** Units offered in the form, in the current language. */
export function unitChoices() {
  return lang === 'fi'
    ? ['g', 'kg', 'ml', 'dl', 'l', 'tl', 'rkl', 'kpl', 'kuppi', 'ripaus', 'tölkki', 'kynsi', 'viipale', 'prk', 'pss']
    : ['g', 'kg', 'ml', 'dl', 'l', 'tsp', 'tbsp', 'cup', 'pcs', 'pinch', 'can', 'clove', 'slice'];
}

/** Category suggestions in the current language. */
export function categoryChoices() {
  return lang === 'fi'
    ? ['Pääruoka', 'Keitto', 'Salaatti', 'Lisäke', 'Leivonta', 'Jälkiruoka', 'Aamupala', 'Välipala', 'Juoma']
    : ['Main', 'Soup', 'Salad', 'Side', 'Baking', 'Dessert', 'Breakfast', 'Snack', 'Drink'];
}

/** Decimal comma in Finnish: "1.5" → "1,5" (fractions like "1 ½" are left as they are). */
export function localNumber(text) {
  return lang === 'fi' ? String(text).replace(/(\d)\.(\d)/g, '$1,$2') : String(text);
}

export function localDate(value) {
  return new Date(value).toLocaleDateString(lang === 'fi' ? 'fi-FI' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
