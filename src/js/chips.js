// The "what we have at home" input: type or pick a suggestion → small chips with ✕, plus a bin to clear all.
// Shared by the cook page (#/cook) and the meal plan (#/plan). The list is kept as the 'pantry' preference,
// so both pages show the same ingredients.
import { el, render } from './dom.js';
import { normalize } from './search.js';
import { splitTyped } from './matching.js';
import { t } from './i18n.js';

export function binIcon() {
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
 * Builds the chip input. `onChange(list)` runs after every add/remove.
 * Returns { row, suggestions, chips, setNames(names), values() } — place row, suggestions and chips on the page.
 */
export function chipInput({ id = 'have-input', listId = 'have-suggestions', initial = [], onChange = () => {} } = {}) {
  let have = [...initial];
  let names = [];
  const suggestions = el('datalist', { id: listId });
  const input = el('input', {
    id, type: 'text', list: listId, autocomplete: 'off', enterkeyhint: 'done',
    placeholder: t('cook.placeholder'), 'aria-label': t('cook.inputLabel')
  });
  const chips = el('ul', { class: 'have-chips', 'aria-label': t('cook.chipsLabel') });

  const changed = () => { draw(); onChange([...have]); };

  function drawSuggestions() {
    const added = new Set(have.map(normalize));
    render(suggestions, ...names.filter((n) => !added.has(normalize(n))).map((n) => el('option', { value: n })));
  }

  function draw() {
    drawSuggestions();
    render(chips, ...have.map((h) => el('li', { class: 'have-chip' },
      el('span', {}, h),
      el('button', { type: 'button', 'aria-label': t('cook.removeChip', { name: h }), onclick: () => {
        have = have.filter((x) => x !== h); changed();
      } }, '✕')
    )),
    // Clear all: a bin icon right after the last ingredient.
    have.length > 0 && el('li', { class: 'have-clear' },
      el('button', {
        type: 'button', 'aria-label': t('cook.clearAll'), title: t('cook.clearAll'),
        onclick: () => { have = []; changed(); }
      }, binIcon())));
  }

  function addFromInput() {
    for (const item of splitTyped(input.value)) {
      if (!have.some((h) => normalize(h) === normalize(item))) have.push(item);
    }
    input.value = '';
    changed();
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addFromInput(); }
  });
  input.addEventListener('input', (e) => {
    // Tapping a suggestion adds it straight away; typing a comma adds what was typed.
    if (e.inputType === 'insertReplacementText' || /[,;]/.test(input.value)) addFromInput();
  });

  const row = el('div', { class: 'have-row' },
    input,
    el('button', { type: 'button', class: 'btn btn-primary btn-compact', onclick: addFromInput }, t('cook.add')));
  draw();
  return {
    row, suggestions, chips,
    setNames(list) { names = list || []; drawSuggestions(); },
    values: () => [...have],
    clear() { have = []; changed(); }
  };
}
