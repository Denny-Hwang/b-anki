// Registers the service worker (web/sw.js) that lets the app open offline.
//
// Loaded on its own from index.html, so the app starts the same whether or not
// this works. The worker serves the network first and only falls back to its
// offline copy, so registering it can never hold back a new deploy; see sw.js.

import { toast } from './ui.js';

/** Where service workers are allowed: https, or a local dev server. */
export function canRegister(nav = globalThis.navigator, secure = globalThis.isSecureContext) {
  return !!nav && 'serviceWorker' in nav && secure !== false;
}

export function registerServiceWorker(nav = globalThis.navigator) {
  if (!canRegister(nav)) return Promise.resolve(null);
  const hadWorker = !!nav.serviceWorker.controller;

  // Fires when a worker takes charge of this page: the first one once the
  // offline copy is complete, a later one once a new deploy's copy is.
  nav.serviceWorker.addEventListener('controllerchange', () => {
    toast(hadWorker
      ? '새 버전을 받았습니다 · 새로고침하면 적용됩니다'
      : '이제 오프라인에서도 열 수 있습니다');
  }, { once: true });

  // updateViaCache: 'none' — sw.js itself is always checked against the
  // server, so a new deploy's worker is noticed on the next visit.
  return nav.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .catch((err) => {
      console.warn('오프라인 준비를 하지 못했습니다', err);
      return null;
    });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // After load, so fetching the offline copy does not compete with first paint.
  if (document.readyState === 'complete') registerServiceWorker();
  else window.addEventListener('load', () => registerServiceWorker(), { once: true });
}
