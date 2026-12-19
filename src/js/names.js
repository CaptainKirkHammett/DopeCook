// Ingredient names in two languages. Recipes keep the name as it was typed; the shared
// catalog (dbo.Ingredients) knows its Finnish and English names.
// Works with both shapes: recipe detail rows { Name, NameLang, CatalogFi, CatalogEn }
// and list rows { n, l, fi, en }.
import { currentLang } from './i18n.js';

const fields = (ing) => ({
  typed: String(ing?.Name ?? ing?.n ?? '').trim(),
  lang: ing?.NameLang ?? ing?.l ?? null,
  fi: ing?.CatalogFi ?? ing?.fi ?? null,
  en: ing?.CatalogEn ?? ing?.en ?? null
});

/** The name to show: as typed, unless it was typed in the other language and the catalog has this language's name. */
export function ingredientLabel(ing, lang = currentLang()) {
  const f = fields(ing);
  const here = lang === 'en' ? f.en : f.fi;
  if (!f.lang || f.lang === lang || !here) return f.typed;
  return here;
}

/** All names an ingredient goes by (typed + catalog), without duplicates. */
export function ingredientAliases(ing) {
  const f = fields(ing);
  return [...new Set([f.typed, f.fi, f.en].map((s) => String(s ?? '').trim()).filter(Boolean))];
}

/** A catalog row's name in this language (falls back to the other one, or the old Name). */
export function catalogName(row, lang = currentLang()) {
  const here = lang === 'en' ? row?.NameEn : row?.NameFi;
  const other = lang === 'en' ? row?.NameFi : row?.NameEn;
  return String(here || other || row?.Name || '').trim();
}

/** A catalog row's name in the other language, if it has one that differs. */
export function catalogOtherName(row, lang = currentLang()) {
  const other = String((lang === 'en' ? row?.NameFi : row?.NameEn) ?? '').trim();
  return other && other !== catalogName(row, lang) ? other : '';
}
