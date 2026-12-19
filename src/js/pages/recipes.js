// Recipe list. Shows the copy saved on this phone instantly, then refreshes quietly.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, keys } from '../cache.js';
import { photoUrl } from '../photo.js';
import { canEdit } from '../session.js';

export function minutesLabel(recipe) {
  const total = (recipe.PrepMinutes || 0) + (recipe.CookMinutes || 0);
  return total ? `${total} min` : null;
}

function recipeCard(recipe) {
  const meta = [minutesLabel(recipe), recipe.Category].filter(Boolean).join(' · ');
  return el('li', { class: 'recipe-card' },
    el('a', { href: `#/recipes/${recipe.RecipeId}` },
      recipe.HasPhoto
        ? el('img', { class: 'card-photo', src: photoUrl(recipe.RecipeId, recipe.PhotoUpdatedAt), alt: '', loading: 'lazy', decoding: 'async' })
        : el('div', { class: 'card-photo card-photo-empty', 'aria-hidden': 'true' }),
      el('div', { class: 'card-body' },
        el('h3', {}, recipe.Title),
        meta && el('p', { class: 'muted' }, meta)
      )
    )
  );
}

function view(recipes, { updating = false } = {}) {
  const header = el('div', { class: 'page-actions' },
    canEdit() && el('a', { class: 'btn btn-primary', href: '#/recipes/new' }, '+ Add recipe'),
    updating && el('span', { class: 'muted small', 'aria-live': 'polite' }, 'Updating…')
  );
  const footer = canEdit() && el('p', { class: 'list-footer' }, el('a', { href: '#/deleted' }, 'Recently deleted'));
  if (!recipes.length) {
    return [header, el('section', { class: 'card empty' },
      el('h2', {}, 'No recipes yet'),
      el('p', {}, canEdit() ? 'Add the first one!' : 'Nothing has been added yet.')
    ), footer];
  }
  return [header, el('ul', { class: 'recipe-grid' }, recipes.map(recipeCard)), footer];
}

export async function recipesPage({ container, isActive }) {
  const cached = readCache(keys.list);
  if (cached) render(container, ...view(cached, { updating: true }));
  else render(container, el('p', { class: 'status' }, 'Loading recipes…'));

  try {
    const { recipes } = await api('recipes', { quiet: Boolean(cached) });
    writeCache(keys.list, recipes);
    if (isActive()) render(container, ...view(recipes));
  } catch (err) {
    if (err.status === 401 || !isActive()) return;
    if (cached) {
      render(container, ...view(cached), el('p', { class: 'status error' }, `Showing the saved copy. ${err.message}`));
    } else {
      render(container, el('p', { class: 'status error' }, err.message));
    }
  }
}
