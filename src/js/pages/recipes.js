// Recipe list with search and category filter. Shows the copy saved on this phone
// instantly, then refreshes quietly. Filtering happens on the phone, so it's instant.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, keys } from '../cache.js';
import { photoUrl } from '../photo.js';
import { canEdit } from '../session.js';
import { filterRecipes, categoriesOf, isToTry } from '../search.js';
import { canInstall, onInstallAvailability, promptInstall, isInstalled } from '../pwa.js';
import { t, currentLang } from '../i18n.js';
import { termLabel } from '../terms.js';

export function minutesLabel(recipe) {
  const total = (recipe.PrepMinutes || 0) + (recipe.CookMinutes || 0);
  return total ? t('common.min', { n: total }) : null;
}

// Kept while you move between pages, so "back" returns to the same search.
const filters = { query: '', category: '', toTryOnly: false };

function recipeCard(recipe) {
  const meta = [minutesLabel(recipe), recipe.Category && termLabel(recipe.Category, currentLang())].filter(Boolean).join(' · ');
  return el('li', { class: 'recipe-card' },
    el('a', { href: `#/recipes/${recipe.RecipeId}` },
      recipe.HasPhoto
        ? el('img', { class: 'card-photo', src: photoUrl(recipe.RecipeId, recipe.PhotoUpdatedAt), alt: '', loading: 'lazy', decoding: 'async' })
        : el('div', { class: 'card-photo card-photo-empty', 'aria-hidden': 'true' }),
      el('div', { class: 'card-body' },
        el('h3', {}, recipe.Title),
        (meta || isToTry(recipe)) && el('p', { class: 'muted' },
          isToTry(recipe) && el('span', { class: 'to-try-badge' }, t('badge.toTry')),
          isToTry(recipe) && meta && ' ',
          meta)
      )
    )
  );
}

/** "Install app" button (Android Chrome); a hint for other browsers; nothing once installed. */
function installBox() {
  if (isInstalled()) return null;
  const button = el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => promptInstall() }, t('list.install'));
  const box = el('div', { class: 'install-box' }, button);
  const sync = (available) => { box.hidden = !available; };
  sync(canInstall());
  onInstallAvailability(sync);
  return box;
}

/**
 * Builds the page once (so typing in the search box is never interrupted)
 * and returns update(recipes) for when data arrives.
 */
function buildPage(container) {
  let recipes = [];
  const status = el('span', { class: 'muted small', 'aria-live': 'polite' });
  const search = el('input', {
    id: 'recipe-search', type: 'search', placeholder: t('list.searchPlaceholder'),
    autocomplete: 'off', enterkeyhint: 'search', 'aria-label': t('list.searchLabel'), value: filters.query
  });
  // Row with "+ Add recipe" (left) and the To try chip (right); category chips get their own row below.
  const topRow = el('div', { class: 'chips-top' });
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': t('list.filterLabel') });
  const count = el('p', { class: 'muted small result-count', 'aria-live': 'polite' });
  const results = el('div');
  const controls = el('div', { class: 'list-controls' }, search, topRow, chips, count);

  function drawChips() {
    const cats = categoriesOf(recipes);
    if (filters.category && !cats.includes(filters.category)) filters.category = '';
    const anyToTry = recipes.some(isToTry);
    if (!anyToTry) filters.toTryOnly = false;
    const toTryChip = anyToTry && el('button', {
      type: 'button', class: 'chip chip-to-try', 'aria-pressed': String(filters.toTryOnly),
      onclick: () => { filters.toTryOnly = !filters.toTryOnly; drawChips(); drawResults(); }
    }, t('list.toTry'));
    const chip = (label, value) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(filters.category === value),
      onclick: () => { filters.category = filters.category === value && value ? '' : value; drawChips(); drawResults(); }
    }, label);
    // "+ Add recipe" leads the row (editors), before the To try chip.
    const addChip = canEdit() && el('a', { class: 'chip chip-add', href: '#/recipes/new' }, t('list.add'));
    render(topRow, addChip, toTryChip);
    topRow.hidden = !addChip && !toTryChip;
    render(chips, ...(cats.length > 1 ? [chip(t('list.all'), ''), ...cats.map((c) => chip(termLabel(c, currentLang()), c))] : []));
  }

  function drawResults() {
    if (!recipes.length) {
      controls.hidden = true;
      render(results, el('section', { class: 'card empty' },
        el('h2', {}, t('list.emptyTitle')),
        el('p', {}, canEdit() ? t('list.emptyEditor') : t('list.emptyViewer')),
        // the chip row (with "+ Add recipe") is hidden while the list is empty
        canEdit() && el('a', { class: 'btn btn-primary', href: '#/recipes/new' }, t('list.add'))
      ));
      return;
    }
    controls.hidden = false;
    const shown = filterRecipes(recipes, filters);
    const filtering = Boolean(filters.query.trim() || filters.category || filters.toTryOnly);
    count.textContent = filtering ? t('list.count', { shown: shown.length, total: recipes.length }) : '';
    if (!shown.length) {
      render(results, el('section', { class: 'card empty' },
        el('h2', {}, t('list.nothingTitle')),
        el('p', {}, t('list.nothingText'),
          el('button', { type: 'button', class: 'link-button', onclick: () => {
            filters.query = ''; filters.category = ''; filters.toTryOnly = false; search.value = ''; drawChips(); drawResults();
          } }, t('list.clear')), '.')
      ));
      return;
    }
    render(results, el('ul', { class: 'recipe-grid' }, shown.map(recipeCard)));
  }

  search.addEventListener('input', () => { filters.query = search.value; drawResults(); });

  render(container,
    el('div', { class: 'page-actions' },
      el('a', { class: 'btn btn-quiet', href: '#/cook' }, t('list.cook')),
      el('a', { class: 'btn btn-quiet plan-link', href: '#/plan' }, t('list.plan')),
      status
    ),
    controls,
    results,
    installBox(),
    canEdit() && el('p', { class: 'list-footer' },
      el('a', { href: '#/ingredients' }, t('list.ingredientsLink')), ' · ',
      el('a', { href: '#/deleted' }, t('list.deletedLink')))
  );

  return {
    update(list, { updating = false, error = '' } = {}) {
      recipes = list;
      status.textContent = updating ? t('common.updating') : '';
      status.classList.toggle('error', Boolean(error));
      if (error) status.textContent = t('common.savedCopy', { error });
      drawChips();
      drawResults();
    }
  };
}

export async function recipesPage({ container, isActive }) {
  const cached = readCache(keys.list);
  let page = null;
  if (cached) {
    page = buildPage(container);
    page.update(cached, { updating: true });
  } else {
    render(container, el('p', { class: 'status' }, t('cook.loadingRecipes')));
  }

  try {
    const { recipes } = await api('recipes', { quiet: Boolean(cached) });
    writeCache(keys.list, recipes);
    if (!isActive()) return;
    if (!page) page = buildPage(container);
    page.update(recipes);
  } catch (err) {
    if (err.status === 401 || !isActive()) return;
    if (page) page.update(cached, { error: err.message });
    else render(container, el('p', { class: 'status error' }, err.message));
  }
}
