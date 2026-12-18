// Hash-based router.
//   #/login                 login
//   #/                      recipe list
//   #/recipes/new           add recipe
//   #/recipes/{id}          view recipe
//   #/recipes/{id}/edit     edit recipe
//   #/deleted               recently deleted recipes (restore)
import { api } from './api.js';
import { el, render } from './dom.js';
import { clearRecipeCache } from './cache.js';
import { releaseScreen } from './wakelock.js';
import { closeLightbox } from './lightbox.js';
import { loginPage } from './pages/login.js';
import { recipesPage } from './pages/recipes.js';
import { recipePage } from './pages/recipe.js';
import { editPage } from './pages/edit.js';
import { deletedPage } from './pages/deleted.js';

const container = document.getElementById('app');
const logoutButton = document.getElementById('logout');

// Each navigation gets a number; pages use isActive() so a slow response
// from an old page never overwrites the page you've moved on to.
let routeNumber = 0;

async function route() {
  const hash = location.hash || '#/';
  const mine = ++routeNumber;
  const ctx = { container, isActive: () => mine === routeNumber };
  logoutButton.hidden = hash === '#/login';
  releaseScreen(); // leaving a page always ends cooking mode's screen-on
  closeLightbox();
  window.scrollTo(0, 0);

  if (hash === '#/login') return loginPage(container);
  if (hash === '#/' || hash === '#') return recipesPage(ctx);
  if (hash === '#/recipes/new') return editPage({ ...ctx, id: null });
  if (hash === '#/deleted') return deletedPage(ctx);

  let match = hash.match(/^#\/recipes\/(\d+)$/);
  if (match) return recipePage({ ...ctx, id: Number(match[1]) });
  match = hash.match(/^#\/recipes\/(\d+)\/edit$/);
  if (match) return editPage({ ...ctx, id: Number(match[1]) });

  render(container, el('section', { class: 'card' },
    el('h2', {}, 'Not found'),
    el('p', {}, el('a', { href: '#/' }, 'Back to recipes'))
  ));
}

logoutButton.addEventListener('click', async () => {
  try { await api('logout', { method: 'POST', redirectOn401: false, quiet: true }); } catch { /* ignore */ }
  clearRecipeCache();
  location.hash = '#/login';
});

window.addEventListener('hashchange', route);
route();
