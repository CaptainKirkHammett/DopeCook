// Add / edit recipe form.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, removeCache, keys, getPref, setPref } from '../cache.js';
import { parseQuantity, formatQuantity } from '../quantity.js';
import { resizePhoto, photoUrl } from '../photo.js';
import { toast } from '../toast.js';

export const UNITS = ['g', 'kg', 'ml', 'dl', 'l', 'tsp', 'tbsp', 'cup', 'pcs', 'pinch', 'can', 'clove', 'slice'];
export const CATEGORIES = ['Main', 'Soup', 'Salad', 'Side', 'Baking', 'Dessert', 'Breakfast', 'Snack', 'Drink'];

// Ingredient names used before (from /api/ingredients), for autofill.
let knownIngredients = [];
const knownUnit = (name) =>
  knownIngredients.find((k) => k.Name.toLowerCase() === String(name).trim().toLowerCase())?.Unit || '';

function ingredientOptions() {
  return knownIngredients.map((k) => el('option', { value: k.Name }));
}

/** Loads suggestions: the copy on this phone right away, then a quiet refresh. */
function loadKnownIngredients() {
  knownIngredients = readCache(keys.ingredients) || [];
  api('ingredients', { quiet: true })
    .then(({ ingredients }) => {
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
      title: '', description: '', baseServings: '4', prepMinutes: '', cookMinutes: '',
      category: '', tags: '', addedBy: getPref('addedBy') || '',
      ingredients: [emptyIngredient(), emptyIngredient(), emptyIngredient()],
      steps: [''],
      photo: { action: 'keep', current: null, blob: null, preview: null }
    };
  }
  return {
    title: r.Title || '',
    description: r.Description || '',
    baseServings: formatQuantity(r.BaseServings),
    prepMinutes: r.PrepMinutes ?? '',
    cookMinutes: r.CookMinutes ?? '',
    category: r.Category || '',
    tags: r.Tags || '',
    addedBy: r.AddedBy || getPref('addedBy') || '',
    ingredients: r.ingredients.length
      ? r.ingredients.map((i) => ({
        quantity: formatQuantity(i.Quantity), unit: i.Unit || '', name: i.Name, note: i.Note || '', scales: i.Scales
      }))
      : [emptyIngredient()],
    steps: r.steps.length ? [...r.steps] : [''],
    // action: 'keep' (no change), 'replace' (upload blob) or 'remove'
    photo: {
      action: 'keep',
      current: r.HasPhoto ? photoUrl(r.RecipeId, r.PhotoUpdatedAt) : null,
      blob: null,
      preview: null
    }
  };
}

function photoField(state, onDirty) {
  const box = el('div', { class: 'photo-field' });
  const status = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const fileInput = el('input', { id: 'f-photo', type: 'file', accept: 'image/*', class: 'visually-hidden' });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = ''; // allow choosing the same file again
    if (!file) return;
    status.textContent = 'Preparing photo…';
    try {
      const blob = await resizePhoto(file);
      if (state.photo.preview) URL.revokeObjectURL(state.photo.preview);
      state.photo = { ...state.photo, action: 'replace', blob, preview: URL.createObjectURL(blob) };
      status.textContent = `Ready (${Math.round(blob.size / 1024)} KB). It's uploaded when you save.`;
      onDirty();
      draw();
    } catch (err) {
      status.textContent = err.message;
    }
  });

  function draw() {
    const { action, current, preview } = state.photo;
    const shown = action === 'replace' ? preview : action === 'remove' ? null : current;
    render(box,
      shown
        ? el('img', { class: 'photo-preview', src: shown, alt: 'Dish photo preview' })
        : el('div', { class: 'photo-placeholder', 'aria-hidden': 'true' }, '📷'),
      el('div', { class: 'photo-buttons' },
        el('label', { for: 'f-photo', class: 'btn btn-quiet', role: 'button', tabindex: '0',
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } },
          shown ? 'Change photo' : 'Take or choose photo'),
        shown && el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => {
          state.photo = { ...state.photo, action: current ? 'remove' : 'keep', blob: null };
          status.textContent = current ? 'The photo is removed when you save.' : '';
          onDirty();
          draw();
        } }, 'Remove photo')
      ),
      status,
      fileInput
    );
  }
  draw();
  return box;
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
  const isNew = !id;
  const message = el('p', { class: 'status', 'aria-live': 'polite' });
  const ingredientsBox = el('div', { class: 'rows' });
  const stepsBox = el('div', { class: 'rows' });

  const bind = (input, setter) => {
    input.addEventListener('input', () => { setter(input.type === 'checkbox' ? input.checked : input.value); onDirty(); });
    return input;
  };
  const textInput = (key, attrs = {}) =>
    bind(el('input', { id: `f-${key}`, type: 'text', value: state[key], ...attrs }), (v) => { state[key] = v; });

  const rowButtons = (list, index, rerender) => el('div', { class: 'row-buttons' },
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': 'Move up', disabled: index === 0,
      onclick: () => { move(list, index, -1); rerender(); onDirty(); } }, '↑'),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': 'Move down', disabled: index === list.length - 1,
      onclick: () => { move(list, index, 1); rerender(); onDirty(); } }, '↓'),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': 'Remove',
      onclick: () => { list.splice(index, 1); rerender(); onDirty(); } }, '✕')
  );

  function renderIngredients() {
    render(ingredientsBox, ...state.ingredients.map((ing, i) => el('div', { class: 'ingredient-row' },
      bind(el('input', { type: 'text', inputmode: 'decimal', value: ing.quantity, placeholder: 'Amount',
        'aria-label': `Amount, ingredient ${i + 1}`, class: 'qty' }), (v) => { ing.quantity = v; }),
      bind(el('input', { type: 'text', list: 'units', value: ing.unit, placeholder: 'Unit',
        'aria-label': `Unit, ingredient ${i + 1}`, class: 'unit' }), (v) => { ing.unit = v; }),
      (() => {
        const nameInput = bind(el('input', { type: 'text', value: ing.name, placeholder: 'Ingredient',
          list: 'ingredient-names', autocomplete: 'off', 'aria-label': `Ingredient ${i + 1}`, class: 'name' }),
          (v) => { ing.name = v; });
        // Picking a known ingredient fills in its usual unit, if the unit is still empty.
        nameInput.addEventListener('change', () => {
          const unit = knownUnit(nameInput.value);
          if (unit && !ing.unit) {
            ing.unit = unit;
            const unitInput = nameInput.parentElement.querySelector('.unit');
            if (unitInput) unitInput.value = unit;
          }
        });
        return nameInput;
      })(),
      bind(el('input', { type: 'text', value: ing.note, placeholder: 'Note (optional)',
        'aria-label': `Note, ingredient ${i + 1}`, class: 'note' }), (v) => { ing.note = v; }),
      el('label', { class: 'check' },
        bind(el('input', { type: 'checkbox', checked: ing.scales }), (v) => { ing.scales = v; }),
        ' Scales'),
      rowButtons(state.ingredients, i, renderIngredients)
    )));
  }

  function renderSteps() {
    render(stepsBox, ...state.steps.map((step, i) => el('div', { class: 'step-row' },
      el('span', { class: 'step-number', 'aria-hidden': 'true' }, `${i + 1}.`),
      (() => {
        const ta = bind(el('textarea', { rows: 2, 'aria-label': `Step ${i + 1}` }), (v) => { state.steps[i] = v; });
        ta.value = step;
        return ta;
      })(),
      rowButtons(state.steps, i, renderSteps)
    )));
  }

  const description = bind(el('textarea', { id: 'f-description', rows: 2 }), (v) => { state.description = v; });
  description.value = state.description;

  const saveButton = el('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Save recipe' : 'Save changes');

  const form = el('form', { class: 'card stack', novalidate: true, onsubmit: async (event) => {
    event.preventDefault();
    message.textContent = '';
    message.className = 'status';

    const problems = [];
    const ingredients = state.ingredients
      .filter((i) => i.name.trim())
      .map((i) => {
        const q = parseQuantity(i.quantity);
        if (Number.isNaN(q)) problems.push(`Amount "${i.quantity}" for ${i.name} isn't a number (try 1,5 or 1/2)`);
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
      category: state.category, tags: state.tags, addedBy: state.addedBy,
      ingredients, steps: state.steps
    };

    saveButton.disabled = true;
    try {
      const result = isNew
        ? await api('recipes', { method: 'POST', body })
        : await api(`recipes/${id}`, { method: 'PUT', body });
      if (state.addedBy.trim()) setPref('addedBy', state.addedBy.trim());
      // The recipe is saved; now the photo. A photo failure doesn't lose the recipe.
      try {
        if (state.photo.action === 'replace' && state.photo.blob) {
          message.textContent = 'Uploading photo…';
          await api(`recipes/${result.recipeId}/photo`, { method: 'PUT', body: state.photo.blob });
        } else if (state.photo.action === 'remove') {
          await api(`recipes/${result.recipeId}/photo`, { method: 'DELETE' });
        }
      } catch (photoErr) {
        if (photoErr.status === 401) return;
        toast(`Recipe saved, but the photo failed: ${photoErr.message}`);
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
    el('p', { class: 'back' }, el('a', { href: isNew ? '#/' : `#/recipes/${id}` }, '← Cancel')),
    el('h2', {}, isNew ? 'New recipe' : 'Edit recipe'),
    field('f-title', 'Title', textInput('title', { required: true, maxlength: 200 })),
    field('f-description', 'Short description (optional)', description),
    el('div', { class: 'field-row' },
      field('f-baseServings', 'Servings', textInput('baseServings', { inputmode: 'decimal' })),
      field('f-prepMinutes', 'Prep (min)', textInput('prepMinutes', { inputmode: 'numeric' })),
      field('f-cookMinutes', 'Cook (min)', textInput('cookMinutes', { inputmode: 'numeric' }))
    ),
    el('div', { class: 'field-row' },
      field('f-category', 'Category', textInput('category', { list: 'categories' })),
      field('f-addedBy', 'Added by', textInput('addedBy', { autocomplete: 'name' }))
    ),
    field('f-tags', 'Tags (comma separated)', textInput('tags')),
    el('h3', {}, 'Photo'),
    photoField(state, onDirty),
    el('h3', {}, 'Ingredients'),
    el('p', { class: 'muted small' }, 'Leave the amount empty for things like "salt to taste". Untick "Scales" for amounts that shouldn\'t change with servings.'),
    ingredientsBox,
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => {
      state.ingredients.push(emptyIngredient()); renderIngredients(); onDirty();
    } }, '+ Add ingredient'),
    el('h3', {}, 'Steps'),
    stepsBox,
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => {
      state.steps.push(''); renderSteps(); onDirty();
    } }, '+ Add step'),
    message,
    saveButton,
    el('datalist', { id: 'units' }, UNITS.map((u) => el('option', { value: u }))),
    el('datalist', { id: 'ingredient-names' }, ingredientOptions()),
    el('datalist', { id: 'categories' }, CATEGORIES.map((c) => el('option', { value: c })))
  );

  renderIngredients();
  renderSteps();
  render(container, form);
}

export async function editPage({ container, isActive, id }) {
  loadKnownIngredients();
  if (!id) {
    buildForm(container, { id: null, state: toState(null), onDirty: () => {} });
    document.getElementById('f-title')?.focus();
    return;
  }

  let dirty = false;
  const onDirty = () => { dirty = true; };
  const cached = readCache(keys.recipe(id));
  if (cached) buildForm(container, { id, state: toState(cached), onDirty });
  else render(container, el('p', { class: 'status' }, 'Loading recipe…'));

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
