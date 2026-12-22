// Minimal view registry and re-render loop.
//
// Kept separate from app.js so views can import navigate()/rerender() without
// an import cycle back through the module that registers them.
//
// The address is `#/<view>` plus whatever the view adds: a view with a
// `path()` names its own address (the study screen's is `study/<deck id>`), and
// its `params(parts)` turns the rest of an address back into enter() params.
// A view with a `leave()` is told when another view (or itself, opened afresh)
// takes over.

const views = new Map();
const aliases = new Map();
let active = null;
let mount = null;

export function register(view) {
  views.set(view.name, view);
}

/** Keep an old address working: `#/<from>` opens view `to` with `params`. */
export function alias(from, to, params = {}) {
  aliases.set(from, { name: to, params });
}

export function setMount(node) {
  mount = node;
}

export function current() {
  return active;
}

export function rerender() {
  if (!active || !mount) return;
  const scroll = window.scrollY;
  mount.innerHTML = active.render();
  if (active.afterRender) active.afterRender();
  // Re-rendering replaces the whole subtree; keep the viewport where it was
  // unless the view asked to start from the top.
  if (active.resetScroll) {
    window.scrollTo({ top: 0 });
    active.resetScroll = false;
  } else {
    window.scrollTo({ top: scroll });
  }
}

/** The hash of the active view: '' for home, else `#/<its path>`. */
export function activeHash() {
  if (!active || active.name === 'home') return '';
  return `#/${active.path ? active.path() : active.name}`;
}

/** Write the active view's address without adding a history entry. */
export function syncHash() {
  const hash = activeHash();
  if (window.location.hash !== hash) {
    window.history.replaceState(null, '', hash || window.location.pathname);
  }
}

export function navigate(name, params = {}) {
  const view = views.get(name);
  if (!view) return;
  if (active && active.leave) active.leave();
  active = view;
  active.resetScroll = true;
  if (active.enter) active.enter(params);
  syncHash();
  rerender();
}

function decode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** An address → the view to open and its params. Anything unknown is home. */
export function parseHash(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map(decode);
  const head = parts[0] || '';
  if (aliases.has(head)) {
    const target = aliases.get(head);
    if (views.has(target.name)) return { name: target.name, params: { ...target.params } };
  }
  const view = views.get(head);
  if (!view) return { name: 'home', params: {} };
  return { name: head, params: view.params ? view.params(parts.slice(1)) : {} };
}

/** Open whatever the address bar says. */
export function navigateFromHash() {
  const route = parseHash(window.location.hash);
  navigate(route.name, route.params);
}

export function routeFromHash() {
  return parseHash(window.location.hash).name;
}
