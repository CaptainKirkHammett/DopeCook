import { api } from '../api.js';
import { el, render } from '../dom.js';

function minutesLabel(recipe) {
  const total = (recipe.PrepMinutes || 0) + (recipe.CookMinutes || 0);
  return total ? `${total} min` : null;
}

function recipeCard(recipe) {
  const meta = [minutesLabel(recipe), recipe.Category].filter(Boolean).join(' · ');
  return el('li', { class: 'recipe-card' },
    el('a', { href: `#/recipes/${recipe.RecipeId}` },
      el('h3', {}, recipe.Title),
      meta && el('p', { class: 'muted' }, meta)
    )
  );
}

export async function recipesPage(container) {
  render(container, el('p', { class: 'status' }, 'Loading recipes…'));
  try {
    const { recipes } = await api('recipes');
    if (!recipes.length) {
      render(container, el('section', { class: 'card empty' },
        el('h2', {}, 'No recipes yet'),
        el('p', {}, 'Adding recipes is coming next. You are logged in and the database is connected ✓')
      ));
      return;
    }
    render(container, el('ul', { class: 'recipe-grid' }, recipes.map(recipeCard)));
  } catch (err) {
    if (err.status === 401) return; // api.js already sent us to the login page
    render(container, el('p', { class: 'status error' }, err.message));
  }
}
