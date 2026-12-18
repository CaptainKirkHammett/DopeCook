// Single recipe view. Saved copy first, quiet refresh second.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, removeCache, keys } from '../cache.js';
import { formatQuantity } from '../quantity.js';
import { toast } from '../toast.js';
import { minutesLabel } from './recipes.js';

function ingredientLine(ing) {
  const amount = [formatQuantity(ing.Quantity), ing.Unit].filter(Boolean).join(' ');
  return el('li', {},
    amount && el('span', { class: 'amount' }, amount), amount && ' ',
    el('span', {}, ing.Name),
    ing.Note && el('span', { class: 'muted' }, `, ${ing.Note}`)
  );
}

async function hideRecipe(id) {
  if (!confirm('Hide this recipe? You can undo right after.')) return;
  try {
    await api(`recipes/${id}/hide`, { method: 'POST' });
    removeCache(keys.recipe(id));
    removeCache(keys.list);
    location.hash = '#/';
    toast('Recipe hidden.', {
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

function view(r, { updating = false } = {}) {
  const meta = [
    minutesLabel(r),
    r.Category,
    `${formatQuantity(r.BaseServings)} servings`,
    r.AddedBy && `Added by ${r.AddedBy}`
  ].filter(Boolean).join(' · ');

  return el('article', { class: 'card recipe' },
    el('p', { class: 'back' }, el('a', { href: '#/' }, '← All recipes'),
      updating && el('span', { class: 'muted small' }, ' Updating…')),
    el('h2', {}, r.Title),
    el('p', { class: 'muted' }, meta),
    r.Description && el('p', {}, r.Description),
    el('h3', {}, 'Ingredients'),
    el('ul', { class: 'ingredients' }, r.ingredients.map(ingredientLine)),
    r.steps.length > 0 && el('h3', {}, 'Steps'),
    r.steps.length > 0 && el('ol', { class: 'steps' }, r.steps.map((s) => el('li', {}, s))),
    r.Tags && el('p', { class: 'muted small' }, `Tags: ${r.Tags}`),
    el('div', { class: 'page-actions' },
      el('a', { class: 'btn btn-primary', href: `#/recipes/${r.RecipeId}/edit` }, 'Edit'),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => hideRecipe(r.RecipeId) }, 'Hide')
    )
  );
}

export async function recipePage({ container, isActive, id }) {
  const cached = readCache(keys.recipe(id));
  if (cached) render(container, view(cached, { updating: true }));
  else render(container, el('p', { class: 'status' }, 'Loading recipe…'));

  try {
    const { recipe } = await api(`recipes/${id}`, { quiet: Boolean(cached) });
    writeCache(keys.recipe(id), recipe);
    if (!isActive()) return;
    if (recipe.IsHidden) {
      render(container, el('section', { class: 'card' },
        el('h2', {}, 'This recipe is hidden'),
        el('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
          await api(`recipes/${id}/unhide`, { method: 'POST' });
          removeCache(keys.list);
          recipePage({ container, isActive, id });
        } }, 'Restore it')
      ));
      return;
    }
    render(container, view(recipe));
  } catch (err) {
    if (err.status === 401 || !isActive()) return;
    if (err.status === 404) removeCache(keys.recipe(id));
    if (cached && err.status !== 404) {
      render(container, view(cached), el('p', { class: 'status error' }, `Showing the saved copy. ${err.message}`));
    } else {
      render(container, el('p', { class: 'status error' }, err.message), el('p', {}, el('a', { href: '#/' }, '← All recipes')));
    }
  }
}
