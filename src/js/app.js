// Hash-based router.
//   #/login                 login
//   #/                      recipe list
//   #/recipes/new           add recipe
//   #/recipes/{id}          view recipe
//   #/recipes/{id}/edit     edit recipe
//   #/deleted               recently deleted recipes (restore)
//   #/cook                  what can we cook? (ingredient matching + optional AI)
//   #/ingredients           shared Finnish/English ingredient catalog (editors)
//   #/plan                  Ruokalista: the family's shared set of dishes + shopping list
import { api } from './api.js';
import { el, render } from './dom.js';
import { clearRecipeCache, preloadIngredients } from './cache.js';
import { releaseScreen } from './wakelock.js';
import { closeLightbox } from './lightbox.js';
import { canEdit, setRole, onRoleChange, setAiEnabled } from './session.js';
import { cookPage } from './pages/cook.js';
import { planPage } from './pages/plan.js';
import { t, currentLang, setLang, onLangChange } from './i18n.js';
import { registerServiceWorker, clearPhotoCache } from './pwa.js';
import { loginPage } from './pages/login.js';
import { recipesPage } from './pages/recipes.js';
import { recipePage } from './pages/recipe.js';
import { editPage } from './pages/edit.js';
import { deletedPage } from './pages/deleted.js';
import { ingredientsPage } from './pages/ingredients.js';

const container = document.getElementById('app');
const logoutButton = document.getElementById('logout');
const viewBadge = document.getElementById('view-only');
const langButton = document.getElementById('lang-switch');

/** Texts that live in index.html, in the current language. */
function applyChrome() {
  document.documentElement.lang = currentLang();
  document.querySelector('.tagline').textContent = t('app.tagline');
  logoutButton.textContent = t('nav.logout');
  viewBadge.textContent = t('nav.viewOnly');
  document.getElementById('waking').textContent = t('nav.waking');
  const other = currentLang() === 'fi' ? 'en' : 'fi';
  langButton.textContent = other.toUpperCase();
  langButton.setAttribute('lang', other);
  langButton.setAttribute('aria-label', t('lang.switchLabel'));
  langButton.title = t('lang.switch');
}

langButton.addEventListener('click', () => setLang(currentLang() === 'fi' ? 'en' : 'fi'));
onLangChange(() => { applyChrome(); route(); });
applyChrome();

// Each navigation gets a number; pages use isActive() so a slow response
// from an old page never overwrites the page you've moved on to.
let routeNumber = 0;

async function route() {
  const hash = location.hash || '#/';
  const mine = ++routeNumber;
  const ctx = { container, isActive: () => mine === routeNumber };
  logoutButton.hidden = hash === '#/login';
  viewBadge.hidden = hash === '#/login' || canEdit();
  releaseScreen(); // leaving a page always ends cooking mode's screen-on
  closeLightbox();
  window.scrollTo(0, 0);

  if (hash === '#/login') return loginPage(container);
  if (hash === '#/' || hash === '#') return recipesPage(ctx);
  if (hash === '#/cook') return cookPage(ctx);
  if (hash === '#/plan') return planPage(ctx);
  // Viewers can't add, edit or restore: send them to the read-only equivalent.
  if (!canEdit() && (hash === '#/recipes/new' || hash === '#/deleted' || hash === '#/ingredients')) { location.replace('#/'); return; }
  if (hash === '#/recipes/new') return editPage({ ...ctx, id: null });
  if (hash === '#/deleted') return deletedPage(ctx);
  if (hash === '#/ingredients') return ingredientsPage(ctx);

  let match = hash.match(/^#\/recipes\/(\d+)$/);
  if (match) return recipePage({ ...ctx, id: Number(match[1]) });
  match = hash.match(/^#\/recipes\/(\d+)\/edit$/);
  if (match && !canEdit()) { location.replace(`#/recipes/${match[1]}`); return; }
  if (match) return editPage({ ...ctx, id: Number(match[1]) });

  render(container, el('section', { class: 'card' },
    el('h2', {}, t('common.notFound')),
    el('p', {}, el('a', { href: '#/' }, t('common.backToRecipes')))
  ));
}

logoutButton.addEventListener('click', async () => {
  try { await api('logout', { method: 'POST', redirectOn401: false, quiet: true }); } catch { /* ignore */ }
  clearRecipeCache();
  clearPhotoCache();
  setRole('editor'); // forget the role; the next login decides
  location.hash = '#/login';
});

registerServiceWorker();
window.addEventListener('hashchange', route);
onRoleChange(() => { if (location.hash !== '#/login') route(); });
route();

// Confirm the role with the server in the background (the phone's copy may be out of date),
// and fetch ingredient suggestions right away so autofill is ready everywhere.
api('session', { quiet: true, redirectOn401: false })
  .then((s) => { setAiEnabled(s.aiEnabled); setRole(s.role); preloadIngredients(api); })
  .catch(() => { /* not logged in: the page itself sends you to login */ });
