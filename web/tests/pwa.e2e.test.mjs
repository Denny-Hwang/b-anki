// Offline and update behaviour in a real browser.
//
// Serves a copy of the built site from its own little server, so the test can
// take the network away (stop the server) and publish a new deploy (change the
// copy, restamp the worker, start the server again) — the two moments a
// service worker can get wrong.
//
//   python3 scripts/build_site.py
//   node web/tests/pwa.e2e.test.mjs [siteDir]

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = path.resolve(process.argv[2] || path.join(ROOT, '_site'));
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.png': 'image/png',
};

let passed = 0;
const failures = [];

function ok(label, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

// ---------- a site that can go away and come back changed ----------

const site = fs.mkdtempSync(path.join(os.tmpdir(), 'banki-pwa-e2e-'));
fs.cpSync(SOURCE, site, { recursive: true });

function handler(request, response) {
  const pathname = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = path.join(site, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
  if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    response.writeHead(404, { 'Content-Type': 'text/plain' });
    response.end('not found');
    return;
  }
  response.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  response.end(fs.readFileSync(file));
}

let server = null;
let port = 0;

async function startServer() {
  server = http.createServer(handler);
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  port = server.address().port; // the same port again after a restart
}

async function stopServer() {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  server = null;
}

function readStamp() {
  const source = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
  return JSON.parse(source.match(/\/\* build:begin \*\/(.*?)\/\* build:end \*\//s)[1]);
}

/** Publish a new deploy into the served copy: a visible change and a new stamp. */
function publish(newVersion, heading) {
  const home = path.join(site, 'js', 'views', 'home.js');
  const source = fs.readFileSync(home, 'utf8');
  if (!source.includes('무엇을 외워볼까요?')) throw new Error('home heading not found');
  fs.writeFileSync(home, source.replace('무엇을 외워볼까요?', heading));
  const worker = path.join(site, 'sw.js');
  fs.writeFileSync(worker, fs.readFileSync(worker, 'utf8').replace(readStamp().version, newVersion));
}

const siteCaches = (page) => page.evaluate(async () =>
  (await caches.keys()).filter((name) => name.startsWith('b-anki-site-')).sort());

/** Poll from here rather than in the page, so the condition can be async. */
async function eventually(condition, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

async function run() {
  await startServer();
  const base = `http://127.0.0.1:${port}/`;
  const first = readStamp();

  const browser = await chromium.launch(CHROMIUM_PATH ? { executablePath: CHROMIUM_PATH } : {});
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));

  // ---------- install ----------
  console.log('\n설치');
  await page.goto(base, { waitUntil: 'networkidle' });
  const manifest = await page.evaluate(async () =>
    (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
  ok('매니페스트를 읽을 수 있다', manifest.name === 'B-Anki' && manifest.display === 'standalone');

  ok('서비스 워커가 이 페이지를 맡는다',
    await eventually(() => page.evaluate(() => navigator.serviceWorker.controller !== null)));
  ok('이번 배포의 오프라인 사본 하나만 있다',
    JSON.stringify(await siteCaches(page)) === JSON.stringify([`b-anki-site-${first.version}`]),
    JSON.stringify(await siteCaches(page)));
  const kept = await page.evaluate(async (name) => (await (await caches.open(name)).keys()).length,
    `b-anki-site-${first.version}`);
  ok('사이트 파일이 모두 사본에 들어 있다', kept === first.files.length, `${kept} / ${first.files.length}`);

  // progress lives in localStorage; nothing below may touch it
  await page.evaluate(() => localStorage.setItem('banki.v1.user.오프라인학습자',
    JSON.stringify({ cards: { 'sample-verses 빌립보서 4:13': { repetitions: 3 } }, log: [], sessions: [] })));

  // ---------- offline ----------
  console.log('\n오프라인');
  await stopServer();
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.theme-card');
  ok('서버가 없어도 홈이 열린다', (await page.locator('#app').innerText()).includes('무엇을 외워볼까요?'));

  await page.locator('.theme-card').first().click();
  await page.waitForSelector('[data-act="start"]');
  await page.locator('[data-act="start"]').click();
  await page.waitForSelector('.location');
  ok('오프라인에서도 덱을 열어 학습을 시작할 수 있다',
    (await page.locator('#app').innerText()).includes('진행 0 /'));

  // ---------- a new deploy ----------
  console.log('\n새 배포');
  publish('feedfacefeedface', '새 배포가 보입니다');
  await startServer();
  await page.goto(base, { waitUntil: 'networkidle' });
  ok('온라인이면 옛 사본이 아니라 새 배포가 바로 보인다',
    (await page.locator('#app').innerText()).includes('새 배포가 보입니다'),
    (await page.locator('#app').innerText()).slice(0, 80));

  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration) await registration.update();
  });
  ok('새 워커가 옛 오프라인 사본을 지우고 새 사본만 남긴다',
    await eventually(async () =>
      JSON.stringify(await siteCaches(page)) === JSON.stringify(['b-anki-site-feedfacefeedface'])),
    JSON.stringify(await siteCaches(page)));

  const progress = await page.evaluate(() => localStorage.getItem('banki.v1.user.오프라인학습자'));
  ok('워커가 바뀌어도 저장된 진도는 그대로다',
    !!progress && JSON.parse(progress).cards['sample-verses 빌립보서 4:13'].repetitions === 3);

  await stopServer();
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.theme-card');
  ok('다시 오프라인이 되면 새 배포의 사본이 열린다',
    (await page.locator('#app').innerText()).includes('새 배포가 보입니다'));

  ok('자바스크립트 오류가 없다', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
}

run()
  .catch((err) => {
    console.error(err);
    failures.push(String(err));
  })
  .finally(async () => {
    if (server) await stopServer();
    fs.rmSync(site, { recursive: true, force: true });
    console.log(`\n${passed} passed, ${failures.length} failed`);
    if (failures.length) {
      failures.forEach((f) => console.error(`  ✗ ${f}`));
      process.exit(1);
    }
    process.exit(0);
  });
