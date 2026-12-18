// A small message bar at the bottom of the screen, optionally with an action button.
import { el } from './dom.js';

let current = null;

export function toast(message, { actionLabel, onAction, timeoutMs = 6000 } = {}) {
  current?.remove();
  const bar = el('div', { class: 'toast', role: 'status' },
    el('span', {}, message),
    actionLabel && el('button', {
      type: 'button',
      class: 'btn btn-quiet toast-action',
      onclick: async () => { bar.remove(); await onAction?.(); }
    }, actionLabel)
  );
  document.body.append(bar);
  current = bar;
  setTimeout(() => bar.remove(), timeoutMs);
}
