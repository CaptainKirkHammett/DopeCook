// Full-screen photo viewer with previous/next. Closes on ✕, Escape, tapping the
// background, or navigating to another page.
import { el } from './dom.js';
import { t } from './i18n.js';

let current = null;

export function closeLightbox() {
  if (!current) return;
  current.overlay.remove();
  document.removeEventListener('keydown', current.onKey);
  document.body.classList.remove('no-scroll');
  current.returnFocus?.focus?.();
  current = null;
}

export function openLightbox(photos, startIndex, alt) {
  closeLightbox();
  let index = startIndex;
  const img = el('img', { class: 'lightbox-img', alt: '' });
  const counter = el('p', { class: 'lightbox-counter', 'aria-live': 'polite' });
  const show = () => {
    img.src = photos[index];
    img.alt = t('lightbox.alt', { title: alt, i: index + 1, n: photos.length });
    counter.textContent = photos.length > 1 ? `${index + 1} / ${photos.length}` : '';
  };
  const step = (d) => { index = (index + d + photos.length) % photos.length; show(); };

  const closeBtn = el('button', { type: 'button', class: 'btn btn-small lightbox-close', 'aria-label': t('lightbox.close'), onclick: closeLightbox }, '✕');
  const overlay = el('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': alt },
    closeBtn,
    img,
    photos.length > 1 && el('div', { class: 'lightbox-nav' },
      el('button', { type: 'button', class: 'btn btn-small', 'aria-label': t('lightbox.prev'), onclick: () => step(-1) }, '←'),
      counter,
      el('button', { type: 'button', class: 'btn btn-small', 'aria-label': t('lightbox.next'), onclick: () => step(1) }, '→')
    )
  );
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeLightbox(); });
  const onKey = (e) => {
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft' && photos.length > 1) step(-1);
    else if (e.key === 'ArrowRight' && photos.length > 1) step(1);
  };
  document.addEventListener('keydown', onKey);
  current = { overlay, onKey, returnFocus: document.activeElement };
  show();
  document.body.append(overlay);
  document.body.classList.add('no-scroll');
  closeBtn.focus();
}
