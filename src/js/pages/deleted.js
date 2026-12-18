// "Recently deleted": recipes that were deleted (hidden), with a Restore button each.
// Always loaded fresh from the server (not cached on the phone).
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { removeCache, keys } from '../cache.js';
import { toast } from '../toast.js';

function dateLabel(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export async function deletedPage({ container, isActive }) {
  render(container, el('p', { class: 'status' }, 'Loading…'));
  let recipes;
  try {
    ({ recipes } = await api('deleted-recipes'));
  } catch (err) {
    if (err.status === 401 || !isActive()) return;
    render(container, el('p', { class: 'status error' }, err.message), el('p', {}, el('a', { href: '#/' }, '← All recipes')));
    return;
  }
  if (!isActive()) return;

  const list = el('ul', { class: 'deleted-list' });
  const draw = () => {
    if (!recipes.length) {
      render(list, el('li', { class: 'muted' }, 'Nothing here. Deleted recipes show up here so they can be restored.'));
      return;
    }
    render(list, ...recipes.map((r) => {
      const restore = el('button', { type: 'button', class: 'btn btn-primary btn-compact' }, 'Restore');
      restore.addEventListener('click', async () => {
        restore.disabled = true;
        try {
          await api(`recipes/${r.RecipeId}/unhide`, { method: 'POST' });
          removeCache(keys.list);
          removeCache(keys.recipe(r.RecipeId));
          recipes = recipes.filter((x) => x.RecipeId !== r.RecipeId);
          draw();
          toast(`"${r.Title}" restored.`, { actionLabel: 'Open', onAction: () => { location.hash = `#/recipes/${r.RecipeId}`; } });
        } catch (err) {
          restore.disabled = false;
          if (err.status !== 401) toast(err.message);
        }
      });
      const meta = [r.Category, r.AddedBy && `by ${r.AddedBy}`, r.DeletedAt && `deleted ${dateLabel(r.DeletedAt)}`]
        .filter(Boolean).join(' · ');
      return el('li', { class: 'deleted-item' },
        el('div', {}, el('strong', {}, r.Title), meta && el('p', { class: 'muted small' }, meta)),
        restore
      );
    }));
  };
  draw();

  render(container, el('section', { class: 'card' },
    el('p', { class: 'back' }, el('a', { href: '#/' }, '← All recipes')),
    el('h2', {}, 'Recently deleted'),
    el('p', { class: 'muted small' }, 'Deleted recipes are kept here, with their photos, until you restore them.'),
    list
  ));
}
