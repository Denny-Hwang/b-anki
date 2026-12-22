// The study screen: one screen for every deck.
//
// A deck's card type (banki/decks.py → data/decks.json) picks the adapter that
// knows how to drill it — verse, sequence or question-and-answer cards — and
// the deck's modes fill the mode picker. Everything that does not depend on the
// card type is handled here and in study/shell.js: opening a deck from a link
// or a home card, the one deck picker over every deck, the learner's name, the
// picked mode, the reading list's search box and the address of the screen
// (#/study/<deck id>). Adding a deck of a known card type needs no code; a new
// card type is one more adapter in ADAPTERS.

import { html, raw, toast, wireListFilter } from '../ui.js';
import * as router from '../router.js';
import * as storage from '../lib/storage.js';
import * as decks from '../lib/decks.js';
import {
  shared, SEARCH_ID, bar, deckField, resolveDeck, chooseMode, studyPath, newVisit,
} from '../study/shell.js';
import verseCards from '../study/verse.js';
import sequenceCards from '../study/sequence.js';
import qaCards from '../study/qa.js';

/** Card type → the adapter that studies it. */
export const ADAPTERS = {
  verse: verseCards,
  sequence: sequenceCards,
  qa: qaCards,
};

let adapter = null;

/**
 * Open a deck. A deck of the card type already on screen keeps that adapter's
 * setup (and the picked mode, when the deck offers it); another card type
 * starts its adapter afresh on its usual mode.
 */
function openDeck(deck, { fresh = false } = {}) {
  const next = ADAPTERS[deck.type] || null;
  const sameType = !fresh && next !== null && next === adapter;

  // Anything still loading for the deck that was open no longer applies.
  newVisit();
  shared.deckId = deck.id;
  shared.readSearch = '';
  adapter = next;
  if (!adapter) return;

  shared.mode = chooseMode(deck, sameType ? shared.mode : '', adapter.defaultMode);
  if (sameType) adapter.onDeck(deck);
  else adapter.enter(deck);
}

function renderMissing(message) {
  return html`
    ${raw(bar())}
    <div class="stack">
      <div class="card stack">
        ${decks.current() ? raw(deckField()) : ''}
        <p class="keep-all">${message}</p>
      </div>
    </div>
  `;
}

export default {
  name: 'study',

  /** #/study/<deck id> → { deck }. */
  params(parts) {
    return parts[0] ? { deck: parts[0] } : {};
  },

  /** The address of the screen as it stands, so a reload reopens the same deck. */
  path() {
    return studyPath(shared.deckId);
  },

  enter(params = {}) {
    shared.userName = storage.getPrefs().lastUser || '';
    shared.deckId = '';
    shared.mode = '';
    adapter = null;
    // app.js loads the registry before the first screen, so this is synchronous.
    const deck = resolveDeck(params);
    if (deck) openDeck(deck, { fresh: true });
  },

  /** Another screen is taking over: a deck still loading must not start here. */
  leave() {
    newVisit();
  },

  render() {
    if (!shared.deckId) return renderMissing('학습할 덱을 찾지 못했습니다. 처음 화면에서 다시 골라 주세요.');
    if (!adapter) return renderMissing('이 덱의 카드 유형을 여는 화면이 아직 없습니다.');
    return adapter.render();
  },

  afterRender() {
    if (adapter && adapter.afterRender) adapter.afterRender();
    const search = document.getElementById(SEARCH_ID);
    if (search) {
      search.value = shared.readSearch;
      wireListFilter(SEARCH_ID, '.readitem', (query) => { shared.readSearch = query; });
    }
  },

  onChange(action, el, event) {
    if (action === 'deck') {
      const deck = decks.getDeck(el.value);
      if (!deck) {
        toast('덱을 찾지 못했습니다');
        return;
      }
      openDeck(deck);
      router.syncHash();
      router.rerender();
      return;
    }
    if (action === 'name') {
      shared.userName = el.value.trim();
      if (shared.userName) storage.setPref('lastUser', shared.userName);
      router.rerender();
      return;
    }
    if (adapter && adapter.onChange) adapter.onChange(action, el, event);
  },

  onAction(action, el, event) {
    if (action === 'mode') {
      shared.mode = el.dataset.value;
      router.rerender();
      return;
    }
    if (adapter && adapter.onAction) adapter.onAction(action, el, event);
  },
};
