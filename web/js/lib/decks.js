// Deck registry: which decks exist, what card type each one is, and which
// study modes can drill it.
//
// scripts/build_site.py writes data/decks.json from banki/decks.py, so the card
// type table lives in one place (Python) and the browser only reads it. A deck
// is a set of cards; its card type names the screen that studies it (`view`),
// the column that identifies a card (`id_column`) and the modes it supports.
//
// Progress is saved under the deck id, never the file name. The registry also
// lists each deck's `aliases` — the old file names progress used to be saved
// under — and loadDecks() hands them to storage once, which moves any old
// progress across before a screen reads it.

import { setDeckAliases } from './storage.js';

const REGISTRY_URL = './data/decks.json';

let registry = null;
let pending = null;

/** Validate the parts of the registry the app relies on. */
export function checkRegistry(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.decks) || !raw.card_types) {
    throw new Error('덱 목록 형식이 올바르지 않습니다.');
  }
  raw.decks.forEach((deck) => {
    if (!deck.id || /\s/.test(deck.id)) throw new Error(`덱 id가 올바르지 않습니다: ${deck.id}`);
    if (!raw.card_types[deck.type]) throw new Error(`알 수 없는 카드 유형: ${deck.type}`);
    if (!Array.isArray(deck.files) || !deck.files.length) {
      throw new Error(`${deck.id} 덱에 파일이 없습니다.`);
    }
  });
  return raw;
}

/** Old progress key → deck id, for every alias the registry lists. */
export function aliasMap(reg) {
  const map = {};
  reg.decks.forEach((deck) => {
    (deck.aliases || []).forEach((alias) => { map[alias] = deck.id; });
  });
  return map;
}

/** Install a registry (already fetched, or built by a test) and migrate progress. */
export function useRegistry(raw) {
  registry = checkRegistry(raw);
  setDeckAliases(aliasMap(registry));
  return registry;
}

/** Fetch data/decks.json once. Every later call resolves to the same registry. */
export function loadDecks() {
  if (registry) return Promise.resolve(registry);
  if (!pending) {
    pending = fetch(REGISTRY_URL)
      .then((response) => {
        if (!response.ok) throw new Error('덱 목록을 불러오지 못했습니다.');
        return response.json();
      })
      .then(useRegistry)
      .catch((err) => {
        pending = null;
        throw err;
      });
  }
  return pending;
}

/** The loaded registry, or null before loadDecks() resolves. */
export function current() {
  return registry;
}

export function cardType(name) {
  return registry ? registry.card_types[name] || null : null;
}

/** Card types that have at least one deck, in registry order. */
export function activeCardTypes() {
  if (!registry) return [];
  return Object.entries(registry.card_types)
    .filter(([name]) => registry.decks.some((d) => d.type === name))
    .map(([name, spec]) => ({ name, ...spec }));
}

/** Decks of one card type, in display order (the default deck first). */
export function decksOfType(type) {
  return registry ? registry.decks.filter((d) => d.type === type) : [];
}

export function getDeck(id) {
  return registry ? registry.decks.find((d) => d.id === id) || null : null;
}

/**
 * The deck a screen opens with: the one asked for when it is of this type,
 * else the type's first (default) deck.
 */
export function pickDeck(type, wanted) {
  const list = decksOfType(type);
  return list.find((d) => d.id === wanted) || list[0] || null;
}

/** Whether a deck can be studied in `mode` (a value from its card type's modes). */
export function allowsMode(deck, mode) {
  return !!deck && deck.modes.includes(mode);
}

/** `mode` if the deck allows it, else the deck's first mode. */
export function fitMode(deck, mode) {
  if (!deck || allowsMode(deck, mode)) return mode;
  return deck.modes[0];
}

/** The key a row is saved under, from its card type's id column. */
export function cardId(deck, row) {
  const spec = cardType(deck.type);
  return String(row[spec ? spec.id_column : 'id'] ?? '').trim();
}

/**
 * A readable name for a deck id in the stats list. Sessions logged before
 * decks carried a file name, so fall back to that without its extension.
 */
export function deckTitle(id) {
  const deck = getDeck(id);
  if (deck) return deck.title;
  return String(id || '').replace(/\.csv$/i, '');
}
