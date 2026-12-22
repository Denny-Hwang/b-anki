// The deck model in the browser: the registry helpers and moving saved progress
// from the old file-name keys to deck ids.
//
// The registry is the one scripts/build_site.py ships, built straight from
// data/ by banki/decks.py, so these checks run against the real decks.
//
//   node web/tests/decks.test.mjs

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as decks from '../js/lib/decks.js';
import * as storage from '../js/lib/storage.js';
import { parseCsv } from '../js/lib/csv.js';

// storage.js reads window.localStorage when it is called, so an in-memory
// stand-in set here covers every call below.
const memory = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  },
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const registry = JSON.parse(execFileSync('python3', ['-c', [
  'import json, sys',
  `sys.path.insert(0, ${JSON.stringify(ROOT)})`,
  'from banki import config, decks',
  'print(json.dumps(decks.build_registry(config.DATA_DIR), ensure_ascii=False))',
].join('\n')], { encoding: 'utf8' }));

let checks = 0;
const failures = [];

function test(name, fn) {
  checks++;
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split('\n').join('\n    ')}`);
    console.log(`  ✗ ${name}`);
  }
}

/** A learner as storage.js saved them before decks existed. */
function legacyLearner(name, cards, log = [], sessions = []) {
  storage.getOrCreateUser(name);
  storage.importAll({
    format: 'b-anki-backup',
    version: 1,
    users: [{ name, cards, log, sessions }],
  });
}

function rawRecord(name) {
  return storage.exportAll().users.find((u) => u.name === name);
}

const reviewed = (day, reps) => ({
  ease: 2.5, interval_days: 1, repetitions: reps,
  last_reviewed: day, due_date: day, lapses: 0,
});

// ---------- registry ----------

console.log('\nregistry');

test('the shipped registry passes the browser check', () => {
  decks.checkRegistry(registry);
});

test('a registry with an unknown card type is refused', () => {
  const bad = { ...registry, decks: [{ ...registry.decks[0], type: 'bogus' }] };
  assert.throws(() => decks.checkRegistry(bad), /알 수 없는 카드 유형/);
});

test('a deck id with a space is refused', () => {
  const bad = { ...registry, decks: [{ ...registry.decks[0], id: 'a b' }] };
  assert.throws(() => decks.checkRegistry(bad), /덱 id/);
});

// Saved progress from before decks must be in storage before the registry is
// installed, the way a returning learner's browser is.
const KPCCW = 'kpccw 2026 성경암송.csv';
const QUIZ = 'quiz_pcusa_constitution.csv';
legacyLearner('옛학습자', {
  [`${KPCCW} 로마서 12:1`]: reviewed('2026-10-01', 3),
  [`sample_verses.csv 빌립보서 4:13`]: reviewed('2026-10-02', 1),
  [`${QUIZ} C01`]: reviewed('2026-10-03', 2),
  [`gone.csv 요 1:1`]: reviewed('2026-10-04', 1),
}, [
  { set_name: KPCCW, location: '로마서 12:1', rating: 3, score: 100, reviewed_at: '2026-10-01T00:00:00Z' },
  { set_name: QUIZ, location: 'C01', rating: 3, score: null, reviewed_at: '2026-10-03T00:00:00Z' },
], [
  { set_name: KPCCW, mode: '학습', started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:05:00Z', cards_reviewed: 1, avg_score: null },
]);

decks.useRegistry(registry);

test('every card type with decks is offered, in registry order', () => {
  assert.deepEqual(decks.activeCardTypes().map((t) => t.name), ['verse', 'sequence', 'qa']);
  // One study screen serves every card type.
  assert.deepEqual(decks.activeCardTypes().map((t) => t.view), ['study', 'study', 'study']);
});

test('each type opens on its default deck', () => {
  assert.equal(decks.pickDeck('verse').id, 'kpccw-2026-verses');
  assert.equal(decks.pickDeck('sequence').id, 'bible-books-ot');
  assert.equal(decks.pickDeck('qa').id, 'pcusa-constitution-quiz');
});

test('a deck asked for by id is opened, but only within its own type', () => {
  assert.equal(decks.pickDeck('verse', 'sample-verses').id, 'sample-verses');
  assert.equal(decks.pickDeck('verse', 'bible-books-66').id, 'kpccw-2026-verses');
});

test('modes a deck does not offer fall back to its first mode', () => {
  const deck = { ...decks.getDeck('sample-verses'), modes: ['암송', '받아쓰기'] };
  assert.equal(decks.fitMode(deck, '받아쓰기'), '받아쓰기');
  assert.equal(decks.fitMode(deck, '학습'), '암송');
  assert.equal(decks.allowsMode(deck, '구절찾기'), false);
});

test('card ids come from the card type id column', () => {
  assert.equal(decks.cardId(decks.getDeck('sample-verses'), { location: ' 요 3:16 ' }), '요 3:16');
  assert.equal(decks.cardId(decks.getDeck('pcusa-constitution-quiz'), { id: 'C07' }), 'C07');
});

test('deck titles stand in for ids, and old file names lose their extension', () => {
  assert.equal(decks.deckTitle('bible-books-66'), '구약+신약 66권');
  assert.equal(decks.deckTitle('gone.csv'), 'gone');
});

test('every bundled deck has a non-empty, unique id for each card', () => {
  registry.decks.forEach((deck) => {
    const rows = deck.files.flatMap((f) => parseCsv(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8')));
    const ids = rows.map((row) => decks.cardId(deck, row));
    assert.ok(ids.length > 0, `${deck.id} has no rows`);
    assert.ok(ids.every(Boolean), `${deck.id} has an empty card id`);
    assert.equal(new Set(ids).size, ids.length, `${deck.id} repeats a card id`);
  });
});

// ---------- progress migration ----------

console.log('\nprogress migration');

test('old file-name keys move to deck ids when the registry loads', () => {
  const cards = rawRecord('옛학습자').cards;
  assert.deepEqual(Object.keys(cards).sort(), [
    'gone.csv 요 1:1',
    'kpccw-2026-verses 로마서 12:1',
    'pcusa-constitution-quiz C01',
    'sample-verses 빌립보서 4:13',
  ].sort());
  assert.equal(cards['kpccw-2026-verses 로마서 12:1'].repetitions, 3);
});

test('progress for a file no deck claims is kept as it was', () => {
  assert.ok(rawRecord('옛학습자').cards['gone.csv 요 1:1']);
});

test('the review log and sessions name the deck id', () => {
  const record = rawRecord('옛학습자');
  assert.deepEqual(record.log.map((r) => r.set_name), ['kpccw-2026-verses', 'pcusa-constitution-quiz']);
  assert.deepEqual(record.sessions.map((s) => s.set_name), ['kpccw-2026-verses']);
});

test('screens read the moved progress through the deck id', () => {
  const states = storage.loadCardStates('옛학습자', 'kpccw-2026-verses', ['로마서 12:1']);
  assert.equal(states['로마서 12:1'].repetitions, 3);
  assert.equal(storage.getDueCount('옛학습자', 'pcusa-constitution-quiz', '2026-12-17'), 1);
  assert.equal(storage.getDueCount('옛학습자', QUIZ, '2026-12-17'), 0);
});

test('running the move again changes nothing', () => {
  const before = JSON.stringify(rawRecord('옛학습자'));
  assert.equal(storage.setDeckAliases(decks.aliasMap(registry)), 0);
  assert.equal(JSON.stringify(rawRecord('옛학습자')), before);
});

test('an old backup imported later lands on deck ids too', () => {
  storage.importAll({
    format: 'b-anki-backup',
    version: 1,
    users: [{
      name: '백업학습자',
      cards: { [`${KPCCW} 이사야 60:1`]: reviewed('2026-11-01', 1) },
      log: [{ set_name: KPCCW, location: '이사야 60:1', rating: 3, score: 90, reviewed_at: '2026-11-01T00:00:00Z' }],
      sessions: [],
    }],
  });
  const record = rawRecord('백업학습자');
  assert.deepEqual(Object.keys(record.cards), ['kpccw-2026-verses 이사야 60:1']);
  assert.equal(record.log[0].set_name, 'kpccw-2026-verses');
});

test('when both keys exist, the card reviewed last wins', () => {
  const { record } = storage.migrateRecord({
    cards: {
      'deck-a 요 1:1': reviewed('2026-12-01', 4),
      'old.csv 요 1:1': reviewed('2026-11-01', 9),
      'old.csv 요 1:2': reviewed('2026-12-02', 2),
      'deck-a 요 1:2': reviewed('2026-11-02', 5),
    },
    log: [],
    sessions: [],
  }, { 'old.csv': 'deck-a' });
  assert.equal(record.cards['deck-a 요 1:1'].repetitions, 4);
  assert.equal(record.cards['deck-a 요 1:2'].repetitions, 2);
});

test('a file name that starts like another is not cut short', () => {
  const { record } = storage.migrateRecord({
    cards: { 'a b.csv 요 1:1': reviewed('2026-12-01', 1) },
    log: [],
    sessions: [],
  }, { 'a b.csv': 'ab', a: 'not-me' });
  assert.deepEqual(Object.keys(record.cards), ['ab 요 1:1']);
});

test('a new backup is version 2', () => {
  assert.equal(storage.exportAll().version, 2);
});

// ---------- report ----------

console.log('');
if (failures.length) {
  console.error(`${failures.length} of ${checks} deck checks failed:\n`);
  failures.forEach((f) => console.error(`  ✗ ${f}\n`));
  process.exit(1);
}
console.log(`✓ all ${checks} deck checks pass`);
