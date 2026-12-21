// Single recipe view with servings scaler and cooking mode.
// Saved copy first, quiet refresh second; the scaler/cooking state survives the refresh.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, removeCache, keys } from '../cache.js';
import { formatQuantity, parseQuantity } from '../quantity.js';
import { scaleQuantity, formatAmount } from '../scaling.js';
import { t, displayUnit, localNumber, currentLang } from '../i18n.js';
import { termLabel } from '../terms.js';
import { ingredientLabel } from '../names.js';
import { keepScreenOn, releaseScreen, wakeLockSupported } from '../wakelock.js';
import { toast } from '../toast.js';
import { photoUrl, photoItemUrl } from '../photo.js';
import { openLightbox } from '../lightbox.js';
import { canEdit } from '../session.js';
import { isToTry } from '../search.js';
import { minutesLabel } from './recipes.js';

const MAX_SERVINGS = 200;

async function markCooked(r, button) {
  button.disabled = true;
  try {
    await api(`recipes/${r.RecipeId}/tried`, { method: 'POST', body: { tried: true } });
    r.Tried = true;
    writeCache(keys.recipe(r.RecipeId), r);
    removeCache(keys.list);
    button.closest('.to-try-line')?.remove();
    toast(t('recipe.markedCooked'));
  } catch (err) {
    button.disabled = false;
    if (err.status !== 401) toast(err.message);
  }
}

async function deleteRecipe(id) {
  if (!confirm(t('recipe.deleteConfirm'))) return;
  try {
    await api(`recipes/${id}/hide`, { method: 'POST' });
    removeCache(keys.recipe(id));
    removeCache(keys.list);
    location.hash = '#/';
    toast(t('recipe.deleted'), {
      actionLabel: t('common.undo'),
      onAction: async () => {
        await api(`recipes/${id}/unhide`, { method: 'POST' });
        removeCache(keys.list);
        location.hash = `#/recipes/${id}`;
      }
    });
  } catch (err) {
    if (err.status !== 401) toast(err.message);
  }
}

/** A list item that can be ticked off by tapping (or Space/Enter) in cooking mode. */
function tickable(content, key, state) {
  const li = el('li', {}, ...content);
  const sync = () => {
    const done = state.done.has(key);
    li.classList.toggle('done', done);
    if (state.cooking) {
      li.setAttribute('role', 'checkbox');
      li.setAttribute('aria-checked', String(done));
      li.tabIndex = 0;
    } else {
      li.removeAttribute('role');
      li.removeAttribute('aria-checked');
      li.removeAttribute('tabindex');
    }
  };
  const toggle = () => {
    if (!state.cooking) return;
    if (state.done.has(key)) state.done.delete(key); else state.done.add(key);
    sync();
  };
  li.addEventListener('click', toggle);
  li.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }
  });
  sync();
  return li;
}

function ingredientItems(r, state) {
  return r.ingredients.map((ing, i) => {
    // Scaled, rounded amount with the unit and decimal comma of the current language.
    const scaled = scaleQuantity(ing.Quantity, { baseServings: r.BaseServings, servings: state.servings, scales: ing.Scales });
    const amount = [localNumber(formatAmount(scaled, ing.Unit)), displayUnit(ing.Unit)].filter(Boolean).join(' ');
    return tickable([
      amount && el('span', { class: 'amount' }, amount), amount && ' ',
      el('span', {}, ingredientLabel(ing)),
      ing.Note && el('span', { class: 'muted' }, `, ${ing.Note}`)
    ], `i${i}`, state);
  });
}

function servingsControl(r, state, onChange) {
  const input = el('input', {
    // type="text" + decimal keypad: number fields reject "1,5" on some phones.
    id: 'servings', type: 'text', inputmode: 'decimal', autocomplete: 'off',
    value: localNumber(formatQuantity(state.servings)), class: 'servings-input'
  });
  const set = (value) => {
    const n = Math.min(MAX_SERVINGS, Math.max(0.5, Math.round(value * 2) / 2));
    if (!Number.isFinite(n)) return;
    state.servings = n;
    input.value = localNumber(formatQuantity(n));
    onChange();
  };
  input.addEventListener('change', () => {
    const n = parseQuantity(input.value);
    if (n > 0) set(n); else input.value = localNumber(formatQuantity(state.servings));
  });
  const step = (delta) => set(state.servings >= 1 || delta > 0 ? Math.floor(state.servings) + delta : 0.5);

  const reset = el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => set(Number(r.BaseServings)) }, t('recipe.reset'));
  const box = el('div', { class: 'servings' },
    el('label', { for: 'servings' }, t('recipe.servings')),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': t('recipe.fewer'),
      onclick: () => step(-1) }, '−'),
    input,
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': t('recipe.more'),
      onclick: () => step(1) }, '+'),
    reset
  );
  const syncReset = () => { reset.hidden = state.servings === Number(r.BaseServings); };
  syncReset();
  return { box, syncReset };
}

/** Photo URLs for a recipe, cover first. Older saved copies only know about the cover. */
function recipePhotoUrls(r) {
  if (Array.isArray(r.photos) && r.photos.length) return r.photos.map((p) => photoItemUrl(p.PhotoId));
  return r.HasPhoto ? [photoUrl(r.RecipeId, r.PhotoUpdatedAt)] : [];
}

function photoGallery(r) {
  const urls = recipePhotoUrls(r);
  if (!urls.length) return null;
  const open = (i) => openLightbox(urls, i, r.Title);
  if (urls.length === 1) {
    return el('button', { type: 'button', class: 'photo-button', 'aria-label': t('recipe.openPhoto', { title: r.Title }), onclick: () => open(0) },
      el('img', { class: 'recipe-photo', src: urls[0], alt: r.Title, loading: 'lazy', decoding: 'async' }));
  }
  return el('div', { class: 'gallery-wrap' },
    el('ul', { class: 'gallery', 'aria-label': t('recipe.photosOf', { title: r.Title }) }, urls.map((url, i) =>
      el('li', {},
        el('button', { type: 'button', class: 'photo-button', 'aria-label': t('recipe.openPhotoN', { i: i + 1, n: urls.length }), onclick: () => open(i) },
          el('img', { class: 'gallery-photo', src: url, alt: t('recipe.photoAlt', { title: r.Title, i: i + 1 }), loading: 'lazy', decoding: 'async' }))
      ))),
    el('p', { class: 'muted small gallery-hint' }, t('recipe.galleryHint', { n: urls.length }))
  );
}

function view(r, state, { updating = false } = {}) {
  const meta = [
    minutesLabel(r),
    r.Category && termLabel(r.Category, currentLang()),
    r.AddedBy && t('recipe.addedBy', { name: r.AddedBy })
  ].filter(Boolean).join(' · ');

  const ingredientsList = el('ul', { class: 'ingredients' });
  const renderIngredients = () => render(ingredientsList, ...ingredientItems(r, state));
  renderIngredients();

  const { box: servingsBox, syncReset } = servingsControl(r, state, () => { renderIngredients(); syncReset(); });

  // Links (only real web addresses are shown): name, then the site's address in grey.
  const links = (Array.isArray(r.links) ? r.links : []).map((l) => {
    try {
      const u = new URL(l.url);
      return ['http:', 'https:'].includes(u.protocol) ? { url: u.href, title: l.title, host: u.hostname.replace(/^www\./, '') } : null;
    } catch { return null; }
  }).filter(Boolean);
  const stepsList = r.steps.length > 0
    ? el('ol', { class: 'steps' }, r.steps.map((s, i) => tickable([s], `s${i}`, state)))
    : null;

  const article = el('article', { class: `card recipe${state.cooking ? ' cooking' : ''}` });

  const cookButton = el('button', {
    type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(state.cooking),
    onclick: () => {
      state.cooking = !state.cooking;
      if (state.cooking) keepScreenOn(); else releaseScreen();
      // Re-render so tick-off behaviour and roles update.
      render(article.parentElement, view(r, state));
    }
  }, state.cooking ? t('recipe.stopCooking') : t('recipe.cookingMode'));

  // Native append() would print false/null as text, so drop empty parts first.
  const parts = [
    el('p', { class: 'back' }, el('a', { href: '#/' }, t('nav.allRecipes')),
      updating && el('span', { class: 'muted small' }, ` ${t('common.updating')}`)),
    isToTry(r) && el('p', { class: 'to-try-line' },
      el('span', { class: 'to-try-badge' }, t('badge.toTry')),
      el('span', { class: 'muted small' }, t('recipe.notCookedYet')),
      canEdit() && el('button', { type: 'button', class: 'btn btn-primary btn-compact mark-cooked',
        onclick: (e) => markCooked(r, e.currentTarget) }, t('recipe.weCookedIt'))),
    el('h2', {}, r.Title),
    meta && el('p', { class: 'muted' }, meta),
    r.Description && el('p', {}, r.Description),
    el('div', { class: 'recipe-tools' }, servingsBox, cookButton),
    state.cooking && el('p', { class: 'muted small' },
      t('recipe.cookingHint'),
      wakeLockSupported() ? t('recipe.screenOn') : ''),
    el('h3', {}, t('recipe.ingredients')),
    ingredientsList,
    photoGallery(r),
    stepsList && el('h3', {}, t('recipe.steps')),
    stepsList,
    links.length > 0 && el('h3', {}, t('recipe.links')),
    links.length > 0 && el('ul', { class: 'recipe-links' }, links.map((l) => el('li', {},
      el('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.title || l.host),
      l.title && el('span', { class: 'muted small' }, ` ${l.host}`)))),
    !state.cooking && canEdit() && el('div', { class: 'page-actions' },
      el('a', { class: 'btn btn-primary', href: `#/recipes/${r.RecipeId}/edit` }, t('recipe.edit')),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => deleteRecipe(r.RecipeId) }, t('recipe.delete'))
    )
  ];
  article.append(...parts.filter((p) => p !== false && p !== null && p !== undefined && p !== ''));
  return article;
}

export async function recipePage({ container, isActive, id }) {
  const cached = readCache(keys.recipe(id));
  let state = null;
  const newState = (r) => ({ servings: Number(r.BaseServings), cooking: false, done: new Set() });

  if (cached) {
    state = newState(cached);
    render(container, view(cached, state, { updating: true }));
  } else {
    render(container, el('p', { class: 'status' }, t('recipe.loading')));
  }

  try {
    const { recipe } = await api(`recipes/${id}`, { quiet: Boolean(cached) });
    writeCache(keys.recipe(id), recipe);
    if (!isActive()) return;
    if (recipe.IsHidden) {
      render(container, el('section', { class: 'card' },
        el('h2', {}, t('recipe.isDeleted')),
        el('p', { class: 'muted' }, t('recipe.isDeletedText')),
        canEdit() && el('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
          await api(`recipes/${id}/unhide`, { method: 'POST' });
          removeCache(keys.list);
          recipePage({ container, isActive, id });
        } }, t('recipe.restore'))
      ));
      return;
    }
    // Keep servings/cooking/ticks unless the recipe itself changed shape.
    const sameShape = cached
      && cached.ingredients.length === recipe.ingredients.length
      && cached.steps.length === recipe.steps.length
      && Number(cached.BaseServings) === Number(recipe.BaseServings);
    // (photos can differ freely; the view is always re-rendered with the fresh copy)
    if (!state || !sameShape) state = newState(recipe);
    render(container, view(recipe, state));
  } catch (err) {
    if (err.status === 401 || !isActive()) return;
    if (err.status === 404) removeCache(keys.recipe(id));
    if (cached && err.status !== 404) {
      render(container, view(cached, state), el('p', { class: 'status error' }, t('common.savedCopy', { error: err.message })));
    } else {
      render(container, el('p', { class: 'status error' }, err.message), el('p', {}, el('a', { href: '#/' }, t('nav.allRecipes'))));
    }
  }
}
