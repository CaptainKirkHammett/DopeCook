// #/ingredients — the shared Finnish/English ingredient catalog (editors only).
// Fix names, fill in the missing language (by hand or with AI), and merge duplicates.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { removeCache, clearRecipeCache, keys } from '../cache.js';
import { toast } from '../toast.js';
import { isAiEnabled } from '../session.js';
import { normalize } from '../search.js';
import { t, currentLang } from '../i18n.js';

const needsTranslation = (row) => !row.NameFi || !row.NameEn;
const both = (row) => [row.NameFi, row.NameEn].filter(Boolean).join(' / ');

/** Pure: filter the catalog by search text and "needs translation". */
export function filterCatalog(rows, { query = '', missingOnly = false } = {}) {
  const q = normalize(query.trim());
  return rows.filter((r) => (!missingOnly || needsTranslation(r))
    && (!q || normalize(both(r)).includes(q)));
}

/** Recipes show catalog names, so saved copies on this phone are out of date after a change. */
function forgetCopies() {
  removeCache(keys.ingredients);
  clearRecipeCache();
}

export async function ingredientsPage({ container, isActive }) {
  render(container, el('p', { class: 'status' }, t('common.loading')));
  let rows = [];
  let notLinked = 0;
  let fixable = 0;
  const filters = { query: '', missingOnly: false };

  const tools = el('div', { class: 'catalog-tools' });
  const search = el('input', {
    type: 'search', class: 'search', placeholder: t('ingredients.search'), 'aria-label': t('ingredients.search')
  });
  const chips = el('div', { class: 'chips', role: 'group' });
  const count = el('p', { class: 'muted small' });
  const list = el('ul', { class: 'catalog-list' });
  const intoList = el('datalist', { id: 'catalog-all' });

  async function load() {
    const res = await api('catalog');
    rows = Array.isArray(res?.ingredients) ? res.ingredients : [];
    notLinked = Number(res?.notLinked) || 0;
    fixable = Number(res?.fixable) || 0;
  }

  async function reload() {
    try { await load(); } catch (err) { if (err.status !== 401) toast(err.message); return; }
    if (isActive()) drawAll();
  }

  function drawTools() {
    const missing = rows.filter(needsTranslation).length;
    const linkButton = notLinked > 0 && el('button', { type: 'button', class: 'btn btn-quiet', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const { linked } = await api('catalog/link-all', { method: 'POST', body: { lang: currentLang() } });
        forgetCopies();
        toast(t('ingredients.linked', { n: linked }));
        await reload();
      } catch (err) { e.target.disabled = false; if (err.status !== 401) toast(err.message); }
    } }, t('ingredients.linkAll', { n: notLinked }));
    const fixButton = fixable > 0 && el('button', { type: 'button', class: 'btn btn-quiet', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const { fixed } = await api('catalog/fix-sides', { method: 'POST', body: {} });
        forgetCopies();
        toast(t('ingredients.fixed', { n: fixed }));
        await reload();
      } catch (err) { e.target.disabled = false; if (err.status !== 401) toast(err.message); }
    } }, t('ingredients.fixSides', { n: fixable }));
    const aiButton = isAiEnabled() && missing > 0 && el('button', { type: 'button', class: 'btn btn-quiet', onclick: async (e) => {
      e.target.disabled = true;
      e.target.textContent = t('ingredients.translating');
      try {
        const { translated } = await api('catalog/translate', { method: 'POST', body: {} });
        forgetCopies();
        toast(t('ingredients.translated', { n: translated }));
        await reload();
      } catch (err) {
        if (err.status !== 401) toast(err.message);
        drawTools();
      }
    } }, t('ingredients.translateAi'));
    render(tools, linkButton, fixButton, aiButton);
    render(chips,
      el('button', { type: 'button', class: 'chip', 'aria-pressed': String(!filters.missingOnly),
        onclick: () => { filters.missingOnly = false; drawAll(); } }, t('list.all')),
      el('button', { type: 'button', class: 'chip', 'aria-pressed': String(filters.missingOnly),
        onclick: () => { filters.missingOnly = true; drawAll(); } }, t('ingredients.missingChip', { n: missing })));
  }

  function rowItem(row) {
    const fi = el('input', { type: 'text', value: row.NameFi || '', lang: 'fi', autocomplete: 'off', id: `fi-${row.IngredientId}` });
    const en = el('input', { type: 'text', value: row.NameEn || '', lang: 'en', autocomplete: 'off', id: `en-${row.IngredientId}` });
    const save = el('button', { type: 'button', class: 'btn btn-primary btn-compact', disabled: true }, t('ingredients.save'));
    const changed = () => { save.disabled = fi.value.trim() === (row.NameFi || '') && en.value.trim() === (row.NameEn || ''); };
    fi.addEventListener('input', changed);
    en.addEventListener('input', changed);

    const swap = el('button', { type: 'button', class: 'btn btn-quiet btn-compact swap', 'aria-label': t('ingredients.swap'), title: t('ingredients.swap'),
      onclick: () => { [fi.value, en.value] = [en.value, fi.value]; changed(); } }, '⇄');

    async function merge(intoId) {
      const into = rows.find((r) => r.IngredientId === intoId);
      if (!into || !confirm(t('ingredients.mergeConfirm', { from: both(row), into: both(into) }))) return;
      try {
        await api(`catalog/${row.IngredientId}/merge`, { method: 'POST', body: { intoId } });
        forgetCopies();
        toast(t('ingredients.merged', { into: both(into) }));
        await reload();
      } catch (err) { if (err.status !== 401) toast(err.message); }
    }

    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        await api(`catalog/${row.IngredientId}`, { method: 'PUT', body: { nameFi: fi.value, nameEn: en.value } });
        row.NameFi = fi.value.trim() || null;
        row.NameEn = en.value.trim() || null;
        forgetCopies();
        toast(t('ingredients.saved'));
        drawTools();
      } catch (err) {
        changed();
        if (err.status === 409 && err.body?.conflictId) {
          toast(t('ingredients.conflict', { name: both(err.body.conflict || {}) }),
            { actionLabel: t('ingredients.merge'), onAction: () => merge(err.body.conflictId), timeoutMs: 10000 });
        } else if (err.status !== 401) toast(err.message);
      }
    });

    const mergeInput = el('input', { type: 'text', list: 'catalog-all', autocomplete: 'off', placeholder: t('ingredients.mergePlaceholder'),
      'aria-label': t('ingredients.mergeInto', { name: both(row) }) });
    const mergeBox = el('div', { class: 'merge-box', hidden: true }, mergeInput,
      el('button', { type: 'button', class: 'btn btn-primary btn-compact', onclick: () => {
        const key = normalize(mergeInput.value.trim());
        const target = rows.find((r) => r.IngredientId !== row.IngredientId
          && [both(r), r.NameFi, r.NameEn].some((n) => n && normalize(n) === key));
        if (!target) { toast(t('ingredients.mergeNotFound')); return; }
        merge(target.IngredientId);
      } }, t('ingredients.merge')));

    return el('li', { class: `catalog-row${needsTranslation(row) ? ' needs' : ''}` },
      el('div', { class: 'catalog-names' },
        el('label', { for: fi.id }, 'FI'), fi, swap, el('label', { for: en.id }, 'EN'), en),
      el('div', { class: 'catalog-actions' },
        el('span', { class: 'muted small' }, t('ingredients.uses', { n: row.Uses || 0 })),
        el('button', { type: 'button', class: 'btn btn-quiet btn-compact', onclick: () => {
          mergeBox.hidden = !mergeBox.hidden;
          if (!mergeBox.hidden) mergeInput.focus();
        } }, t('ingredients.mergeOpen')),
        save),
      mergeBox);
  }

  function drawList() {
    const shown = filterCatalog(rows, filters);
    count.textContent = t('ingredients.count', { n: shown.length, total: rows.length });
    // Long lists: draw the first 150 and say how to narrow down.
    render(list, ...shown.slice(0, 150).map(rowItem),
      shown.length > 150 && el('li', { class: 'muted small' }, t('ingredients.more', { n: shown.length - 150 })),
      !shown.length && el('li', { class: 'muted' }, t('ingredients.none')));
  }

  function drawAll() {
    render(intoList, ...rows.map((r) => el('option', { value: both(r) })));
    drawTools();
    drawList();
  }

  search.addEventListener('input', () => { filters.query = search.value; drawList(); });

  try { await load(); } catch (err) {
    if (err.status === 401 || !isActive()) return;
    render(container, el('p', { class: 'status error' }, err.message), el('p', {}, el('a', { href: '#/' }, t('nav.allRecipes'))));
    return;
  }
  if (!isActive()) return;
  render(container, el('section', { class: 'card stack' },
    el('p', { class: 'back' }, el('a', { href: '#/' }, t('nav.allRecipes'))),
    el('h2', {}, t('ingredients.title')),
    el('p', { class: 'muted small' }, t('ingredients.hint')),
    tools, search, chips, count, list, intoList));
  drawAll();
}
