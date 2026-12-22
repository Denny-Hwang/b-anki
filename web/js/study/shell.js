// What every card type shares on the study screen.
//
// The study screen (views/study.js) is one screen for every deck. The parts
// that do not depend on the card type live here: which deck is open, who is
// studying, which mode is picked, and the controls that choose them. A card
// type adapter (study/verse.js, sequence.js, qa.js) reads `shared` and drops
// these controls into its own setup and reading screens.
//
// Kept apart from views/study.js so the adapters can import it without an
// import cycle through the view that loads them.

import { html, raw, esc, appbar, segmented } from '../ui.js';
import * as decks from '../lib/decks.js';
import { modesForDeck } from './modes.js';

/** The one piece of state all card types share. */
export const shared = {
  deckId: '',
  userName: '',
  mode: '',
  readSearch: '',
};

export const SEARCH_ID = 'study-search';

export function currentDeck() {
  return decks.getDeck(shared.deckId);
}

// ---------- answers that arrive late ----------
// A deck's CSV is fetched when the learner presses start or read. By the time
// it arrives they may have picked another deck or left the screen, and the
// answer must not start a session there. An adapter takes a ticket before it
// fetches and checks it when the answer comes back; the study view punches a
// new one every time a deck is opened and when the screen is left.

let visit = 0;

/** Called by the study view: whatever is still loading belongs to the past. */
export function newVisit() {
  visit += 1;
}

/** A ticket for the deck as it is open right now. */
export function ticket() {
  return visit;
}

/** Whether the deck open when the ticket was taken is still the one on screen. */
export function stillOpen(taken) {
  return taken === visit;
}

// ---------- choosing a deck and a mode (no DOM) ----------

/**
 * The deck a link or a home card asks for: the deck named, else the default
 * deck of the card type named, else the first deck there is.
 */
export function resolveDeck({ deck = '', type = '' } = {}) {
  const registry = decks.current();
  if (!registry) return null;
  return decks.getDeck(deck)
    || (type && decks.pickDeck(type))
    || registry.decks[0]
    || null;
}

/**
 * The mode to show for a deck: the one already picked when the deck offers
 * it, else the card type's usual mode, else the deck's first.
 */
export function chooseMode(deck, picked, usual = '') {
  if (!deck) return picked || usual;
  if (picked && decks.allowsMode(deck, picked)) return picked;
  if (usual && decks.allowsMode(deck, usual)) return usual;
  return deck.modes[0];
}

/** Every deck, grouped by card type in registry order — the deck picker's contents. */
export function deckGroups() {
  return decks.activeCardTypes().map((type) => ({
    type: type.name,
    label: `${type.home.icon} ${type.label}`,
    decks: decks.decksOfType(type.name),
  }));
}

/** The hash path of a deck's study screen. */
export function studyPath(deckId) {
  return deckId ? `study/${encodeURIComponent(deckId)}` : 'study';
}

// ---------- shared controls ----------

/** "📜 kpccw 2026 성경암송" — the open deck, as the app bar names it. */
export function deckLabel() {
  const deck = currentDeck();
  return deck ? `${deck.icon} ${deck.title}` : 'B-Anki';
}

/** The app bar of a study screen: always titled with the open deck. */
export function bar({ sub = '', font = false } = {}) {
  return appbar({ title: deckLabel(), sub, font });
}

/** One picker for every deck of every card type. */
export function deckField() {
  const deck = currentDeck();
  const options = deckGroups().map((group) => `
    <optgroup label="${esc(group.label)}">
      ${group.decks.map((d) => `<option value="${esc(d.id)}"${d.id === shared.deckId ? ' selected' : ''}>${esc(d.title)}</option>`).join('')}
    </optgroup>`).join('');
  return html`
    <div class="field">
      <label class="label" for="study-deck">학습할 덱</label>
      <select class="select" id="study-deck" data-change="deck">${raw(options)}</select>
      ${deck && deck.description
        ? raw(`<p class="hint-text keep-all" id="study-deck-desc">${esc(deck.description)}</p>`)
        : ''}
    </div>
  `;
}

/** The learner's name. Card types that keep no progress only print it on the certificate. */
export function nameField() {
  const deck = currentDeck();
  const spec = deck ? decks.cardType(deck.type) : null;
  const label = spec && spec.srs === false
    ? '이름 (선택 · 인증서에 들어갑니다)'
    : '이름 (선택 · 진도와 통계 저장용)';
  return html`
    <div class="field">
      <label class="label" for="study-name">${label}</label>
      <input class="input" id="study-name" data-change="name" value="${shared.userName}"
        placeholder="이름을 입력하세요" autocomplete="off">
    </div>
  `;
}

/** The mode picker: the open deck's modes unless the adapter passes its own list. */
export function modeField(options = modesForDeck(currentDeck())) {
  return segmented('mode', options, shared.mode);
}

/** "Start from here" buttons on a reading list item, one per mode on offer. */
export function jumpButtons(attrs, options = modesForDeck(currentDeck())) {
  const extra = Object.entries(attrs)
    .map(([key, value]) => ` data-${key}="${esc(value)}"`).join('');
  return options.map((m) => `
    <button class="btn btn--sm" data-act="read-jump"${extra} data-mode="${esc(m.value)}">${esc(m.jump)}</button>`)
    .join('');
}

/** The search box of a reading list. The study view wires it to `.readitem`s. */
export function searchField({ label, placeholder }) {
  return html`
    <div class="field">
      <label class="label" for="${SEARCH_ID}">${label}</label>
      <input class="input" id="${SEARCH_ID}" placeholder="${placeholder}" autocomplete="off">
    </div>
  `;
}

/** Shown under a reading list when the search matches nothing. */
export function searchEmpty() {
  return `<div class="empty" id="${SEARCH_ID}-empty" hidden>검색 결과가 없습니다</div>`;
}
