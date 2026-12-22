// The installable, offline-capable side of the app, without a browser:
// the manifest and icons the build ships, the registration, and the service
// worker itself run against a stand-in for the browser's caches and network.
//
// The worker under test is the one scripts/build_site.py stamps, so the file
// list and version are the real ones.
//
//   node web/tests/pwa.test.mjs

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-pwa-'));
execFileSync('python3', [path.join(ROOT, 'scripts', 'build_site.py'), '--out', SITE], { stdio: 'pipe' });

const SCOPE = 'https://example.test/b-anki/';
const read = (rel) => fs.readFileSync(path.join(SITE, rel));
const workerSource = read('sw.js').toString('utf8');
const stamp = JSON.parse(workerSource.match(/\/\* build:begin \*\/(.*?)\/\* build:end \*\//s)[1]);
const SITE_CACHE = `b-anki-site-${stamp.version}`;

let checks = 0;
const failures = [];

async function test(name, fn) {
  checks++;
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(`${name}\n    ${String(err.stack || err.message).split('\n').slice(0, 6).join('\n    ')}`);
    console.log(`  ✗ ${name}`);
  }
}

// ---------- a stand-in browser for the worker ----------

const urlOf = (request) => (typeof request === 'string' ? request : request.url);
const bare = (url) => url.split('#')[0].split('?')[0];

/**
 * Caches, a network and the worker globals. `server` maps an address to what
 * the site answers there; anything else is a 404. `net` switches the network
 * off, slows it down or makes the server fail.
 */
function makeWorld() {
  const world = {
    server: new Map(),
    stores: new Map(),
    net: { online: true, delayMs: 0, status: 200 },
    calls: [],
    listeners: {},
    skippedWaiting: false,
    claimed: false,
    timeoutMs: null,
  };

  class FakeCache {
    constructor() { this.entries = new Map(); }

    async addAll(requests) {
      const fetched = await Promise.all(requests.map(async (request) => {
        const response = await world.fetch(request);
        if (!response.ok) throw new TypeError(`addAll: ${urlOf(request)} → ${response.status}`);
        return [urlOf(request), response];
      }));
      fetched.forEach(([url, response]) => this.entries.set(url, response));
    }

    async match(request, { ignoreSearch = false } = {}) {
      const wanted = urlOf(request);
      for (const [url, response] of this.entries) {
        if (url === wanted || (ignoreSearch && bare(url) === bare(wanted))) return response.clone();
      }
      return undefined;
    }

    async put(request, response) { this.entries.set(urlOf(request), response); }

    async keys() { return [...this.entries.keys()]; }
  }

  world.caches = {
    async open(name) {
      if (!world.stores.has(name)) world.stores.set(name, new FakeCache());
      return world.stores.get(name);
    },
    async keys() { return [...world.stores.keys()]; },
    async delete(name) { return world.stores.delete(name); },
  };

  world.fetch = async (request, init = {}) => {
    const url = urlOf(request);
    world.calls.push({ url, cache: init.cache || request.cache || 'default' });
    if (world.net.delayMs) await new Promise((resolve) => setTimeout(resolve, world.net.delayMs));
    if (!world.net.online) throw new TypeError('Failed to fetch');
    if (world.net.status >= 500) return new Response('server error', { status: world.net.status });
    const key = bare(url);
    if (!world.server.has(key)) return new Response('not found', { status: 404 });
    return new Response(world.server.get(key), { status: 200 });
  };

  /** Run a worker source in this world, as the browser does on registration. */
  world.load = (source) => {
    world.listeners = {};
    const self = {
      addEventListener: (type, handler) => { world.listeners[type] = handler; },
      registration: { scope: SCOPE },
      location: new URL(SCOPE),
      skipWaiting: async () => { world.skippedWaiting = true; },
      clients: { claim: async () => { world.claimed = true; } },
    };
    vm.runInNewContext(source, {
      self,
      caches: world.caches,
      fetch: world.fetch,
      Request,
      Response,
      URL,
      Promise,
      // a test can shorten the worker's patience with a slow network
      setTimeout: (fn, ms) => setTimeout(fn, world.timeoutMs === null ? ms : world.timeoutMs),
      clearTimeout,
    });
  };

  const lifecycle = async (type) => {
    let pending = Promise.resolve();
    world.listeners[type]({ waitUntil: (promise) => { pending = promise; } });
    await pending;
  };
  world.install = () => lifecycle('install');
  world.activate = () => lifecycle('activate');

  /** Dispatch a fetch event. Resolves to the worker's response, or null if it stood aside. */
  world.request = async (url, { method = 'GET', mode = 'cors' } = {}) => {
    let answer = null;
    world.listeners.fetch({
      request: { url, method, mode, cache: 'default' },
      respondWith: (promise) => { answer = promise; },
    });
    return answer;
  };

  return world;
}

/** Put the built site on a world's server, as deployed under SCOPE. */
function deploy(world, changes = {}) {
  world.server.clear();
  stamp.files.forEach((file) => {
    const rel = file === './' ? 'index.html' : decodeURIComponent(file);
    world.server.set(new URL(file, SCOPE).href, read(rel).toString('utf8'));
  });
  Object.entries(changes).forEach(([file, body]) => {
    world.server.set(new URL(file, SCOPE).href, body);
  });
}

/** A world with the stamped worker installed and in charge. */
async function installedWorld() {
  const world = makeWorld();
  deploy(world);
  world.load(workerSource);
  await world.install();
  await world.activate();
  world.calls.length = 0;
  return world;
}

const at = (file) => new URL(file, SCOPE).href;
const text = async (response) => (response ? response.text() : null);

// ---------- what the build ships ----------

console.log('\nmanifest · icons · page');

const manifest = JSON.parse(read('manifest.webmanifest').toString('utf8'));
const html = read('index.html').toString('utf8');

/** Width, height and the alpha of the top-left pixel of a PNG our generator wrote. */
function pngInfo(buffer) {
  assert.equal(buffer.subarray(1, 4).toString('latin1'), 'PNG');
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colourType = buffer[25];
  let offset = 8;
  const data = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const kind = buffer.subarray(offset + 4, offset + 8).toString('latin1');
    if (kind === 'IDAT') data.push(buffer.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  // filter byte, then RGBA of the first pixel
  return { width, height, colourType, cornerAlpha: raw[4], centre: raw.subarray(
    (Math.floor(height / 2)) * (1 + width * 4) + 1 + Math.floor(width / 2) * 4,
    (Math.floor(height / 2)) * (1 + width * 4) + 1 + Math.floor(width / 2) * 4 + 4) };
}

await test('the manifest makes the app installable', () => {
  assert.equal(manifest.name, 'B-Anki');
  assert.ok(manifest.short_name && manifest.short_name.length <= 12);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'ko');
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  const has = (size, purpose) => manifest.icons.some((i) => i.sizes === size && i.purpose === purpose
    && i.type === 'image/png');
  assert.ok(has('192x192', 'any'), '192 icon');
  assert.ok(has('512x512', 'any'), '512 icon');
  assert.ok(has('512x512', 'maskable'), 'maskable icon');
});

await test('every address in the manifest is relative, so it works under /b-anki/', () => {
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  manifest.icons.forEach((icon) => assert.ok(!/^(\/|[a-z]+:)/i.test(icon.src), icon.src));
});

await test('each icon exists and is the size the manifest says', () => {
  manifest.icons.forEach((icon) => {
    const info = pngInfo(read(icon.src));
    const [width, height] = icon.sizes.split('x').map(Number);
    assert.deepEqual([info.width, info.height], [width, height], icon.src);
    assert.equal(info.colourType, 6, `${icon.src} should be RGBA`);
  });
});

await test('maskable and Apple icons fill the square; the others have clear corners', () => {
  manifest.icons.forEach((icon) => {
    const { cornerAlpha } = pngInfo(read(icon.src));
    assert.equal(cornerAlpha, icon.purpose === 'maskable' ? 255 : 0, icon.src);
  });
  const apple = pngInfo(read('icons/apple-touch-icon.png'));
  assert.deepEqual([apple.width, apple.height, apple.cornerAlpha], [180, 180, 255]);
});

await test('the page links the manifest, the Apple icon and the registration', () => {
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  const apple = html.match(/<link rel="apple-touch-icon" href="\.\/([^"]+)">/);
  assert.ok(apple && fs.existsSync(path.join(SITE, apple[1])), 'apple-touch-icon');
  assert.match(html, /<script type="module" src="\.\/js\/pwa\.js"><\/script>/);
  assert.match(html, /<meta name="theme-color"/);
});

await test('the shipped worker is stamped with relative addresses only', () => {
  assert.match(stamp.version, /^[0-9a-f]{16}$/);
  assert.equal(stamp.files[0], './');
  stamp.files.forEach((file) => assert.ok(!/^(\/|[a-z]+:)/i.test(file), file));
  stamp.files.slice(1).forEach((file) => {
    assert.ok(fs.existsSync(path.join(SITE, decodeURIComponent(file))), file);
  });
  assert.ok(!stamp.files.includes('sw.js'), 'the worker must not cache itself');
});

// ---------- registration ----------

console.log('\nregistration');

const pwa = await import('../js/pwa.js');

function fakeNavigator({ controller = null, fail = false } = {}) {
  const nav = {
    registered: [],
    listeners: {},
    serviceWorker: {
      controller,
      addEventListener: (type, handler) => { nav.listeners[type] = handler; },
      register: (url, options) => {
        nav.registered.push({ url, options });
        return fail ? Promise.reject(new Error('blocked')) : Promise.resolve({ scope: SCOPE });
      },
    },
  };
  return nav;
}

await test('the worker is registered relative to the page and never from the HTTP cache', async () => {
  const nav = fakeNavigator();
  const registration = await pwa.registerServiceWorker(nav);
  assert.deepEqual(nav.registered, [{ url: './sw.js', options: { updateViaCache: 'none' } }]);
  assert.equal(registration.scope, SCOPE);
});

await test('browsers without service workers, and insecure pages, are left alone', async () => {
  assert.equal(pwa.canRegister({}, true), false);
  assert.equal(pwa.canRegister(fakeNavigator(), false), false);
  assert.equal(pwa.canRegister(fakeNavigator(), true), true);
  assert.equal(await pwa.registerServiceWorker({}), null);
});

await test('a registration that fails does not break the app', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await pwa.registerServiceWorker(fakeNavigator({ fail: true })), null);
  } finally {
    console.warn = warn;
  }
});

// ---------- the worker ----------

console.log('\nservice worker · install and update');

await test('installing keeps the whole deploy, fetched past the HTTP cache', async () => {
  const world = makeWorld();
  deploy(world);
  world.load(workerSource);
  await world.install();
  const kept = await (await world.caches.open(SITE_CACHE)).keys();
  assert.deepEqual(kept.sort(), stamp.files.map(at).sort());
  assert.ok(world.calls.every((call) => call.cache === 'reload'), 'install must bypass the HTTP cache');
  assert.equal(world.skippedWaiting, true);
});

await test('an install that cannot get every file keeps nothing', async () => {
  const world = makeWorld();
  deploy(world);
  world.server.delete(at('js/app.js'));
  world.load(workerSource);
  await assert.rejects(world.install());
  assert.deepEqual(await (await world.caches.open(SITE_CACHE)).keys(), []);
  assert.equal(world.skippedWaiting, false);
});

await test('activating drops older offline copies and nothing else', async () => {
  const world = makeWorld();
  deploy(world);
  await (await world.caches.open('b-anki-site-0000older')).put(at('./'), new Response('old'));
  await (await world.caches.open('b-anki-cdn-v1')).put('https://cdn.jsdelivr.net/x.css', new Response('font'));
  await (await world.caches.open('another-app')).put('https://example.test/', new Response('theirs'));
  world.load(workerSource);
  await world.install();
  await world.activate();
  assert.deepEqual((await world.caches.keys()).sort(), ['another-app', 'b-anki-cdn-v1', SITE_CACHE].sort());
  assert.equal(world.claimed, true);
});

await test('a new deploy replaces the offline copy as a whole', async () => {
  const world = await installedWorld();
  // deploy 2: one file changes, and the build stamps a new version
  deploy(world, { 'js/app.js': '// deploy 2' });
  const next = workerSource.replace(stamp.version, 'feedfacefeedface');
  world.load(next);
  await world.install();
  await world.activate();
  assert.deepEqual(await world.caches.keys(), ['b-anki-site-feedfacefeedface']);
  world.net.online = false;
  assert.equal(await text(await world.request(at('js/app.js'))), '// deploy 2');
  assert.equal(await text(await world.request(at('styles/app.css'))), read('styles/app.css').toString('utf8'));
});

console.log('\nservice worker · online');

await test('online, the network answers — even when an older copy is kept', async () => {
  const world = await installedWorld();
  // a deploy the worker has not caught up with yet
  deploy(world, { 'js/app.js': '// newer than the cache', './': '<!-- newer page -->' });
  assert.equal(await text(await world.request(at('js/app.js'))), '// newer than the cache');
  assert.equal(await text(await world.request(at('./'), { mode: 'navigate' })), '<!-- newer page -->');
});

await test('the app\'s files are revalidated with the server, not taken from the HTTP cache', async () => {
  const world = await installedWorld();
  await world.request(at('js/app.js'));
  await world.request(at('data/decks.json'));
  assert.deepEqual(world.calls.map((call) => call.cache), ['no-cache', 'no-cache']);
});

await test('fetching online never rewrites the offline copy', async () => {
  const world = await installedWorld();
  deploy(world, { 'js/app.js': '// newer than the cache' });
  await world.request(at('js/app.js'));
  world.net.online = false;
  assert.equal(await text(await world.request(at('js/app.js'))), read('js/app.js').toString('utf8'));
});

await test('a missing file is a 404, not an old copy of something else', async () => {
  const world = await installedWorld();
  const response = await world.request(at('data/no-such-deck.csv'));
  assert.equal(response.status, 404);
});

await test('when the server is failing, the kept copy is used', async () => {
  const world = await installedWorld();
  world.net.status = 503;
  assert.equal(await text(await world.request(at('styles/app.css'))), read('styles/app.css').toString('utf8'));
  const unknown = await world.request(at('data/no-such-deck.csv'));
  assert.equal(unknown.status, 503);
});

await test('a network that is too slow gives way to the kept copy', async () => {
  const world = await installedWorld();
  world.timeoutMs = 5;
  world.net.delayMs = 80;
  deploy(world, { 'js/app.js': '// arrives too late' });
  assert.equal(await text(await world.request(at('js/app.js'))), read('js/app.js').toString('utf8'));
  // nothing kept for this address: wait for the network rather than fail
  world.server.set(at('data/extra.csv'), 'late but there');
  assert.equal(await text(await world.request(at('data/extra.csv'))), 'late but there');
});

console.log('\nservice worker · offline');

await test('offline, every file of the deploy is served from the kept copy', async () => {
  const world = await installedWorld();
  world.net.online = false;
  for (const file of stamp.files) {
    const response = await world.request(at(file));
    assert.ok(response && response.ok, file);
  }
});

await test('deck files are found by the address the app asks for', async () => {
  const world = await installedWorld();
  world.net.online = false;
  const registry = JSON.parse(read('data/decks.json').toString('utf8'));
  for (const deck of registry.decks) {
    for (const file of deck.files) {
      // datasets.js: `${DATA_ROOT}/${encodeURIComponent(file)}`
      const response = await world.request(at(`./data/${encodeURIComponent(file)}`));
      assert.equal(await text(response), read(`data/${file}`).toString('utf8'), file);
    }
  }
});

await test('offline, any page address inside the app opens the app', async () => {
  const world = await installedWorld();
  world.net.online = false;
  const page = read('index.html').toString('utf8');
  assert.equal(await text(await world.request(at('./'), { mode: 'navigate' })), page);
  assert.equal(await text(await world.request(at('./?source=pwa'), { mode: 'navigate' })), page);
  assert.equal(await text(await world.request(at('index.html'), { mode: 'navigate' })), page);
  assert.equal(await text(await world.request(at('somewhere/else'), { mode: 'navigate' })), page);
});

await test('offline, a file that was never part of the deploy fails cleanly', async () => {
  const world = await installedWorld();
  world.net.online = false;
  const response = await world.request(at('data/no-such-deck.csv'));
  assert.equal(response.type, 'error');
});

console.log('\nservice worker · what it leaves alone');

await test('only GET requests inside the app are handled', async () => {
  const world = await installedWorld();
  assert.equal(await world.request(at('js/app.js'), { method: 'POST' }), null);
  assert.equal(await world.request('https://example.test/other-site/page.js'), null);
  assert.equal(await world.request('https://elsewhere.test/b-anki/js/app.js'), null);
  assert.deepEqual(world.calls, []);
});

await test('pinned CDN files are kept after the first fetch', async () => {
  const world = await installedWorld();
  const font = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/x.css';
  world.server.set(font, '@font-face{}');
  assert.equal(await text(await world.request(font, { mode: 'no-cors' })), '@font-face{}');
  world.net.online = false;
  assert.equal(await text(await world.request(font, { mode: 'no-cors' })), '@font-face{}');
  assert.equal(world.calls.length, 1);
  // and one never fetched fails without throwing inside the worker
  const missing = await world.request('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
  assert.equal(missing.type, 'error');
});

await test('served unbuilt, the worker keeps nothing and only passes requests through', async () => {
  const source = fs.readFileSync(path.join(ROOT, 'web', 'sw.js'), 'utf8');
  const world = makeWorld();
  deploy(world);
  world.load(source);
  await world.install();
  await world.activate();
  assert.deepEqual(await (await world.caches.open('b-anki-site-dev')).keys(), []);
  assert.equal(await text(await world.request(at('js/app.js'))), read('js/app.js').toString('utf8'));
  world.net.online = false;
  assert.equal((await world.request(at('js/app.js'))).type, 'error');
});

fs.rmSync(SITE, { recursive: true, force: true });

console.log('');
if (failures.length) {
  console.error(`${failures.length} of ${checks} PWA checks failed:\n`);
  failures.forEach((f) => console.error(`  ✗ ${f}\n`));
  process.exit(1);
}
console.log(`✓ all ${checks} PWA checks pass`);
