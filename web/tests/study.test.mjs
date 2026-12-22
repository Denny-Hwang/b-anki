// The one study screen, without a browser: the registry-driven parts (which
// deck opens, which modes it offers, the screen's address) and the screen
// itself rendered to a string for each card type.
//
// The registry is the one scripts/build_site.py ships, built straight from
// data/ by banki/decks.py, and the CSVs are read from data/ too, so these
// checks run against the real decks.
//
//   node web/tests/study.test.mjs

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---------- a stand-in for the browser ----------
// The modules only touch these when called, except the verse adapter, which
// listens for visibilitychange as it loads — so the stand-ins come first.

const memory = new Map();
const location = { hash: '', pathname: '/' };
globalThis.window = {
  localStorage: {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  },
  location,
  history: {
    replaceState(_state, _title, url) { location.hash = url.startsWith('#') ? url : ''; },
  },
  scrollY: 0,
  scrollTo() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
};
globalThis.document = {
  hidden: false,
  addEventListener() {},
  getElementById: () => null,
  querySelectorAll: () => [],
  documentElement: { dataset: {}, style: { setProperty() {} } },
};
globalThis.fetch = async (url) => {
  const file = path.join(ROOT, decodeURIComponent(String(url).replace(/^\.\//, '')));
  if (!fs.existsSync(file)) return { ok: false, status: 404, text: async () => '' };
  const body = fs.readFileSync(file, 'utf8');
  return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
};

const decks = await import('../js/lib/decks.js');
const storage = await import('../js/lib/storage.js');
const router = await import('../js/router.js');
const shell = await import('../js/study/shell.js');
const modes = await import('../js/study/modes.js');
const { default: studyView, ADAPTERS } = await import('../js/views/study.js');
const { parseCsv } = await import('../js/lib/csv.js');

const registry = JSON.parse(execFileSync('python3', ['-c', [
  'import json, sys',
  `sys.path.insert(0, ${JSON.stringify(ROOT)})`,
  'from banki import config, decks',
  'print(json.dumps(decks.build_registry(config.DATA_DIR), ensure_ascii=False))',
].join('\n')], { encoding: 'utf8' }));

let checks = 0;
const failures = [];

async function test(name, fn) {
  checks++;
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(`${name}\n    ${String(err.message).split('\n').join('\n    ')}`);
    console.log(`  ✗ ${name}`);
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const count = (text, needle) => text.split(needle).length - 1;
/** A nested template interpolated without raw() shows up as escaped markup. */
const assertNoLeakedMarkup = (page) => {
  const at = page.search(/&lt;\/?(?:p|div|span|button|select|option|optgroup|label|input)\b/);
  assert.equal(at, -1, `escaped markup: ${page.slice(Math.max(0, at - 40), at + 80)}`);
};
const { shared } = shell;

// A learner whose progress was saved before decks, under the CSV's file name.
// Installing the registry must move it, and the study screen must then find it.
storage.getOrCreateUser('옛학습자');
storage.importAll({
  format: 'b-anki-backup',
  version: 1,
  users: [{
    name: '옛학습자',
    cards: {
      'sample_verses.csv 빌립보서 4:13': {
        ease: 2.5, interval_days: 1, repetitions: 1,
        last_reviewed: '2026-01-01', due_date: '2026-01-02', lapses: 0,
      },
    },
    log: [],
    sessions: [],
  }],
});

decks.useRegistry(registry);

// ---------- the registry drives the screen ----------

console.log('\nregistry → screen');

await test('every card type in the registry has an adapter', () => {
  Object.keys(registry.card_types).forEach((type) => {
    const adapter = ADAPTERS[type];
    assert.ok(adapter, `no adapter for ${type}`);
    assert.equal(adapter.type, type);
    ['enter', 'onDeck', 'render', 'onAction'].forEach((method) => {
      assert.equal(typeof adapter[method], 'function', `${type}.${method}`);
    });
  });
});

await test('every card type is served by the study route', () => {
  Object.entries(registry.card_types).forEach(([type, spec]) => {
    assert.equal(spec.view, 'study', type);
  });
});

await test('the mode table names exactly the registry\'s modes, in order', () => {
  Object.entries(registry.card_types).forEach(([type, spec]) => {
    assert.deepEqual(modes.modesOfType(type).map((m) => m.value), spec.modes, type);
    modes.modesOfType(type).forEach((m) => {
      assert.ok(m.label && m.jump, `${type}/${m.value} needs a label and a jump label`);
    });
  });
});

await test('each adapter\'s usual mode is one of its card type\'s modes', () => {
  Object.entries(ADAPTERS).forEach(([type, adapter]) => {
    assert.ok(registry.card_types[type].modes.includes(adapter.defaultMode), type);
  });
});

await test('a deck that lists fewer modes offers only those', () => {
  const deck = { ...decks.getDeck('sample-verses'), modes: ['암송', '받아쓰기'] };
  assert.deepEqual(modes.modesForDeck(deck).map((m) => m.value), ['암송', '받아쓰기']);
  assert.equal(shell.chooseMode(deck, '학습', '학습'), '암송');
  assert.equal(shell.chooseMode(deck, '받아쓰기', '학습'), '받아쓰기');
});

await test('a mode the table does not know still shows, under its own name', () => {
  const deck = { ...decks.getDeck('sample-verses'), modes: ['학습', '새 모드'] };
  assert.deepEqual(modes.modesForDeck(deck).map((m) => m.label), ['학습', '새 모드']);
});

await test('the picked mode is kept only while the deck offers it', () => {
  const verse = decks.getDeck('sample-verses');
  const qa = decks.getDeck('pcusa-constitution-quiz');
  assert.equal(shell.chooseMode(verse, '암송', '학습'), '암송');
  assert.equal(shell.chooseMode(verse, '', '학습'), '학습');
  assert.equal(shell.chooseMode(qa, '암송', '객관식'), '객관식');
});

await test('a link opens the deck it names, else the type\'s default, else the first deck', () => {
  assert.equal(shell.resolveDeck({ deck: 'bible-books-nt' }).id, 'bible-books-nt');
  assert.equal(shell.resolveDeck({ type: 'qa' }).id, 'pcusa-constitution-quiz');
  assert.equal(shell.resolveDeck({ type: 'sequence' }).id, 'bible-books-ot');
  assert.equal(shell.resolveDeck({ deck: 'sample-verses', type: 'qa' }).id, 'sample-verses');
  assert.equal(shell.resolveDeck({ deck: 'no-such-deck' }).id, registry.decks[0].id);
  assert.equal(shell.resolveDeck({}).id, registry.decks[0].id);
});

await test('the deck picker groups every deck by card type', () => {
  const groups = shell.deckGroups();
  assert.deepEqual(groups.map((g) => g.type), ['verse', 'sequence', 'qa']);
  assert.deepEqual(groups.flatMap((g) => g.decks.map((d) => d.id)), registry.decks.map((d) => d.id));
});

// ---------- addresses ----------

console.log('\naddresses');

const homeView = { name: 'home', render: () => 'HOME' };
const mount = { innerHTML: '' };
router.register(homeView);
router.register(studyView);
router.alias('verse', 'study', { type: 'verse' });
router.alias('ordering', 'study', { type: 'sequence' });
router.alias('quiz', 'study', { type: 'qa' });
router.setMount(mount);

await test('#/study/<deck id> names a deck', () => {
  assert.deepEqual(router.parseHash('#/study/bible-books-66'),
    { name: 'study', params: { deck: 'bible-books-66' } });
  assert.deepEqual(router.parseHash('#/study'), { name: 'study', params: {} });
  assert.deepEqual(router.parseHash(`#/${shell.studyPath('덱 이름')}`),
    { name: 'study', params: { deck: '덱 이름' } });
});

await test('addresses of the three old screens open the study screen', () => {
  assert.deepEqual(router.parseHash('#/verse'), { name: 'study', params: { type: 'verse' } });
  assert.deepEqual(router.parseHash('#/ordering'), { name: 'study', params: { type: 'sequence' } });
  assert.deepEqual(router.parseHash('#/quiz'), { name: 'study', params: { type: 'qa' } });
});

await test('anything else is home', () => {
  assert.deepEqual(router.parseHash(''), { name: 'home', params: {} });
  assert.deepEqual(router.parseHash('#/nowhere/at/all'), { name: 'home', params: {} });
  assert.deepEqual(router.parseHash('#/%E0%A4%A'), { name: 'home', params: {} });
});

// ---------- the screen, for each card type ----------

console.log('\nscreen');

await test('a verse deck opens with its modes and the one deck picker', async () => {
  router.navigate('study', { type: 'verse' });
  await settle();
  const page = mount.innerHTML;
  assert.equal(location.hash, '#/study/kpccw-2026-verses');
  assert.equal(shared.mode, '학습');
  assert.equal(count(page, 'id="study-deck"'), 1);
  registry.decks.forEach((deck) => assert.ok(page.includes(`value="${deck.id}"`), deck.id));
  assert.equal(count(page, '<optgroup'), 3);
  assert.equal(count(page, 'data-act="mode"'), 4);
  assert.ok(page.includes('kpccw 2026 성경암송'));
  assert.ok(page.includes('시작하기'));
  assertNoLeakedMarkup(page);
});

await test('the name is shared, trimmed and remembered', () => {
  studyView.onChange('name', { value: '  옛학습자 ' });
  assert.equal(shared.userName, '옛학습자');
  assert.equal(storage.getPrefs().lastUser, '옛학습자');
});

await test('another deck of the same type keeps the mode and moves the address', async () => {
  studyView.onAction('mode', { dataset: { value: '받아쓰기' } });
  studyView.onChange('deck', { value: 'sample-verses' });
  await settle();
  assert.equal(shared.deckId, 'sample-verses');
  assert.equal(shared.mode, '받아쓰기');
  assert.equal(location.hash, '#/study/sample-verses');
  assert.ok(mount.innerHTML.includes('전체 10구절'));
});

await test('progress saved under the old file name shows up on the deck', () => {
  // The card above was due long ago, so the setup screen announces it.
  assert.ok(mount.innerHTML.includes('오늘 복습할 카드 1개'), 'due card not announced');
});

await test('studying a verse saves under the deck id', async () => {
  studyView.onAction('mode', { dataset: { value: '학습' } });
  studyView.onAction('start', {});
  await settle();
  const rows = parseCsv(fs.readFileSync(path.join(ROOT, 'data', 'sample_verses.csv'), 'utf8'));
  assert.ok(mount.innerHTML.includes('진행 0 / 10'));
  assertNoLeakedMarkup(mount.innerHTML);
  studyView.onAction('done', { dataset: { rating: '3' } });
  const record = storage.exportAll().users.find((u) => u.name === '옛학습자');
  const keys = Object.keys(record.cards);
  assert.ok(keys.every((key) => key.startsWith('sample-verses ')), JSON.stringify(keys));
  assert.ok(keys.some((key) => rows.some((r) => key === `sample-verses ${r.location}`)));
  assert.ok(mount.innerHTML.includes('진행 1 / 10'));
});

await test('a question deck opens in the same screen, on its own usual mode', async () => {
  studyView.onChange('deck', { value: 'pcusa-constitution-quiz' });
  await settle();
  const page = mount.innerHTML;
  assert.equal(location.hash, '#/study/pcusa-constitution-quiz');
  assert.equal(shared.mode, '객관식');
  assert.equal(shared.userName, '옛학습자');
  assert.equal(count(page, 'data-act="mode"'), 3);
  assert.equal(count(page, 'data-act="category"'), 6);
  assert.ok(page.includes('🚀 학습 시작'));
  assertNoLeakedMarkup(page);
  studyView.onAction('read', {});
  assert.ok(count(mount.innerHTML, 'class="readitem"') >= 30);
  assert.equal(count(mount.innerHTML, 'id="study-search"'), 1);
  assertNoLeakedMarkup(mount.innerHTML);
  studyView.onAction('back-setup', {});
  studyView.onAction('start', {});
  assert.equal(count(mount.innerHTML, 'data-act="pick"'), 4);
  assertNoLeakedMarkup(mount.innerHTML);
});

await test('a sequence deck opens in the same screen and plays the picked deck', async () => {
  studyView.onChange('deck', { value: 'bible-books-66' });
  await settle();
  assert.equal(shared.mode, '클릭 배열');
  assert.equal(count(mount.innerHTML, 'data-act="mode"'), 2);
  assert.ok(mount.innerHTML.includes('🎮 게임 시작'));
  assertNoLeakedMarkup(mount.innerHTML);
  studyView.onAction('read', {});
  await settle();
  assert.equal(count(mount.innerHTML, 'class="readitem"'), 66);
  assert.equal(count(mount.innerHTML, 'data-act="read-jump"'), 66 * 2);
  assertNoLeakedMarkup(mount.innerHTML);
  studyView.onAction('back-setup', {});
  studyView.onAction('start', {});
  await settle();
  assert.equal(count(mount.innerHTML, 'data-act="pick"'), 66);
  assertNoLeakedMarkup(mount.innerHTML);
});

await test('an old address lands on that type\'s default deck', async () => {
  const route = router.parseHash('#/quiz');
  router.navigate(route.name, route.params);
  await settle();
  assert.equal(location.hash, '#/study/pcusa-constitution-quiz');
  assert.equal(shared.userName, '옛학습자');
});

await test('a deck id nobody has opens the first deck rather than a blank screen', async () => {
  router.navigate('study', { deck: 'no-such-deck' });
  await settle();
  assert.equal(shared.deckId, registry.decks[0].id);
  assert.ok(mount.innerHTML.includes('시작하기'));
});

// A deck's CSV is fetched when 시작하기 is pressed. If the learner has moved on
// before it arrives, the answer belongs to a screen that is no longer there.
const sessionsOf = (name) => storage.exportAll().users.find((u) => u.name === name).sessions;

await test('a start still loading when another card type is opened starts nothing', async () => {
  router.navigate('study', { deck: 'sample-verses' });
  await settle();
  const before = sessionsOf('옛학습자').length;
  studyView.onAction('mode', { dataset: { value: '받아쓰기' } });
  studyView.onAction('start', {});                           // the CSV is on its way…
  studyView.onChange('deck', { value: 'bible-books-nt' });   // …and the learner picks a sequence deck
  await settle();
  const sessions = sessionsOf('옛학습자');
  assert.equal(sessions.length, before, JSON.stringify(sessions.slice(before)));
  assert.ok(!sessions.some((session) => session.set_name === 'bible-books-nt'));
  assert.ok(mount.innerHTML.includes('🎮 게임 시작'), 'the sequence setup should still be showing');
});

await test('a start still loading when another deck of the same type is picked starts nothing', async () => {
  router.navigate('study', { deck: 'sample-verses' });
  await settle();
  const before = sessionsOf('옛학습자').length;
  studyView.onAction('start', {});
  studyView.onChange('deck', { value: 'kpccw-2026-verses' });
  await settle();
  assert.equal(sessionsOf('옛학습자').length, before);
  assert.ok(mount.innerHTML.includes('시작하기'), 'the setup of the newly picked deck should be showing');
  assert.ok(!mount.innerHTML.includes('진행 0 /'));
});

await test('a sequence game still loading when another deck is picked does not start', async () => {
  router.navigate('study', { deck: 'bible-books-ot' });
  await settle();
  studyView.onAction('start', {});
  studyView.onChange('deck', { value: 'bible-books-nt' });
  await settle();
  assert.equal(count(mount.innerHTML, 'data-act="pick"'), 0);
  assert.ok(mount.innerHTML.includes('🎮 게임 시작'));
  studyView.onAction('start', {});
  await settle();
  assert.equal(count(mount.innerHTML, 'data-act="pick"'), 27, 'the picked deck should play');
});

await test('a start still loading when the learner goes home starts nothing', async () => {
  router.navigate('study', { deck: 'sample-verses' });
  await settle();
  const before = sessionsOf('옛학습자').length;
  studyView.onAction('start', {});
  router.navigate('home');
  await settle();
  assert.equal(sessionsOf('옛학습자').length, before);
  assert.equal(mount.innerHTML, 'HOME');
});

await test('home has no address of its own', () => {
  router.navigate('home');
  assert.equal(location.hash, '');
  assert.equal(mount.innerHTML, 'HOME');
});

console.log('');
if (failures.length) {
  console.error(`${failures.length} of ${checks} study screen checks failed:\n`);
  failures.forEach((f) => console.error(`  ✗ ${f}\n`));
  process.exit(1);
}
console.log(`✓ all ${checks} study screen checks pass`);
