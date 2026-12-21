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
import { t, currentLang } from '../i18n.js';
import { ingredientLabel, catalogName } from '../names.js';

/**
 * A web search for real recipes of an AI idea. Always in English, by the dish's authentic name,
 * so international recipe sites come up rather than Finnish ones. The AI can't give real links itself.
 */
export function recipeSearchUrl(name) {
  const q = `authentic ${String(name ?? '').trim()} recipe`;
  return `https://www.google.com/search?hl=en&q=${encodeURIComponent(q)}`;
}

/** Small magnifier icon (SVG built with DOM calls: no innerHTML). */
function searchIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const circle = document.createElementNS(ns, 'circle');
  for (const [k, v] of Object.entries({ cx: '10.5', cy: '10.5', r: '6.5' })) circle.setAttribute(k, v);
  const line = document.createElementNS(ns, 'line');
  for (const [k, v] of Object.entries({ x1: '15.5', y1: '15.5', x2: '21', y2: '21' })) line.setAttribute(k, v);
  svg.append(circle, line);
  return svg;
}

/** The dish photo with its required credit; the photo removes itself if it fails to load. */
function ideaPhoto(idea) {
  const img = el('img', {
    class: 'idea-photo', referrerpolicy: 'no-referrer', loading: 'lazy', alt: idea.nativeName || idea.title,
    src: idea.image.url, width: idea.image.width || null, height: idea.image.height || null
  });
  const figure = el('figure', { class: 'idea-figure' }, img,
    idea.image.sourceUrl && el('figcaption', {},
      el('a', { href: idea.image.sourceUrl, target: '_blank', rel: 'noopener noreferrer' },
        t('cook.photoCredit', { article: idea.image.article || '' }))));
  img.addEventListener('error', () => figure.remove());
  return figure;
}

/** Small bin icon (SVG built with DOM calls: no innerHTML). */
function binIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6']) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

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
  (known || []).forEach((k) => add(catalogName(k)));
  (recipes || []).forEach((r) => ingredientList(r, (i) => ingredientLabel(i)).forEach(add));
  return out;
}

function progress(have, total) {
  const pct = Math.round((have / total) * 100);
  // A <span> (display: block in CSS) so it can sit inside the card's button.
  return el('span', { class: 'match-bar', role: 'img', 'aria-label': t('cook.matchLabel', { have, total }) },
    el('span', { class: `match-fill${have === total ? ' full' : ''}`, 'data-pct': String(pct) }));
}

/**
 * One saved recipe in the match list: a compact row (name + how many ingredients you have).
 * Tapping it opens the details: progress bar, the exact missing ingredients, shopping-list tick
 * and a link to the recipe. `opened` remembers open cards across redraws.
 */
function matchCard(m, selected, onToggle, opened) {
  const { recipe, have, total, missing } = m;
  const id = recipe.RecipeId;
  const detailsId = `match-details-${id}`;
  const bar = progress(have, total);
  // width set via CSSOM (allowed by the CSP, unlike inline style attributes)
  bar.firstChild.style.width = `${Math.round((have / total) * 100)}%`;
  const pick = missing.length > 0 && el('label', { class: 'pick' },
    el('input', {
      type: 'checkbox', checked: selected.has(id),
      'aria-label': t('cook.pickLabel', { title: recipe.Title }),
      onchange: (e) => onToggle(id, e.target.checked, e.target.closest('.match-card'))
    }),
    el('span', { class: 'small' }, t('cook.shoppingList')));
  const isOpen = opened.has(id);
  const details = el('div', { class: 'match-details', id: detailsId, hidden: !isOpen },
    el('p', { class: 'small' }, missing.length
      ? el('span', {}, el('span', { class: 'muted' }, t('cook.missing')), missing.join(', '))
      : el('span', { class: 'ok-text' }, t('cook.everything'))),
    el('div', { class: 'match-actions' },
      pick,
      el('a', { class: 'match-open', href: `#/recipes/${id}` }, t('cook.openRecipe'))));
  const toggle = el('button', {
    type: 'button', class: 'match-toggle', 'aria-expanded': String(isOpen), 'aria-controls': detailsId,
    onclick: () => {
      const open = details.hidden;
      details.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) opened.add(id); else opened.delete(id);
    }
  },
  el('span', { class: 'match-head' },
    el('h3', {}, recipe.Title, isToTry(recipe) && el('span', { class: 'to-try-badge' }, t('badge.toTry'))),
    el('span', { class: 'match-count', 'aria-label': t('cook.haveCount', { have, total }) }, `${have}/${total}`),
    el('span', { class: 'match-chevron', 'aria-hidden': 'true' }, '▸')),
  bar); // the bar shows on folded cards too
  return el('li', { class: `match-card${selected.has(id) ? ' picked' : ''}` },
    el('div', { class: 'match-box' }, toggle, details));
}

/** Stores an AI idea as a draft and opens the add-recipe form with it. */
function saveIdeaAsDraft(idea) {
  try {
    sessionStorage.setItem('dc:draft', JSON.stringify({
      title: idea.title,
      description: [idea.description, t('edit.draftDescription')].filter(Boolean).join(' '),
      ingredients: idea.ingredients.map((name) => ({ name })),
      steps: []
    }));
  } catch { /* storage unavailable: the form just opens empty */ }
  location.hash = '#/recipes/new';
}

const IDEAS_PER_BATCH = 20;
const MAX_IDEAS = 100;

/** One AI idea card. */
function ideaCard(idea) {
  return el('article', { class: 'idea' },
    // Dish photo from Wikipedia (free licence, credited), if one was found.
    idea.image && ideaPhoto(idea),
    // Authentic name in the title font; the translated name below it when they differ.
    el('h4', { class: 'idea-name' }, idea.nativeName || idea.title),
    idea.nativeName && normalize(idea.nativeName) !== normalize(idea.title) && el('p', { class: 'idea-title' }, idea.title),
    idea.cuisine && el('p', { class: 'idea-cuisine' }, idea.cuisine),
    idea.description && el('p', { class: 'idea-description' }, idea.description),
    idea.ingredients.length > 0 && el('p', { class: 'idea-ingredients' },
      el('span', { class: 'muted' }, t('cook.uses')), idea.ingredients.join(', ')),
    // One row: save on the left (editors), search icon on the right.
    el('div', { class: 'idea-actions' },
      canEdit() && el('button', { type: 'button', class: 'btn btn-quiet btn-compact', onclick: () => saveIdeaAsDraft(idea) },
        t('cook.saveIdea')),
      el('a', {
        class: 'idea-search', href: recipeSearchUrl(idea.nativeName || idea.title), target: '_blank', rel: 'noopener noreferrer',
        'aria-label': t('cook.findRecipes', { name: idea.nativeName || idea.title }), title: t('cook.findRecipes', { name: idea.nativeName || idea.title })
      }, searchIcon()))
  );
}

function aiSection(getHave, getIgnoreBasics, recipes, onAsk = () => {}) {
  const box = el('div', { class: 'ai-results', 'aria-live': 'polite' });
  const button = el('button', { type: 'button', class: 'btn btn-primary' }, t('cook.askAi'));
  // Optional wish that steers the ideas: "joulu", "grilli", "vegaaninen, grilli"…
  const themeInput = el('input', {
    type: 'text', id: 'ai-theme', class: 'ai-theme-input', maxlength: '80', autocomplete: 'off',
    placeholder: t('cook.themePlaceholder'), value: getPref('aiTheme', '') || ''
  });
  themeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); button.click(); } });
  const titleOf = (id) => recipes().find((r) => r.RecipeId === id)?.Title;

  // The current answer: new batches are appended to `ideaList`, with "load more" below it.
  let shown = []; // ideas on screen, in order
  let request = null; // { have, ignoreBasics } of the first question, reused by "load more"
  const ideaList = el('div', { class: 'idea-list' });
  const moreBox = el('div', { class: 'ai-more' });
  const remainingLine = el('p', { class: 'muted small' });

  const ask = (more) => {
    // Send the phone's recipe list too, so Ask AI works even while the database is still waking up.
    const compact = recipes().map((r) => ({ id: r.RecipeId, title: r.Title, ingredients: ingredientList(r) }));
    return api('suggest', { method: 'POST', body: {
      ...request, lang: currentLang(), recipes: compact,
      ...(more ? { more: true, exclude: shown.map((i) => i.nativeName || i.title) } : {})
    } });
  };

  function drawRemaining(res) {
    remainingLine.textContent = typeof res.remainingToday === 'number' ? t('cook.remaining', { n: res.remainingToday }) : '';
    return res.remainingToday;
  }

  function drawMore(remaining, error) {
    const canLoad = shown.length > 0 && shown.length < MAX_IDEAS && remaining !== 0;
    render(moreBox,
      error && el('p', { class: 'status error' }, error),
      canLoad && el('button', { type: 'button', class: 'btn btn-quiet', onclick: loadMore },
        t('cook.loadMore', { n: Math.min(IDEAS_PER_BATCH, MAX_IDEAS - shown.length) })),
      shown.length >= MAX_IDEAS && el('p', { class: 'muted small' }, t('cook.maxIdeas', { n: MAX_IDEAS })));
  }

  async function loadMore(event) {
    const btn = event.currentTarget;
    btn.disabled = true;
    btn.textContent = t('cook.loadingMore');
    try {
      const res = await ask(true);
      const fresh = res.newIdeas.slice(0, MAX_IDEAS - shown.length);
      shown = shown.concat(fresh);
      ideaList.append(...fresh.map(ideaCard)); // append only the new cards: nothing else is redrawn
      drawMore(drawRemaining(res), !fresh.length ? t('cook.noMoreIdeas') : null);
    } catch (err) {
      if (err.status === 401) return;
      drawMore(err.status === 429 ? 0 : undefined, err.message);
    }
  }

  button.addEventListener('click', async () => {
    const have = getHave();
    if (!have.length) {
      render(box, el('p', { class: 'muted small' }, t('cook.addFirst')));
      return;
    }
    button.disabled = true;
    onAsk(); // folds the saved-recipe matches away so the AI answer is easy to find
    render(box, el('p', { class: 'muted' }, t('cook.thinking')));
    const theme = themeInput.value.trim();
    setPref('aiTheme', theme); // remembered for next time
    request = { have, ignoreBasics: getIgnoreBasics(), theme };
    shown = [];
    try {
      const res = await ask(false);
      const family = res.familyMatches.filter((f) => titleOf(f.recipeId) || f.title);
      shown = res.newIdeas.slice(0, MAX_IDEAS);
      render(ideaList, ...shown.map(ideaCard));
      render(box,
        family.length > 0 && el('h3', {}, t('cook.fromBook')),
        family.length > 0 && el('ul', { class: 'ai-list' }, family.map((f) => el('li', {},
          el('a', { href: `#/recipes/${f.recipeId}` }, titleOf(f.recipeId) || f.title),
          f.reason && el('span', { class: 'muted small' }, ` — ${f.reason}`)))),
        shown.length > 0 && el('h3', {}, t('cook.newIdeas')),
        ideaList,
        moreBox,
        !family.length && !shown.length && el('p', { class: 'muted' }, t('cook.noIdeas')),
        remainingLine
      );
      drawMore(drawRemaining(res));
    } catch (err) {
      if (err.status === 401) return;
      render(box, el('p', { class: 'status error' }, err.message),
        el('p', { class: 'muted small' }, t('cook.worksWithoutAi')));
    } finally {
      button.disabled = false;
    }
  });

  return el('section', { class: 'ai-section' },
    el('label', { class: 'ai-theme', for: 'ai-theme' }, t('cook.themeLabel')),
    themeInput,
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
    placeholder: t('cook.placeholder'), 'aria-label': t('cook.inputLabel')
  });
  const chips = el('ul', { class: 'have-chips', 'aria-label': t('cook.chipsLabel') });
  const results = el('div', { class: 'match-results' });
  const basicsBox = el('input', { id: 'ignore-basics', type: 'checkbox', checked: ignoreBasics });

  const save = () => setPref('pantry', have);
  const selected = new Set(); // recipes ticked for the shopping list
  const openedMatches = new Set(); // match cards the user has opened
  let lastMatches = [];
  const copyButton = el('button', { type: 'button', class: 'btn btn-primary copy-list' });
  const copyBar = el('div', { class: 'copy-bar', hidden: true }, copyButton);

  function updateCopyBar() {
    const items = shoppingList(lastMatches, [...selected]);
    copyBar.hidden = selected.size === 0;
    const n = selected.size;
    copyButton.textContent = t('cook.copy', { items: items.length, recipes: n });
    copyButton.disabled = items.length === 0;
  }

  copyButton.addEventListener('click', async () => {
    const items = shoppingList(lastMatches, [...selected]);
    if (!items.length) return;
    const ok = await copyLines(items);
    toast(ok
      ? t('cook.copied', { n: items.length })
      : t('cook.copyFailed'), { timeoutMs: 9000 });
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
      el('button', { type: 'button', 'aria-label': t('cook.removeChip', { name: h }), onclick: () => {
        have = have.filter((x) => x !== h); save(); draw();
      } }, '✕')
    )),
    // Clear all: a bin icon right after the last ingredient.
    have.length > 0 && el('li', { class: 'have-clear' },
      el('button', {
        type: 'button', 'aria-label': t('cook.clearAll'), title: t('cook.clearAll'),
        onclick: () => { have = []; save(); draw(); }
      }, binIcon())));
    if (!have.length) {
      lastMatches = [];
      selected.clear();
      updateCopyBar();
      render(results, el('p', { class: 'muted' }, t('cook.startHint')));
      return;
    }
    if (!recipes.length) {
      render(results, el('p', { class: 'muted' }, t('cook.loadingRecipes')));
      return;
    }
    const matches = matchRecipes(recipes, have, { ignoreBasics, label: (i) => ingredientLabel(i) });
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
      ? el('p', { class: 'muted small' }, t('cook.pickHint'))
      : null;
    render(results,
      matches.length
        ? el('ul', { class: 'match-list' }, matches.map((m) => matchCard(m, selected, toggle, openedMatches)))
        : el('p', { class: 'muted' }, t('cook.noneUse')),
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

  // Saved-recipe matches can fold away behind a Show/Hide button. They fold when Ask AI is used;
  // the button appears from then on.
  const ownBox = el('div', { id: 'own-recipes' }, results, copyBar);
  const ownToggle = el('button', {
    type: 'button', class: 'btn btn-quiet btn-compact own-toggle', hidden: true, 'aria-controls': 'own-recipes'
  });
  function setOwnOpen(open) {
    ownBox.hidden = !open;
    ownToggle.hidden = false;
    ownToggle.setAttribute('aria-expanded', String(open));
    ownToggle.textContent = open ? t('cook.hideOwn') : t('cook.showOwn');
  }
  ownToggle.addEventListener('click', () => setOwnOpen(ownBox.hidden));

  render(container, el('section', { class: 'card cook' },
    el('p', { class: 'back' }, el('a', { href: '#/' }, t('nav.allRecipes'))),
    el('h2', {}, t('cook.title')),
    el('label', { for: 'have-input' }, t('cook.have')),
    el('div', { class: 'have-row' },
      input,
      el('button', { type: 'button', class: 'btn btn-primary btn-compact', onclick: addFromInput }, t('cook.add'))
    ),
    suggestions,
    chips,
    el('div', { class: 'cook-options' },
      el('label', { class: 'check' }, basicsBox, t('cook.basics'))
    ),
    el('div', { class: 'own-head' }, ownToggle),
    ownBox,
    isAiEnabled() && aiSection(() => have, () => ignoreBasics, () => recipes, () => setOwnOpen(false))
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
