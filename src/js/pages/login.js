import { api, ApiError } from '../api.js';
import { el, render } from '../dom.js';
import { setRole, setAiEnabled } from '../session.js';
import { preloadIngredients } from '../cache.js';

export function loginPage(container) {
  const input = el('input', {
    id: 'password', type: 'password', name: 'password', required: true,
    autocomplete: 'current-password', autofocus: true
  });
  const message = el('p', { class: 'status', 'aria-live': 'polite' });
  const button = el('button', { type: 'submit', class: 'btn btn-primary' }, 'Open the recipe book');

  const form = el('form', { class: 'card stack', onsubmit: async (event) => {
    event.preventDefault();
    button.disabled = true;
    message.textContent = '';
    message.className = 'status';
    try {
      const result = await api('login', { method: 'POST', body: { password: input.value }, redirectOn401: false });
      setRole(result.role);
      preloadIngredients(api); // autofill ready straight after logging in
      api('session', { quiet: true, redirectOn401: false }).then((s) => setAiEnabled(s.aiEnabled)).catch(() => {});
      input.value = '';
      location.hash = '#/';
    } catch (err) {
      message.textContent = err instanceof ApiError ? err.message : 'Could not reach the server';
      message.classList.add('error');
      input.select();
    } finally {
      button.disabled = false;
    }
  } },
    el('h2', {}, 'Welcome'),
    el('label', { for: 'password' }, 'Family password'),
    input,
    button,
    message
  );

  render(container, form);
  input.focus();
}
