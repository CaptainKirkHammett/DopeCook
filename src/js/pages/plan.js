// #/plan — "Ruokalista": a shared set of main dishes for the family, plus its shopping list.
// No days: the family cooks the dishes in any order (eating out and leftovers are fine).
//   * everyone sees the current set, ticks are shown; the shopping list can be copied to Keep
//   * editors (with AI on) plan a new set: ~2/3 own recipes + new dishes that share ingredients,
//     lock / swap dishes until it looks right, then accept it for the whole family
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, keys, getPref, setPref } from '../cache.js';
import { copyLines } from '../clipboard.js';
import { toast } from '../toast.js';
import { canEdit, isAiEnabled } from '../session.js';
import { normalize, isToTry } from '../search.js';
import { t, currentLang, displayUnit, localDate, localNumber } from '../i18n.js';
import { ingredientLabel, ingredientAliases, catalogName } from '../names.js';
import { ingredientList, words } from '../matching.js';
import { chipInput } from '../chips.js';
import { suggestionNames, ideaPhoto, searchIcon, recipeSearchUrl } from './cook.js';
import { buildShoppingList, shoppingLines, SECTION_ORDER } from '../shopping.js';

const PLAN_CACHE = 'recipes:plan'; // starts with "recipe": cleared on logout like the other copies
const DRAFT_PREF = 'planDraft';

/** A dish's shown name: own recipe title, or the new dish's authentic name. */
const dishName = (d) => d.idea?.nativeName || d.idea?.title || d.title || '';

/**
 * An AI dish's ingredient, matched to the shared catalog when its name is there (Finnish or English),
 * so it joins the same row as that ingredient in our own recipes.
 */
function catalogIngredient(name, catalog) {
  const w = words(name).join(' ');
  const row = w && catalog.find((c) => [c.NameFi, c.NameEn].some((n) => n && words(n).join(' ') === w));
  return row
    ? { key: row.IngredientId, name: catalogName(row), names: [name, row.NameFi, row.NameEn].filter(Boolean), quantity: null }
    : { name, quantity: null };
}

/** Ingredients of a set for the shopping list: own recipes from their saved details, new dishes by name. */
async function shoppingDishes(items, recipesById) {
  const catalog = Array.isArray(readCache(keys.ingredients)) ? readCache(keys.ingredients) : [];
  const out = [];
  for (const d of items) {
    if (d.recipeId) {
      let detail = readCache(keys.recipe(d.recipeId));
      if (!detail) {
        try {
          detail = (await api(`recipes/${d.recipeId}`, { quiet: true })).recipe;
          writeCache(keys.recipe(d.recipeId), detail);
        } catch { detail = null; }
      }
      if (detail) {
        out.push({
          servings: Number(detail.BaseServings) || 4,
          ingredients: detail.ingredients.map((i) => ({
            key: i.CatalogId ?? null, name: ingredientLabel(i), names: ingredientAliases(i),
            quantity: i.Quantity, unit: i.Unit, scales: i.Scales
          }))
        });
      } else {
        const r = recipesById.get(d.recipeId);
        if (r) out.push({ servings: 1, ingredients: ingredientList(r).map((name) => ({ name, quantity: null })) });
      }
    } else if (d.idea) {
      out.push({ servings: 1, ingredients: (d.idea.ingredients || []).map((name) => catalogIngredient(name, catalog)) });
    }
  }
  return out;
}

/** Shopping list block: grouped by store section, with a "copy to Google Keep" button. */
function shoppingBlock(rows) {
  const lines = shoppingLines(rows);
  const copy = el('button', { type: 'button', class: 'btn btn-primary' }, t('plan.copyList', { n: lines.length }));
  const fallback = el('div');
  copy.addEventListener('click', async () => {
    const ok = await copyLines(lines);
    toast(ok ? t('cook.copied', { n: lines.length }) : t('cook.copyFailed'), { timeoutMs: 9000 });
    if (!ok) render(fallback, el('pre', { class: 'copy-fallback' }, lines.join('\n')));
  });
  const sections = SECTION_ORDER.map((key) => {
    const inSection = rows.filter((r) => r.section === key);
    return inSection.length > 0 && el('div', { class: 'shop-section' },
      el('h4', {}, t(`plan.section.${key}`)),
      el('ul', { class: 'shop-list' }, inSection.map((r) => el('li', {},
        el('span', {}, r.name), r.amount && el('span', { class: 'muted' }, ` ${r.amount}`)))));
  });
  return el('div', { class: 'shopping' },
    lines.length ? copy : el('p', { class: 'muted' }, t('plan.nothingToBuy')),
    fallback,
    el('p', { class: 'muted small' }, t('plan.listHint')),
    ...sections);
}

/** One dish card (current set or draft). */
function dishCard(d, { draft = false, onLock, onSwap, onCooked, busy = false, toTry = false } = {}) {
  const own = Boolean(d.recipeId);
  const name = dishName(d);
  return el('li', { class: `dish-card${d.cooked ? ' cooked' : ''}${d.locked ? ' locked' : ''}` },
    !own && d.idea?.image && ideaPhoto(d.idea),
    el('div', { class: 'dish-head' },
      own
        ? el('a', { class: 'dish-name', href: `#/recipes/${d.recipeId}` }, name)
        : el('span', { class: 'dish-name dish-native' }, name),
      // Plans are own recipes; a badge only for ones not cooked yet (and new dishes in plans saved earlier).
      own ? toTry && el('span', { class: 'dish-kind try' }, t('plan.toTry')) : el('span', { class: 'dish-kind new' }, t('plan.new'))),
    !own && d.idea?.nativeName && d.idea.title && normalize(d.idea.title) !== normalize(d.idea.nativeName)
      && el('p', { class: 'dish-sub' }, d.idea.title),
    !own && d.idea?.cuisine && el('p', { class: 'idea-cuisine' }, d.idea.cuisine),
    !own && d.idea?.description && el('p', { class: 'small' }, d.idea.description),
    !own && d.idea?.ingredients?.length > 0 && el('p', { class: 'idea-ingredients' },
      el('span', { class: 'muted' }, t('cook.uses')), d.idea.ingredients.join(', ')),
    d.shares?.length > 0 && el('p', { class: 'small dish-shares' }, el('span', { class: 'muted' }, t('plan.shares')), d.shares.join(', ')),
    draft && el('div', { class: 'dish-actions' },
      el('button', { type: 'button', class: `btn btn-quiet btn-compact${d.locked ? ' on' : ''}`, 'aria-pressed': String(Boolean(d.locked)), onclick: onLock },
        d.locked ? t('plan.locked') : t('plan.lock')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-compact', disabled: busy || d.locked, onclick: onSwap }, t('plan.swap')),
        !own && searchLink(name)),
    !draft && el('label', { class: 'dish-cooked' },
      el('input', { type: 'checkbox', checked: Boolean(d.cooked), disabled: !canEdit(), onchange: (e) => onCooked?.(e.target.checked) }),
      el('span', { class: 'small' }, t('plan.cooked'))),
    !draft && !own && canEdit() && el('button', { type: 'button', class: 'btn btn-quiet btn-compact', onclick: () => {
      try {
        sessionStorage.setItem('dc:draft', JSON.stringify({
          title: d.idea?.nativeName || d.title, description: d.idea?.description || '', ingredients: (d.idea?.ingredients || []).map((n) => ({ name: n }))
        }));
      } catch { /* the form just opens empty */ }
      location.hash = '#/recipes/new';
    } }, t('plan.saveAsRecipe')),
    !draft && !own && el('div', { class: 'dish-actions' }, searchLink(name)));
}

/** Magnifier link: a Google search for real recipes of a new dish, like on the ideas screen. */
const searchLink = (name) => el('a', {
  class: 'idea-search', href: recipeSearchUrl(name), target: '_blank', rel: 'noopener noreferrer',
  'aria-label': t('cook.findRecipes', { name }), title: t('cook.findRecipes', { name })
}, searchIcon());

export async function planPage({ container, isActive }) {
  let recipes = readCache(keys.list) || [];
  // The shown plan. Every accepted plan stays saved; the newest is shown unless another is picked
  // from the dropdown, or "New" emptied the page on this phone (planHidden = the newest plan's id then).
  const cached = readCache(PLAN_CACHE);
  let current = cached?.plan ?? null;
  let history = Array.isArray(cached?.plans) ? cached.plans : [];
  let selectedId = null;
  const newestId = () => history[0]?.id ?? null;
  const hiddenNow = () => selectedId === null && newestId() !== null && getPref('planHidden') === newestId();
  const recipesById = () => new Map(recipes.map((r) => [r.RecipeId, r]));

  const currentBox = el('section', { class: 'card stack plan-current' });
  const plannerBox = el('section', { class: 'card stack plan-planner' });

  /** "New": empty this page (shown plan, at-home ingredients, suggestion) to start a new plan. Saved plans stay. */
  function startNew() {
    setPref('planHidden', newestId());
    selectedId = null;
    pantry.clear();
    wishInput.value = '';
    setPref('planWish', '');
    draft = null;
    setPref(DRAFT_PREF, null);
    status.textContent = '';
    drawCurrent();
    drawDraft();
  }

  /** Dropdown of saved plans (newest first), plus the "New" button. */
  function topBar(shownId) {
    const select = el('select', { id: 'plan-history', 'aria-label': t('plan.history') },
      shownId === null && el('option', { value: '', selected: true }, t('plan.pickOld')),
      history.map((h, i) => el('option', { value: String(h.id), selected: h.id === shownId },
        `${localDate(h.acceptedAt)} · ${t('plan.dishes', { n: h.dishes })}${h.wish ? ` · ${h.wish}` : ''}${i === 0 ? ` (${t('plan.newest')})` : ''}`)));
    select.addEventListener('change', () => {
      const id = Number(select.value);
      if (!id) return;
      selectedId = id === newestId() ? null : id;
      if (selectedId === null) setPref('planHidden', null);
      loadCurrent(selectedId);
    });
    return history.length > 0 && el('div', { class: 'plan-topbar' }, select);
  }

  /** "Ruokalista" title; with a plan on screen, the "New" button sits next to it. */
  const titleBar = (withNew) => el('div', { class: 'plan-titlebar' },
    el('h2', {}, t('plan.title')),
    withNew && el('button', { type: 'button', class: 'btn btn-quiet btn-compact plan-new', onclick: startNew }, t('plan.newButton')));

  // ---- current set (shared) ----
  async function drawCurrent() {
    if (!current || hiddenNow()) {
      render(currentBox, titleBar(false), topBar(null),
        el('p', { class: 'muted' }, history.length ? t('plan.emptyPage') : t('plan.noPlan')));
      return;
    }
    const items = current.items || [];
    const left = items.filter((d) => !d.cooked).length;
    const listBox = el('div', {}, el('p', { class: 'muted small' }, t('common.loading')));
    render(currentBox,
      titleBar(true),
      el('p', { class: 'muted small' }, t('plan.summary', {
        n: items.length, left, servings: localNumber(current.servings), date: localDate(current.acceptedAt)
      }), current.wish ? ` · ${current.wish}` : ''),
      topBar(current.id),
      el('ul', { class: 'dish-list' }, items.map((d) => dishCard(d, {
        toTry: isToTry(recipesById().get(d.recipeId) || {}),
        onCooked: async (cooked) => {
          d.cooked = cooked;
          if (selectedId === null) writeCache(PLAN_CACHE, { plan: current, plans: history });
          try { await api(`meal-plan/items/${d.id}`, { method: 'PUT', body: { cooked } }); } catch (err) {
            if (err.status !== 401) toast(err.message);
          }
          drawCurrent();
        }
      }))),
      el('h3', {}, t('plan.shoppingList')),
      listBox);
    const have = Array.isArray(getPref('pantry')) ? getPref('pantry') : [];
    const rows = buildShoppingList(await shoppingDishes(items.filter((d) => !d.cooked), recipesById()), { servings: current.servings, have, unitLabel: displayUnit });
    if (isActive()) render(listBox, shoppingBlock(rows));
  }

  // ---- planner (editors, AI on) ----
  const savedDraft = getPref(DRAFT_PREF);
  let draft = savedDraft && Array.isArray(savedDraft.dishes) ? savedDraft : null;
  // A draft from before plans used own recipes only: keep its own recipes.
  if (draft) draft.dishes = draft.dishes.filter((d) => d.recipeId);
  let busy = false;
  const countInput = el('input', { type: 'text', id: 'plan-count', inputmode: 'numeric', value: String(draft?.count ?? getPref('planCount') ?? 5) });
  const servingsInput = el('input', { type: 'text', id: 'plan-servings', inputmode: 'decimal', value: String(draft?.servings ?? getPref('planServings') ?? 8) });
  // Same chips as the cook page; both pages share the 'pantry' list.
  const pantry = chipInput({ id: 'plan-have', listId: 'plan-have-suggestions', initial: Array.isArray(getPref('pantry')) ? getPref('pantry') : [],
    onChange: (list) => setPref('pantry', list) });
  const showNames = (known) => pantry.setNames(suggestionNames(known, recipes));
  showNames(readCache(keys.ingredients));
  const wishInput = el('input', { type: 'text', id: 'plan-wish', maxlength: '80', autocomplete: 'off',
    value: draft?.wish ?? getPref('planWish') ?? '', placeholder: t('plan.wishPlaceholder') });
  const status = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const draftBox = el('div');

  const saveDraft = () => setPref(DRAFT_PREF, draft);
  const compactRecipes = () => recipes.map((r) => ({ id: r.RecipeId, title: r.Title, ingredients: ingredientList(r), toTry: isToTry(r) }));
  const settings = () => {
    const count = Math.max(2, Math.min(12, Number.parseInt(countInput.value, 10) || 5));
    const servings = Number(String(servingsInput.value).replace(',', '.')) > 0 ? Number(String(servingsInput.value).replace(',', '.')) : 8;
    setPref('planCount', count);
    setPref('planServings', servings);
    setPref('planWish', wishInput.value.trim());
    const have = pantry.values();
    return { count, servings, wish: wishInput.value.trim(), have };
  };
  const asLocked = (d) => ({ recipeId: d.recipeId, title: d.title });
  const fromAnswer = (x) => ({ recipeId: x.recipeId, title: recipesById().get(x.recipeId)?.Title || '', shares: x.shares });

  async function ask({ keep, avoid, count }) {
    const s = settings();
    const res = await api('plan-suggest', { method: 'POST', body: {
      count: count ?? s.count, servings: s.servings, wish: s.wish, have: s.have, lang: currentLang(),
      recipes: compactRecipes(), locked: keep.map(asLocked), avoid: avoid.map((d) => ({ recipeId: d.recipeId, title: dishName(d) }))
    } });
    if (typeof res.remainingToday === 'number') status.textContent = t('cook.remaining', { n: res.remainingToday });
    return res.dishes.filter((x) => x.recipeId).map(fromAnswer);
  }

  async function run(fn) {
    if (busy) return;
    busy = true;
    drawDraft();
    status.textContent = t('plan.thinking');
    try { await fn(); } catch (err) {
      if (err.status === 401) return;
      status.textContent = err.message;
    } finally {
      busy = false;
      saveDraft();
      if (isActive()) drawDraft();
    }
  }

  // New set, or a new go for everything that isn't locked.
  const plan = () => run(async () => {
    const s = settings();
    const keep = draft ? draft.dishes.filter((d) => d.locked) : [];
    const avoid = draft ? draft.dishes.filter((d) => !d.locked) : [];
    const fresh = await ask({ keep, avoid, count: s.count });
    draft = { count: s.count, servings: s.servings, wish: s.wish, dishes: [...keep, ...fresh].slice(0, s.count), avoid: [] };
  });

  // Swap one dish: everything else stays; the swapped-out dish isn't suggested again.
  const swap = (index) => run(async () => {
    const old = draft.dishes[index];
    const keep = draft.dishes.filter((_, i) => i !== index);
    draft.avoid = [...(draft.avoid || []), { recipeId: old.recipeId, title: dishName(old) }].slice(-20);
    const [replacement] = await ask({ keep, avoid: draft.avoid, count: draft.dishes.length });
    if (replacement) draft.dishes[index] = replacement;
    else status.textContent = t('plan.noSwap');
  });

  async function accept() {
    if (!draft?.dishes.some((d) => d.locked) || busy) return;
    busy = true;
    try {
      const body = {
        servings: draft.servings, wish: draft.wish,
        items: draft.dishes.filter((d) => d.locked).map((d) => ({ recipeId: d.recipeId || null, title: d.recipeId ? d.title : dishName(d), idea: d.idea || null, shares: d.shares || [] }))
      };
      await api('meal-plan', { method: 'POST', body });
      draft = null;
      setPref(DRAFT_PREF, null);
      toast(t('plan.accepted'));
      selectedId = null;
      setPref('planHidden', null);
      await loadCurrent(null);
    } catch (err) {
      if (err.status !== 401) toast(err.message);
    } finally {
      busy = false;
      if (isActive()) drawDraft();
    }
  }

  function drawDraft() {
    if (!draft) { render(draftBox); return; }
    const lockedCount = draft.dishes.filter((d) => d.locked).length;
    render(draftBox,
      el('h3', {}, t('plan.draftTitle', { n: draft.dishes.length })),
      el('p', { class: 'muted small' }, t('plan.draftHint')),
      el('ul', { class: 'dish-list' }, draft.dishes.map((d, i) => dishCard(d, {
        toTry: isToTry(recipesById().get(d.recipeId) || {}),
        draft: true, busy,
        onLock: () => { d.locked = !d.locked; saveDraft(); drawDraft(); },
        onSwap: () => swap(i)
      }))),
      el('div', { class: 'page-actions' },
        el('button', { type: 'button', class: 'btn btn-primary plan-accept', disabled: busy || !lockedCount, onclick: accept },
          t('plan.accept', { n: lockedCount })),
        el('button', { type: 'button', class: 'btn btn-quiet', disabled: busy || lockedCount === draft.dishes.length, onclick: plan },
          lockedCount ? t('plan.redoUnlocked') : t('plan.redo')),
        el('button', { type: 'button', class: 'btn btn-quiet', disabled: busy, onclick: () => { draft = null; setPref(DRAFT_PREF, null); drawDraft(); } }, t('plan.discard'))));
  }

  function drawPlanner() {
    if (!(canEdit() && isAiEnabled())) { render(plannerBox); plannerBox.hidden = true; return; }
    const field = (input, label) => el('div', { class: 'field' }, el('label', { for: input.id }, label), input);
    render(plannerBox,
      el('h2', {}, t('plan.newTitle'), el('span', { class: 'ai-stamp inline', title: t('list.aiStampTitle') }, t('list.aiStamp'))),
      el('p', { class: 'muted small' }, t('plan.newHint')),
      el('div', { class: 'field-row' }, field(countInput, t('plan.count')), field(servingsInput, t('plan.servings'))),
      el('div', { class: 'field' }, el('label', { for: 'plan-have' }, t('plan.have')), pantry.row, pantry.suggestions, pantry.chips),
      field(wishInput, t('cook.themeLabel')),
      el('button', { type: 'button', class: 'btn btn-primary plan-make', onclick: plan }, t('plan.make')),
      status,
      draftBox);
    drawDraft();
  }

  async function loadCurrent(id = selectedId) {
    try {
      const res = await api(id ? `meal-plan?id=${id}` : 'meal-plan', { quiet: Boolean(current) });
      current = res.plan;
      history = Array.isArray(res.plans) ? res.plans : [];
      if (!id) writeCache(PLAN_CACHE, { plan: current, plans: history });
    } catch (err) {
      if (err.status === 401) return;
      if (!current) render(currentBox, el('h2', {}, t('plan.title')), el('p', { class: 'status error' }, err.message));
    }
    if (isActive()) drawCurrent();
  }

  render(container,
    el('p', { class: 'back' }, el('a', { href: '#/' }, t('nav.allRecipes'))),
    currentBox,
    plannerBox);
  drawCurrent();
  drawPlanner();
  // Fresh copies in the background: the current plan, and the recipe list the planner chooses from.
  loadCurrent();
  api('recipes', { quiet: true }).then((res) => {
    if (Array.isArray(res?.recipes)) { recipes = res.recipes; writeCache(keys.list, recipes); showNames(readCache(keys.ingredients)); }
  }).catch(() => {});
  if (canEdit() && isAiEnabled()) {
    api('ingredients', { quiet: true }).then((res) => {
      if (!Array.isArray(res?.ingredients)) return;
      writeCache(keys.ingredients, res.ingredients);
      if (isActive()) showNames(res.ingredients);
    }).catch(() => { /* suggestions are optional */ });
  }
}
