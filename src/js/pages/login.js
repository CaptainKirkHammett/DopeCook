import { api, ApiError } from '../api.js';
import { el, render } from '../dom.js';
import { setRole, setAiEnabled } from '../session.js';
import { preloadIngredients } from '../cache.js';
import { t } from '../i18n.js';

export function loginPage(container) {
  const input = el('input', {
    id: 'password', type: 'password', name: 'password', required: true,
    autocomplete: 'current-password', autofocus: true
  });
  const message = el('p', { class: 'status', 'aria-live': 'polite' });
  const button = el('button', { type: 'submit', class: 'btn btn-primary' }, t('login.submit'));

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
      message.textContent = err.status === 401 ? t('login.wrong')
        : err.status === 429 ? t('login.tooMany')
          : err instanceof ApiError ? err.message : t('login.unreachable');
      message.classList.add('error');
      input.select();
    } finally {
      button.disabled = false;
    }
  } },
    el('h2', {}, t('login.welcome')),
    el('label', { for: 'password' }, t('login.password')),
    input,
    button,
    message
  );

  render(container, form);
  input.focus();
}
