import { api, ApiError } from '../api.js';
import { el, render } from '../dom.js';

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
      await api('login', { method: 'POST', body: { password: input.value }, redirectOn401: false });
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
