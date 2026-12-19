// "Recently deleted": recipes that were deleted (hidden), with a Restore button each.
// Always loaded fresh from the server (not cached on the phone).
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { removeCache, keys } from '../cache.js';
import { toast } from '../toast.js';
import { t, localDate, currentLang } from '../i18n.js';
import { termLabel } from '../terms.js';

function dateLabel(value) {
  if (!value) return '';
  return localDate(value);
}

export async function deletedPage({ container, isActive }) {
  render(container, el('p', { class: 'status' }, t('common.loading')));
  let recipes;
  try {
    ({ recipes } = await api('deleted-recipes'));
  } catch (err) {
    if (err.status === 401 || !isActive()) return;
    render(container, el('p', { class: 'status error' }, err.message), el('p', {}, el('a', { href: '#/' }, t('nav.allRecipes'))));
    return;
  }
  if (!isActive()) return;

  const list = el('ul', { class: 'deleted-list' });
  const draw = () => {
    if (!recipes.length) {
      render(list, el('li', { class: 'muted' }, t('deleted.empty')));
      return;
    }
    render(list, ...recipes.map((r) => {
      const restore = el('button', { type: 'button', class: 'btn btn-primary btn-compact' }, t('deleted.restore'));
      restore.addEventListener('click', async () => {
        restore.disabled = true;
        try {
          await api(`recipes/${r.RecipeId}/unhide`, { method: 'POST' });
          removeCache(keys.list);
          removeCache(keys.recipe(r.RecipeId));
          recipes = recipes.filter((x) => x.RecipeId !== r.RecipeId);
          draw();
          toast(t('deleted.restored', { title: r.Title }), { actionLabel: t('common.open'), onAction: () => { location.hash = `#/recipes/${r.RecipeId}`; } });
        } catch (err) {
          restore.disabled = false;
          if (err.status !== 401) toast(err.message);
        }
      });
      const meta = [r.Category && termLabel(r.Category, currentLang()), r.AddedBy && t('deleted.by', { name: r.AddedBy }), r.DeletedAt && t('deleted.at', { date: dateLabel(r.DeletedAt) })]
        .filter(Boolean).join(' · ');
      return el('li', { class: 'deleted-item' },
        el('div', {}, el('strong', {}, r.Title), meta && el('p', { class: 'muted small' }, meta)),
        restore
      );
    }));
  };
  draw();

  render(container, el('section', { class: 'card' },
    el('p', { class: 'back' }, el('a', { href: '#/' }, t('nav.allRecipes'))),
    el('h2', {}, t('deleted.title')),
    el('p', { class: 'muted small' }, t('deleted.hint')),
    list
  ));
}
