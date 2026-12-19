// Single recipe view with servings scaler and cooking mode.
// Saved copy first, quiet refresh second; the scaler/cooking state survives the refresh.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, removeCache, keys } from '../cache.js';
import { formatQuantity, parseQuantity } from '../quantity.js';
import { scaledAmountText } from '../scaling.js';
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
    toast('Marked as cooked ✓');
  } catch (err) {
    button.disabled = false;
    if (err.status !== 401) toast(err.message);
  }
}

async function deleteRecipe(id) {
  if (!confirm('Delete this recipe? You can restore it later from "Recently deleted".')) return;
  try {
    await api(`recipes/${id}/hide`, { method: 'POST' });
    removeCache(keys.recipe(id));
    removeCache(keys.list);
    location.hash = '#/';
    toast('Recipe deleted.', {
      actionLabel: 'Undo',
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
    const amount = scaledAmountText(ing, r.BaseServings, state.servings);
    return tickable([
      amount && el('span', { class: 'amount' }, amount), amount && ' ',
      el('span', {}, ing.Name),
      ing.Note && el('span', { class: 'muted' }, `, ${ing.Note}`)
    ], `i${i}`, state);
  });
}

function servingsControl(r, state, onChange) {
  const input = el('input', {
    // type="text" + decimal keypad: number fields reject "1,5" on some phones.
    id: 'servings', type: 'text', inputmode: 'decimal', autocomplete: 'off',
    value: formatQuantity(state.servings), class: 'servings-input'
  });
  const set = (value) => {
    const n = Math.min(MAX_SERVINGS, Math.max(0.5, Math.round(value * 2) / 2));
    if (!Number.isFinite(n)) return;
    state.servings = n;
    input.value = formatQuantity(n);
    onChange();
  };
  input.addEventListener('change', () => {
    const n = parseQuantity(input.value);
    if (n > 0) set(n); else input.value = formatQuantity(state.servings);
  });
  const step = (delta) => set(state.servings >= 1 || delta > 0 ? Math.floor(state.servings) + delta : 0.5);

  const reset = el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => set(Number(r.BaseServings)) }, 'Reset');
  const box = el('div', { class: 'servings' },
    el('label', { for: 'servings' }, 'Servings'),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': 'Fewer servings',
      onclick: () => step(-1) }, '−'),
    input,
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': 'More servings',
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
    return el('button', { type: 'button', class: 'photo-button', 'aria-label': `Open photo of ${r.Title}`, onclick: () => open(0) },
      el('img', { class: 'recipe-photo', src: urls[0], alt: r.Title, loading: 'lazy', decoding: 'async' }));
  }
  return el('div', { class: 'gallery-wrap' },
    el('ul', { class: 'gallery', 'aria-label': `Photos of ${r.Title}` }, urls.map((url, i) =>
      el('li', {},
        el('button', { type: 'button', class: 'photo-button', 'aria-label': `Open photo ${i + 1} of ${urls.length}`, onclick: () => open(i) },
          el('img', { class: 'gallery-photo', src: url, alt: `${r.Title}, photo ${i + 1}`, loading: 'lazy', decoding: 'async' }))
      ))),
    el('p', { class: 'muted small gallery-hint' }, `${urls.length} photos · swipe to see more, tap to enlarge`)
  );
}

function view(r, state, { updating = false } = {}) {
  const meta = [
    minutesLabel(r),
    r.Category,
    r.AddedBy && `Added by ${r.AddedBy}`
  ].filter(Boolean).join(' · ');

  const ingredientsList = el('ul', { class: 'ingredients' });
  const renderIngredients = () => render(ingredientsList, ...ingredientItems(r, state));
  renderIngredients();

  const { box: servingsBox, syncReset } = servingsControl(r, state, () => { renderIngredients(); syncReset(); });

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
  }, state.cooking ? 'Stop cooking' : 'Cooking mode');

  // Native append() would print false/null as text, so drop empty parts first.
  const parts = [
    el('p', { class: 'back' }, el('a', { href: '#/' }, '← All recipes'),
      updating && el('span', { class: 'muted small' }, ' Updating…')),
    isToTry(r) && el('p', { class: 'to-try-line' },
      el('span', { class: 'to-try-badge' }, 'To try'),
      el('span', { class: 'muted small' }, ' New recipe — not cooked yet'),
      canEdit() && el('button', { type: 'button', class: 'btn btn-primary btn-compact mark-cooked',
        onclick: (e) => markCooked(r, e.currentTarget) }, '✓ We cooked it')),
    el('h2', {}, r.Title),
    meta && el('p', { class: 'muted' }, meta),
    r.Description && el('p', {}, r.Description),
    el('div', { class: 'recipe-tools' }, servingsBox, cookButton),
    state.cooking && el('p', { class: 'muted small' },
      'Tap ingredients and steps to tick them off.',
      wakeLockSupported() ? ' The screen stays on.' : ''),
    el('h3', {}, 'Ingredients'),
    ingredientsList,
    photoGallery(r),
    stepsList && el('h3', {}, 'Steps'),
    stepsList,
    r.Tags && el('p', { class: 'muted small' }, `Tags: ${r.Tags}`),
    !state.cooking && canEdit() && el('div', { class: 'page-actions' },
      el('a', { class: 'btn btn-primary', href: `#/recipes/${r.RecipeId}/edit` }, 'Edit'),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => deleteRecipe(r.RecipeId) }, 'Delete')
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
    render(container, el('p', { class: 'status' }, 'Loading recipe…'));
  }

  try {
    const { recipe } = await api(`recipes/${id}`, { quiet: Boolean(cached) });
    writeCache(keys.recipe(id), recipe);
    if (!isActive()) return;
    if (recipe.IsHidden) {
      render(container, el('section', { class: 'card' },
        el('h2', {}, 'This recipe is deleted'),
        el('p', { class: 'muted' }, 'It is kept in Recently deleted until you restore it.'),
        canEdit() && el('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
          await api(`recipes/${id}/unhide`, { method: 'POST' });
          removeCache(keys.list);
          recipePage({ container, isActive, id });
        } }, 'Restore it')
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
      render(container, view(cached, state), el('p', { class: 'status error' }, `Showing the saved copy. ${err.message}`));
    } else {
      render(container, el('p', { class: 'status error' }, err.message), el('p', {}, el('a', { href: '#/' }, '← All recipes')));
    }
  }
}
