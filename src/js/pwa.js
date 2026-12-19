// Installing Dope Cook as an app: registers the service worker and offers an
// "Install app" button where the browser supports it (Android Chrome).

let deferredPrompt = null;
const listeners = new Set();

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* the site still works without it */ });
  });
}

window.addEventListener?.('beforeinstallprompt', (event) => {
  event.preventDefault(); // show our own button instead of the browser's mini-bar
  deferredPrompt = event;
  listeners.forEach((fn) => fn(true));
});

window.addEventListener?.('appinstalled', () => {
  deferredPrompt = null;
  listeners.forEach((fn) => fn(false));
});

export const canInstall = () => Boolean(deferredPrompt);
export const onInstallAvailability = (fn) => listeners.add(fn);

export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  listeners.forEach((fn) => fn(false));
  return outcome === 'accepted';
}

/** Running as an installed app (no browser bar)? */
export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/** Removes saved photos from the phone (on logout). */
export async function clearPhotoCache() {
  try { if (typeof caches !== 'undefined') await caches.delete('dc-photos-v1'); } catch { /* ignore */ }
}
