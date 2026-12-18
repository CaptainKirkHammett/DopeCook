// Keeps the screen on in cooking mode (Screen Wake Lock API).
// Fails silently where unsupported. Browsers drop the lock when the tab is
// hidden, so it is re-requested when the page becomes visible again.

let sentinel = null;
let wanted = false;

async function acquire() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener?.('release', () => { sentinel = null; });
  } catch {
    sentinel = null; // e.g. battery saver, or not allowed
  }
}

document.addEventListener('visibilitychange', () => {
  if (wanted && !sentinel && document.visibilityState === 'visible') acquire();
});

export function keepScreenOn() {
  wanted = true;
  if (!sentinel) acquire();
}

export function releaseScreen() {
  wanted = false;
  const s = sentinel;
  sentinel = null;
  s?.release?.().catch(() => {});
}

export const wakeLockSupported = () => 'wakeLock' in navigator;
