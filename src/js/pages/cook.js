// "What can we cook?" — type what you have, see which family recipes you can make.
// Matching runs on the phone (free, instant). "Ask AI" is optional and only shown when
// the server has an AI provider configured.
import { api } from '../api.js';
import { el, render } from '../dom.js';
import { readCache, writeCache, keys, getPref, setPref } from '../cache.js';
import { matchRecipes, splitTyped, ingredientList, shoppingList } from '../matching.js';
import { copyLines } from '../clipboard.js';
import { toast } from '../toast.js';
import { canEdit, isAiEnabled } from '../session.js';
import { normalize, isToTry } from '../search.js';

/**
 * Suggestions for the "what do you have" box: ingredient names from the server (most used first),
 * plus any names in the recipe list, without duplicates (case/accent-insensitive).
 */
export function suggestionNames(known, recipes) {
  const seen = new Set();
  const out = [];
  const add = (name) => {
    const n = String(name ?? '').trim();
    const key = normalize(n);
    if (n && !seen.has(key)) { seen.add(key); out.push(n); }
  };
  (known || []).forEach((k) => add(k?.Name));
  (recipes || []).forEach((r) => ingredientList(r).forEach(add));
  return out;
}

function progress(have, total) {
  const pct = Math.round((have / total) * 100);
  return el('div', { class: 'match-bar', role: 'img', 'aria-label': `${have} of ${total} ingredients` },
    el('span', { class: `match-fill${have === total ? ' full' : ''}`, 'data-pct': String(pct) }));
}

function matchCard(m, selected, onToggle) {
  const { recipe, have, total, missing } = m;
  const bar = progress(have, total);
  // width set via CSSOM (allowed by the CSP, unlike inline style attributes)
  bar.firstChild.style.width = `${Math.round((have / total) * 100)}%`;
  const pick = missing.length > 0 && el('label', { class: 'pick' },
    el('input', {
      type: 'checkbox', checked: selected.has(recipe.RecipeId),
      'aria-label': `Add missing ingredients of ${recipe.Title} to the shopping list`,
      onchange: (e) => onToggle(recipe.RecipeId, e.target.checked, e.target.closest('.match-card'))
    }),
    el('span', { class: 'small' }, 'Shopping list'));
  return el('li', { class: `match-card${selected.has(recipe.RecipeId) ? ' picked' : ''}` },
    el('a', { href: `#/recipes/${recipe.RecipeId}` },
      el('div', { class: 'match-head' },
        el('h3', {}, recipe.Title, isToTry(recipe) && el('span', { class: 'to-try-badge' }, 'To try')),
        el('span', { class: 'match-count' }, `${have}/${total}`)
      ),
      bar,
      el('p', { class: 'small' }, missing.length
        ? el('span', {}, el('span', { class: 'muted' }, 'Missing: '), missing.join(', '))
        : el('span', { class: 'ok-text' }, 'You have everything!'))
    ),
    pick
  );
}

/** Stores an AI idea as a draft and opens the add-recipe form with it. */
function saveIdeaAsDraft(idea) {
  try {
    sessionStorage.setItem('dc:draft', JSON.stringify({
      title: idea.title,
      description: 'Idea from "What can we cook?" — check amounts before saving.',
      ingredients: idea.ingredients.map((name) => ({ name })),
      steps: idea.method ? [idea.method] : []
    }));
  } catch { /* storage unavailable: the form just opens empty */ }
  location.hash = '#/recipes/new';
}

function aiSection(getHave, getIgnoreBasics, recipes) {
  const box = el('div', { class: 'ai-results', 'aria-live': 'polite' });
  const button = el('button', { type: 'button', class: 'btn btn-primary' }, '✨ Ask AI for ideas');
  const titleOf = (id) => recipes().find((r) => r.RecipeId === id)?.Title;

  button.addEventListener('click', async () => {
    const have = getHave();
    if (!have.length) {
      render(box, el('p', { class: 'muted small' }, 'Add a few ingredients first.'));
      return;
    }
    button.disabled = true;
    render(box, el('p', { class: 'muted' }, 'Thinking…'));
    try {
      const res = await api('suggest', { method: 'POST', body: { have, ignoreBasics: getIgnoreBasics() } });
      const family = res.familyMatches.filter((f) => titleOf(f.recipeId) || f.title);
      render(box,
        family.length > 0 && el('h3', {}, 'From your recipe book'),
        family.length > 0 && el('ul', { class: 'ai-list' }, family.map((f) => el('li', {},
          el('a', { href: `#/recipes/${f.recipeId}` }, titleOf(f.recipeId) || f.title),
          f.reason && el('span', { class: 'muted small' }, ` — ${f.reason}`)))),
        res.newIdeas.length > 0 && el('h3', {}, 'New ideas'),
        ...res.newIdeas.map((idea) => el('article', { class: 'idea' },
          el('h4', {}, idea.title),
          el('p', { class: 'small' }, el('span', { class: 'muted' }, 'Uses: '), idea.ingredients.join(', ')),
          idea.method && el('p', { class: 'small' }, idea.method),
          canEdit() && el('button', { type: 'button', class: 'btn btn-quiet btn-compact', onclick: () => saveIdeaAsDraft(idea) },
            'Save as new recipe')
        )),
        !family.length && !res.newIdeas.length && el('p', { class: 'muted' }, 'No ideas this time. Try adding more ingredients.'),
        typeof res.remainingToday === 'number' && el('p', { class: 'muted small' }, `${res.remainingToday} AI requests left today.`)
      );
    } catch (err) {
      if (err.status === 401) return;
      render(box, el('p', { class: 'status error' }, err.message),
        el('p', { class: 'muted small' }, 'The matches above work without AI.'));
    } finally {
      button.disabled = false;
    }
  });

  return el('section', { class: 'ai-section' },
    el('p', { class: 'muted small' }, 'Want more ideas? AI can rank your recipes and suggest new dishes from what you have.'),
    button,
    box
  );
}

export async function cookPage({ container, isActive }) {
  let recipes = readCache(keys.list) || [];
  let have = Array.isArray(getPref('pantry')) ? getPref('pantry') : [];
  let ignoreBasics = getPref('ignoreBasics') !== false;
  let known = Array.isArray(readCache(keys.ingredients)) ? readCache(keys.ingredients) : [];
  const suggestions = el('datalist', { id: 'have-suggestions' });

  const input = el('input', {
    id: 'have-input', type: 'text', list: 'have-suggestions', autocomplete: 'off', enterkeyhint: 'done',
    placeholder: 'e.g. eggs, milk, potatoes', 'aria-label': 'Add an ingredient you have'
  });
  const chips = el('ul', { class: 'have-chips', 'aria-label': 'Ingredients you have' });
  const results = el('div', { class: 'match-results' });
  const basicsBox = el('input', { id: 'ignore-basics', type: 'checkbox', checked: ignoreBasics });

  const save = () => setPref('pantry', have);
  const selected = new Set(); // recipes ticked for the shopping list
  let lastMatches = [];
  const copyButton = el('button', { type: 'button', class: 'btn btn-primary copy-list' });
  const copyBar = el('div', { class: 'copy-bar', hidden: true }, copyButton);

  function updateCopyBar() {
    const items = shoppingList(lastMatches, [...selected]);
    copyBar.hidden = selected.size === 0;
    const n = selected.size;
    copyButton.textContent = `📋 Copy ${items.length} missing ingredient${items.length === 1 ? '' : 's'} (${n} recipe${n === 1 ? '' : 's'})`;
    copyButton.disabled = items.length === 0;
  }

  copyButton.addEventListener('click', async () => {
    const items = shoppingList(lastMatches, [...selected]);
    if (!items.length) return;
    const ok = await copyLines(items);
    toast(ok
      ? `Copied ${items.length} item${items.length === 1 ? '' : 's'}. In a Google Keep checklist, long-press → Paste (not the keyboard's paste button).`
      : "Couldn't copy on this phone. Long-press to copy the list below.", { timeoutMs: 9000 });
    if (!ok) render(copyBar, copyButton, el('pre', { class: 'copy-fallback' }, items.join('\n')));
  });

  function addFromInput() {
    const items = splitTyped(input.value);
    for (const item of items) {
      if (!have.some((h) => normalize(h) === normalize(item))) have.push(item);
    }
    input.value = '';
    save();
    draw();
  }

  function drawSuggestions() {
    const added = new Set(have.map(normalize));
    render(suggestions, ...suggestionNames(known, recipes)
      .filter((n) => !added.has(normalize(n)))
      .map((n) => el('option', { value: n })));
  }

  function draw() {
    drawSuggestions();
    render(chips, ...have.map((h) => el('li', { class: 'have-chip' },
      el('span', {}, h),
      el('button', { type: 'button', 'aria-label': `Remove ${h}`, onclick: () => {
        have = have.filter((x) => x !== h); save(); draw();
      } }, '✕')
    )));
    if (!have.length) {
      lastMatches = [];
      selected.clear();
      updateCopyBar();
      render(results, el('p', { class: 'muted' }, 'Add what you have at home, and recipes you can make will show up here.'));
      return;
    }
    if (!recipes.length) {
      render(results, el('p', { class: 'muted' }, 'Loading recipes…'));
      return;
    }
    const matches = matchRecipes(recipes, have, { ignoreBasics });
    lastMatches = matches;
    // Forget ticks for recipes that no longer show (or no longer miss anything).
    for (const id of [...selected]) {
      if (!matches.some((m) => m.recipe.RecipeId === id && m.missing.length)) selected.delete(id);
    }
    // Only this card and the copy button change, so focus and scroll stay put.
    const toggle = (id, on, card) => {
      if (on) selected.add(id); else selected.delete(id);
      card?.classList.toggle('picked', on);
      hint?.remove();
      updateCopyBar();
    };
    const hint = matches.some((m) => m.missing.length) && !selected.size
      ? el('p', { class: 'muted small' }, 'Tick "Shopping list" on recipes to copy what you need to buy.')
      : null;
    render(results,
      matches.length
        ? el('ul', { class: 'match-list' }, matches.map((m) => matchCard(m, selected, toggle)))
        : el('p', { class: 'muted' }, 'None of your recipes use these yet.'),
      hint
    );
    updateCopyBar();
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addFromInput(); }
  });
  input.addEventListener('input', (e) => {
    // Tapping a suggestion adds it straight away; typing a comma adds what was typed.
    if (e.inputType === 'insertReplacementText' || /[,;]/.test(input.value)) addFromInput();
  });
  basicsBox.addEventListener('change', () => { ignoreBasics = basicsBox.checked; setPref('ignoreBasics', ignoreBasics); draw(); });

  render(container, el('section', { class: 'card cook' },
    el('p', { class: 'back' }, el('a', { href: '#/' }, '← All recipes')),
    el('h2', {}, 'What can we cook?'),
    el('label', { for: 'have-input' }, 'What do you have?'),
    el('div', { class: 'have-row' },
      input,
      el('button', { type: 'button', class: 'btn btn-primary btn-compact', onclick: addFromInput }, 'Add')
    ),
    suggestions,
    chips,
    el('div', { class: 'cook-options' },
      el('label', { class: 'check' }, basicsBox, " Don't count basics (salt, pepper, oil, water, sugar)"),
      el('button', { type: 'button', class: 'link-button small', onclick: () => { have = []; save(); draw(); } }, 'Clear all')
    ),
    el('h3', {}, 'You can make'),
    results,
    copyBar,
    isAiEnabled() && aiSection(() => have, () => ignoreBasics, () => recipes)
  ));
  draw();

  // Fresh ingredient suggestions in the background.
  api('ingredients', { quiet: true })
    .then((res) => {
      if (!Array.isArray(res?.ingredients)) return;
      known = res.ingredients;
      writeCache(keys.ingredients, known);
      if (isActive()) drawSuggestions();
    })
    .catch(() => { /* suggestions are optional */ });

  // Fresh list in the background (includes ingredient names for matching).
  try {
    const res = await api('recipes', { quiet: recipes.length > 0 });
    writeCache(keys.list, res.recipes);
    recipes = res.recipes;
    if (isActive()) draw();
  } catch (err) {
    if (err.status !== 401 && isActive() && !recipes.length) {
      render(results, el('p', { class: 'status error' }, err.message));
    }
  }
}
