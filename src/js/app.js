// Hash-based router: #/login, #/ (recipe list). More routes come in later milestones.
import { api } from './api.js';
import { el, render } from './dom.js';
import { loginPage } from './pages/login.js';
import { recipesPage } from './pages/recipes.js';

const container = document.getElementById('app');
const logoutButton = document.getElementById('logout');

async function route() {
  const hash = location.hash || '#/';
  logoutButton.hidden = hash === '#/login';

  if (hash === '#/login') return loginPage(container);
  if (hash === '#/' || hash === '#') return recipesPage(container);

  render(container, el('section', { class: 'card' },
    el('h2', {}, 'Not found'),
    el('p', {}, el('a', { href: '#/' }, 'Back to recipes'))
  ));
}

logoutButton.addEventListener('click', async () => {
  try { await api('logout', { method: 'POST', redirectOn401: false }); } catch { /* ignore */ }
  location.hash = '#/login';
});

window.addEventListener('hashchange', route);
route();
