// Add / edit recipe form.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, removeCache, keys, getPref, setPref } from '../cache.js';
import { parseQuantity, formatQuantity } from '../quantity.js';
import { resizePhoto, photoItemUrl, planPhotoChanges, MAX_PHOTOS } from '../photo.js';
import { toast } from '../toast.js';
import { t, unitChoices, categoryChoices, localNumber, currentLang, displayUnit } from '../i18n.js';
import { catalogName, catalogOtherName } from '../names.js';
import { canEdit, isAiEnabled } from '../session.js';
import { recipeSearchUrl } from './cook.js';


// The shared ingredient catalog (from /api/ingredients), for autofill.
// Suggestions show this language's name, with the other language as a hint.
let knownIngredients = [];
const knownUnit = (name) => {
  const key = String(name).trim().toLowerCase();
  return knownIngredients.find((k) => [k.Name, k.NameFi, k.NameEn]
    .some((n) => n && n.toLowerCase() === key))?.Unit || '';
};

function ingredientOptions() {
  return knownIngredients
    .filter((k) => catalogName(k))
    .map((k) => el('option', { value: catalogName(k), label: catalogOtherName(k) || null }));
}

/** Loads suggestions: the copy on this phone right away, then a quiet refresh. */
function loadKnownIngredients() {
  const saved = readCache(keys.ingredients);
  knownIngredients = Array.isArray(saved) ? saved : [];
  api('ingredients', { quiet: true })
    .then(({ ingredients }) => {
      if (!Array.isArray(ingredients)) return;
      knownIngredients = ingredients;
      writeCache(keys.ingredients, ingredients);
      const list = document.getElementById('ingredient-names');
      if (list) render(list, ...ingredientOptions());
    })
    .catch(() => { /* suggestions are optional */ });
}

function emptyIngredient() {
  return { quantity: '', unit: '', name: '', note: '', scales: true };
}

/** Converts a recipe from the API into form state. */
function toState(r) {
  if (!r) {
    return {
      title: '', description: '', baseServings: '8', prepMinutes: '', cookMinutes: '',
      category: '', addedBy: getPref('addedBy') || '', tried: true,
      ingredients: [emptyIngredient(), emptyIngredient(), emptyIngredient()],
      steps: [''],
      links: [],
      photos: { items: [], removed: [], coverKey: null, coverTouched: false }
    };
  }
  return {
    title: r.Title || '',
    description: r.Description || '',
    baseServings: localNumber(formatQuantity(r.BaseServings)),
    prepMinutes: r.PrepMinutes ?? '',
    cookMinutes: r.CookMinutes ?? '',
    category: r.Category || '',
    addedBy: r.AddedBy || getPref('addedBy') || '',
    tried: !(r.Tried === false || r.Tried === 0),
    ingredients: r.ingredients.length
      ? r.ingredients.map((i) => ({
        quantity: localNumber(formatQuantity(i.Quantity)), unit: i.Unit || '', name: i.Name, note: i.Note || '', scales: i.Scales
      }))
      : [emptyIngredient()],
    steps: r.steps.length ? [...r.steps] : [''],
    links: Array.isArray(r.links) ? r.links.map((l) => ({ url: l.url || '', title: l.title || '' })) : [],
    photos: photosStateFrom(r)
  };
}

let newPhotoCounter = 0;

/** Photo state for the form from a recipe (cover first, as the API returns them). */
function photosStateFrom(r) {
  const list = r.photos || [];
  const items = list.map((p) => ({ key: `p${p.PhotoId}`, photoId: p.PhotoId, url: photoItemUrl(p.PhotoId) }));
  const cover = list.find((p) => p.IsCover);
  return { items, removed: [], coverKey: cover ? `p${cover.PhotoId}` : items[0]?.key ?? null, coverTouched: false };
}

function photoField(state, onDirty) {
  const ps = state.photos;
  const box = el('div', { class: 'photo-field' });
  const status = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const fileInput = el('input', { id: 'f-photo', type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden' });

  fileInput.addEventListener('change', async () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = ''; // allow choosing the same files again
    if (!files.length) return;
    const room = MAX_PHOTOS - ps.items.length;
    const chosen = files.slice(0, room);
    let failed = 0;
    for (const [n, file] of chosen.entries()) {
      status.textContent = chosen.length > 1 ? t('photos.preparingN', { i: n + 1, n: chosen.length }) : t('photos.preparing');
      try {
        const blob = await resizePhoto(file);
        const item = { key: `n${++newPhotoCounter}`, blob, preview: URL.createObjectURL(blob) };
        ps.items.push(item);
        if (!ps.coverKey) ps.coverKey = item.key; // first photo becomes the cover
        draw();
      } catch {
        failed += 1;
      }
    }
    const parts = [];
    if (chosen.length - failed) parts.push(t('photos.added', { n: chosen.length - failed }));
    if (failed) parts.push(t('photos.failed', { n: failed }));
    if (files.length > chosen.length) parts.push(t('photos.limit', { n: MAX_PHOTOS }));
    status.textContent = parts.join(' ');
    onDirty();
  });

  function remove(item) {
    if (item.preview) URL.revokeObjectURL(item.preview);
    ps.items = ps.items.filter((i) => i !== item);
    if (item.photoId) ps.removed.push(item.photoId);
    if (ps.coverKey === item.key) {
      // The next photo becomes the cover, set explicitly so the server agrees with what you see.
      ps.coverKey = ps.items[0]?.key ?? null;
      ps.coverTouched = Boolean(ps.coverKey);
    }
    onDirty();
    draw();
  }

  function makeCover(item) {
    ps.coverKey = item.key;
    ps.coverTouched = true;
    onDirty();
    draw();
  }

  function draw() {
    const full = ps.items.length >= MAX_PHOTOS;
    render(box,
      ps.items.length
        ? el('ul', { class: 'photo-grid' }, ps.items.map((item, i) => {
          const isCover = item.key === ps.coverKey;
          return el('li', { class: `photo-tile${isCover ? ' is-cover' : ''}` },
            el('img', { src: item.preview || item.url, alt: t(isCover ? 'photos.altCover' : 'photos.alt', { i: i + 1 }) }),
            isCover && el('span', { class: 'cover-badge' }, t('photos.cover')),
            el('div', { class: 'tile-buttons' },
              el('button', { type: 'button', class: 'btn btn-small btn-star', 'aria-label': t('photos.makeCover', { i: i + 1 }),
                'aria-pressed': String(isCover), onclick: () => makeCover(item) }, '★'),
              el('button', { type: 'button', class: 'btn btn-small', 'aria-label': t('photos.remove', { i: i + 1 }),
                onclick: () => remove(item) }, '✕')
            )
          );
        }))
        : el('div', { class: 'photo-placeholder', 'aria-hidden': 'true' }, '📷'),
      el('div', { class: 'photo-buttons' },
        !full && el('label', { for: 'f-photo', class: 'btn btn-quiet', role: 'button', tabindex: '0',
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } },
          ps.items.length ? t('photos.addMore') : t('photos.take')),
        el('span', { class: 'muted small' }, `${ps.items.length} / ${MAX_PHOTOS}`)
      ),
      ps.items.length > 1 && el('p', { class: 'muted small' }, t('photos.coverHint')),
      status,
      fileInput
    );
  }
  draw();
  return box;
}

/** Sends photo changes after the recipe itself has been saved. Returns a list of problems (empty = all good). */
async function savePhotos(recipeId, ps, message) {
  const plan = planPhotoChanges(ps);
  const problems = [];
  for (const photoId of plan.deletes) {
    try { await api(`recipe-photos/${photoId}`, { method: 'DELETE' }); } catch (err) { problems.push(err); }
  }
  const newIds = new Map();
  for (const [n, item] of plan.uploads.entries()) {
    message.textContent = plan.uploads.length > 1 ? t('edit.uploadingN', { i: n + 1, n: plan.uploads.length }) : t('edit.uploading');
    try {
      const { photo } = await api(`recipes/${recipeId}/photos`, { method: 'POST', body: item.blob });
      newIds.set(item.key, photo.PhotoId);
    } catch (err) { problems.push(err); }
  }
  if (plan.cover) {
    const coverId = plan.cover.photoId ?? newIds.get(plan.cover.key);
    if (coverId) {
      try { await api(`recipe-photos/${coverId}/cover`, { method: 'POST' }); } catch (err) { problems.push(err); }
    }
  }
  return problems;
}

/** "Have we cooked this?" — two choices. */
function triedField(state, onDirty) {
  const option = (value, label) => {
    const input = el('input', { type: 'radio', name: 'tried', value: value ? 'yes' : 'no', checked: state.tried === value });
    input.addEventListener('change', () => { if (input.checked) { state.tried = value; onDirty(); } });
    return el('label', { class: 'radio' }, input, ` ${label}`);
  };
  return el('fieldset', { class: 'tried-field' },
    el('legend', {}, t('edit.status')),
    option(true, t('edit.cooked')),
    option(false, t('edit.toTry'))
  );
}

function move(list, index, delta) {
  const target = index + delta;
  if (target < 0 || target >= list.length) return;
  [list[index], list[target]] = [list[target], list[index]];
}

function field(id, label, input) {
  return el('div', { class: 'field' }, el('label', { for: id }, label), input);
}

function buildForm(container, { id, state, onDirty }) {
  let aiFillButton = null;
  // "Fill with AI" (new recipes only): the AI writes the dish's authentic recipe from its name.
  function aiFillBox() {
    // greyed out until the recipe has a name (see the title listener after render)
    const button = el('button', { type: 'button', class: 'btn btn-quiet ai-fill', disabled: !state.title.trim() }, t('edit.aiFill'));
    aiFillButton = button;
    const note = el('p', { class: 'muted small', 'aria-live': 'polite' }, t('edit.aiFillHint'));
    button.addEventListener('click', async () => {
      const dish = state.title.trim();
      if (!dish) { note.textContent = t('edit.aiFillNeedsTitle'); document.getElementById('f-title')?.focus(); return; }
      const hasContent = state.ingredients.some((i) => i.name.trim()) || state.steps.some((s) => s.trim());
      if (hasContent && !confirm(t('edit.aiFillReplace'))) return;
      button.disabled = true;
      button.textContent = t('edit.aiFilling');
      try {
        const res = await api('ai-recipe', { method: 'POST', body: {
          title: dish, servings: parseQuantity(state.baseServings) || 8, lang: currentLang(), categories: categoryChoices()
        } });
        const r = res.recipe;
        const searchUrl = recipeSearchUrl(dish);
        const next = {
          ...state, // photos, links and "added by" are kept
          title: r.title || dish,
          description: r.description || state.description,
          baseServings: localNumber(formatQuantity(r.baseServings)),
          prepMinutes: r.prepMinutes ?? '',
          cookMinutes: r.cookMinutes ?? '',
          category: r.category || state.category,
          tried: false, // a new recipe, still to try
          ingredients: r.ingredients.map((i) => ({
            quantity: i.quantity === null ? '' : localNumber(formatQuantity(i.quantity)),
            unit: displayUnit(i.unit || ''), name: i.name, note: i.note || '', scales: i.scales
          })),
          steps: r.steps.length ? r.steps : [''],
          // a link for comparing with real, rated recipes (the AI writes from what it learned)
          links: state.links.some((l) => l.url === searchUrl)
            ? state.links
            : [...state.links, { url: searchUrl, title: t('edit.aiSearchLink', { name: dish }) }]
        };
        buildForm(container, { id, state: next, onDirty });
        onDirty();
        toast(t('edit.aiFilled'));
      } catch (err) {
        if (err.status === 401) return;
        button.disabled = !state.title.trim();
        button.textContent = t('edit.aiFill');
        note.textContent = err.message;
      }
    });
    return el('div', { class: 'ai-fill-box' }, button, note);
  }

  const isNew = !id;
  const message = el('p', { class: 'status', 'aria-live': 'polite' });
  const ingredientsBox = el('div', { class: 'rows' });
  const stepsBox = el('div', { class: 'rows' });
  const linksBox = el('div', { class: 'rows' });

  const bind = (input, setter) => {
    input.addEventListener('input', () => { setter(input.type === 'checkbox' ? input.checked : input.value); onDirty(); });
    return input;
  };
  const textInput = (key, attrs = {}) =>
    bind(el('input', { id: `f-${key}`, type: 'text', value: state[key], ...attrs }), (v) => { state[key] = v; });

  const rowButtons = (list, index, rerender) => el('div', { class: 'row-buttons' },
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': t('edit.moveUp'), disabled: index === 0,
      onclick: () => { move(list, index, -1); rerender(); onDirty(); } }, '↑'),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': t('edit.moveDown'), disabled: index === list.length - 1,
      onclick: () => { move(list, index, 1); rerender(); onDirty(); } }, '↓'),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': t('edit.remove'),
      onclick: () => { list.splice(index, 1); rerender(); onDirty(); } }, '✕')
  );

  function renderIngredients() {
    render(ingredientsBox, ...state.ingredients.map((ing, i) => el('div', { class: 'ingredient-row' },
      bind(el('input', { type: 'text', inputmode: 'decimal', value: ing.quantity, placeholder: t('edit.amount'),
        'aria-label': t('edit.amountLabel', { i: i + 1 }), class: 'qty' }), (v) => { ing.quantity = v; }),
      bind(el('input', { type: 'text', list: 'units', value: ing.unit, placeholder: t('edit.unit'),
        'aria-label': t('edit.unitLabel', { i: i + 1 }), class: 'unit' }), (v) => { ing.unit = v; }),
      (() => {
        const nameInput = bind(el('input', { type: 'text', value: ing.name, placeholder: t('edit.ingredient'),
          list: 'ingredient-names', autocomplete: 'off', 'aria-label': t('edit.ingredientLabel', { i: i + 1 }), class: 'name' }),
          (v) => { ing.name = v; });
        // Picking a known ingredient fills in its usual unit, if the unit is still empty.
        nameInput.addEventListener('change', () => {
          // in the language being used: a unit saved as "tbsp" is suggested as "rkl" in Finnish
          const unit = displayUnit(knownUnit(nameInput.value));
          if (unit && !ing.unit) {
            ing.unit = unit;
            const unitInput = nameInput.parentElement.querySelector('.unit');
            if (unitInput) unitInput.value = unit;
          }
        });
        return nameInput;
      })(),
      bind(el('input', { type: 'text', value: ing.note, placeholder: t('edit.note'),
        'aria-label': t('edit.noteLabel', { i: i + 1 }), class: 'note' }), (v) => { ing.note = v; }),
      el('label', { class: 'check' },
        bind(el('input', { type: 'checkbox', checked: ing.scales }), (v) => { ing.scales = v; }),
        t('edit.scales')),
      rowButtons(state.ingredients, i, renderIngredients)
    )));
  }

  function renderSteps() {
    render(stepsBox, ...state.steps.map((step, i) => el('div', { class: 'step-row' },
      el('span', { class: 'step-number', 'aria-hidden': 'true' }, `${i + 1}.`),
      (() => {
        const ta = bind(el('textarea', { rows: 2, 'aria-label': t('edit.stepLabel', { i: i + 1 }) }), (v) => { state.steps[i] = v; });
        ta.value = step;
        return ta;
      })(),
      rowButtons(state.steps, i, renderSteps)
    )));
  }

  // Links: paste an address and the page's title is fetched as the link's name (editable).
  function renderLinks() {
    render(linksBox, ...state.links.map((link, i) => {
      const title = bind(el('input', {
        type: 'text', class: 'link-title', value: link.title, maxlength: '300', placeholder: t('edit.linkTitlePlaceholder'),
        'aria-label': t('edit.linkTitleLabel', { i: i + 1 })
      }), (v) => { link.title = v; });
      const url = bind(el('input', {
        type: 'url', inputmode: 'url', class: 'link-url', value: link.url, maxlength: '2000', autocomplete: 'off',
        placeholder: 'https://…', 'aria-label': t('edit.linkUrlLabel', { i: i + 1 })
      }), (v) => { link.url = v; });
      url.addEventListener('change', async () => {
        const address = url.value.trim();
        if (!address || link.title.trim()) return; // keep a name that's already there
        title.placeholder = t('edit.linkFetching');
        try {
          const res = await api(`link-title?url=${encodeURIComponent(address)}`, { quiet: true });
          // only fill in if the address is unchanged and nobody typed a name meanwhile
          if (res?.title && url.value.trim() === address && !link.title.trim()) {
            link.title = res.title;
            title.value = res.title;
            onDirty();
          }
        } catch { /* no title: the name can be typed */ }
        title.placeholder = t('edit.linkTitlePlaceholder');
      });
      return el('div', { class: 'link-row' }, url, title, rowButtons(state.links, i, renderLinks));
    }));
  }

  const description = bind(el('textarea', { id: 'f-description', rows: 2 }), (v) => { state.description = v; });
  description.value = state.description;

  const saveButton = el('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? t('edit.save') : t('edit.saveChanges'));

  const form = el('form', { class: 'card stack', novalidate: true, onsubmit: async (event) => {
    event.preventDefault();
    message.textContent = '';
    message.className = 'status';

    const problems = [];
    const ingredients = state.ingredients
      .filter((i) => i.name.trim())
      .map((i) => {
        const q = parseQuantity(i.quantity);
        if (Number.isNaN(q)) problems.push(t('edit.badAmount', { amount: i.quantity, name: i.name }));
        return { quantity: Number.isNaN(q) ? null : q, unit: i.unit, name: i.name, note: i.note, scales: i.scales };
      });
    const servings = parseQuantity(state.baseServings);
    if (problems.length) {
      message.textContent = problems.join('. ');
      message.classList.add('error');
      return;
    }

    const body = {
      title: state.title, description: state.description, baseServings: servings,
      prepMinutes: state.prepMinutes, cookMinutes: state.cookMinutes,
      category: state.category, addedBy: state.addedBy, tried: state.tried,
      ingredients, steps: state.steps,
      links: state.links.filter((l) => l.url.trim()).map((l) => ({ url: l.url.trim(), title: l.title.trim() || null })),
      lang: currentLang() // which language new ingredient names are in, for the shared catalog
    };

    saveButton.disabled = true;
    try {
      const result = isNew
        ? await api('recipes', { method: 'POST', body })
        : await api(`recipes/${id}`, { method: 'PUT', body });
      if (state.addedBy.trim()) setPref('addedBy', state.addedBy.trim());
      // The recipe is saved; now the photos. A photo failure doesn't lose the recipe.
      const problems = await savePhotos(result.recipeId, state.photos, message);
      if (problems.some((p) => p.status === 401)) return;
      if (problems.length) {
        toast(t('edit.photoFailed', { n: problems.length, error: problems[0].message }));
      }
      removeCache(keys.list);
      removeCache(keys.recipe(result.recipeId));
      location.hash = `#/recipes/${result.recipeId}`;
    } catch (err) {
      if (err.status === 401) return;
      message.textContent = err.message;
      message.classList.add('error');
    } finally {
      saveButton.disabled = false;
    }
  } },
    el('p', { class: 'back' }, el('a', { href: isNew ? '#/' : `#/recipes/${id}` }, t('nav.cancel'))),
    el('h2', {}, isNew ? t('edit.new') : t('edit.edit')),
    field('f-title', t('edit.title'), textInput('title', { required: true, maxlength: 200, placeholder: t('edit.titlePlaceholder') })),
    isNew && isAiEnabled() && canEdit() && aiFillBox(),
    field('f-description', t('edit.description'), description),
    el('div', { class: 'field-row' },
      field('f-baseServings', t('edit.servings'), textInput('baseServings', { inputmode: 'decimal' })),
      field('f-prepMinutes', t('edit.prep'), textInput('prepMinutes', { inputmode: 'numeric' })),
      field('f-cookMinutes', t('edit.cook'), textInput('cookMinutes', { inputmode: 'numeric' }))
    ),
    el('div', { class: 'field-row' },
      field('f-category', t('edit.category'), textInput('category', { list: 'categories' })),
      field('f-addedBy', t('edit.addedBy'), textInput('addedBy', { autocomplete: 'name' }))
    ),
    triedField(state, onDirty),
    el('h3', {}, t('edit.photos')),
    photoField(state, onDirty),
    el('h3', {}, t('edit.links')),
    el('p', { class: 'muted small' }, t('edit.linksHint')),
    linksBox,
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => {
      state.links.push({ url: '', title: '' }); renderLinks(); onDirty();
      linksBox.querySelector('.link-row:last-child .link-url')?.focus();
    } }, t('edit.addLink')),
    el('h3', {}, t('edit.ingredients')),
    el('p', { class: 'muted small' }, t('edit.ingredientsHint')),
    ingredientsBox,
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => {
      state.ingredients.push(emptyIngredient()); renderIngredients(); onDirty();
    } }, t('edit.addIngredient')),
    el('h3', {}, t('edit.steps')),
    stepsBox,
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => {
      state.steps.push(''); renderSteps(); onDirty();
    } }, t('edit.addStep')),
    message,
    saveButton,
    el('datalist', { id: 'units' }, unitChoices().map((u) => el('option', { value: u }))),
    el('datalist', { id: 'ingredient-names' }, ingredientOptions()),
    el('datalist', { id: 'categories' }, categoryChoices().map((c) => el('option', { value: c })))
  );

  renderIngredients();
  renderSteps();
  renderLinks();
  render(container, form);
  // "Fill with AI" can only be used once the recipe has a name.
  if (aiFillButton) {
    const titleField = form.querySelector('#f-title');
    titleField?.addEventListener('input', () => {
      if (aiFillButton.textContent === t('edit.aiFill')) aiFillButton.disabled = !titleField.value.trim();
    });
  }
}

/** Fills a new recipe form from a saved idea (e.g. from "What can we cook?"), once. */
function withDraft(state) {
  let draft = null;
  try {
    draft = JSON.parse(sessionStorage.getItem('dc:draft') || 'null');
    sessionStorage.removeItem('dc:draft');
  } catch { /* no draft */ }
  if (!draft) return state;
  return {
    ...state,
    title: draft.title || '',
    description: draft.description || '',
    tried: false, // saved ideas are new recipes, still to try
    ingredients: draft.ingredients?.length
      ? draft.ingredients.map((i) => ({ ...emptyIngredient(), name: String(i.name || '') }))
      : state.ingredients,
    steps: draft.steps?.length ? draft.steps.map(String) : state.steps
  };
}

export async function editPage({ container, isActive, id }) {
  loadKnownIngredients();
  if (!id) {
    buildForm(container, { id: null, state: withDraft(toState(null)), onDirty: () => {} });
    document.getElementById('f-title')?.focus();
    return;
  }

  let dirty = false;
  const onDirty = () => { dirty = true; };
  const cached = readCache(keys.recipe(id));
  if (cached) buildForm(container, { id, state: toState(cached), onDirty });
  else render(container, el('p', { class: 'status' }, t('recipe.loading')));

  try {
    const { recipe } = await api(`recipes/${id}`, { quiet: Boolean(cached) });
    writeCache(keys.recipe(id), recipe);
    // Replace the saved copy with fresh data only if the user hasn't started typing.
    const changed = JSON.stringify(recipe) !== JSON.stringify(cached);
    if (isActive() && !dirty && (changed || !cached)) {
      buildForm(container, { id, state: toState(recipe), onDirty });
    }
  } catch (err) {
    if (err.status === 401 || !isActive()) return;
    if (!cached) render(container, el('p', { class: 'status error' }, err.message));
  }
}
