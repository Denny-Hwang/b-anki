// Sequence cards — put a list back in order, by clicking or by typing.
//
// One of the card type adapters of the study screen (views/study.js). The deck,
// the learner's name and the mode are the screen's shared state (study/shell.js);
// this file is the ordering game itself.

import {
  html, raw, esc, progress, toast, readInput, celebrate,
} from '../ui.js';
import * as router from '../router.js';
import * as hints from '../lib/hints.js';
import * as audio from '../lib/audio.js';
import * as datasets from '../lib/datasets.js';
import { BIBLE_BOOK_EMOJIS, BIBLE_BOOK_HINTS, getBookEmoji } from '../lib/bible-data.js';
import { orderingCertificate } from '../lib/certificate.js';
import { shuffleSpread } from '../lib/util.js';
import {
  shared, currentDeck, bar, deckField, nameField, modeField, jumpButtons,
  searchField, searchEmpty, ticket, stillOpen,
} from './shell.js';
import { modesOfType, modesForDeck, modeInfo } from './modes.js';

const CLICK = '클릭 배열';
const MAX_HINT = 2;

const state = {};

function reset() {
  Object.assign(state, {
    stage: 'setup',
    uploadedWords: null,
    uploadedName: '',
    useUpload: false,
    maxWrong: 3,
    readWords: [],
    readLabel: '',
    words: [],
    shuffled: [],
    cursor: 0,
    wrong: 0,
    correctSoFar: [],
    hintLevel: 0,
    feedback: null,
    startedAt: 0,
    outcome: null,
    celebrated: false,
  });
}

// ---------- lifecycle ----------

/** Modes on offer: the picked deck's, or every mode for a learner's own upload. */
function allowedModes() {
  return state.useUpload ? modesOfType('sequence') : modesForDeck(currentDeck());
}

function fitModeToDeck() {
  const allowed = allowedModes();
  if (allowed.length && !allowed.some((m) => m.value === shared.mode)) {
    shared.mode = allowed[0].value;
  }
}

/**
 * Resolve the chosen word list — the learner's upload if there is one, else
 * the picked deck — and hand it to `then`. Shared by 게임 시작 and 읽기.
 */
function withWords(then) {
  if (state.useUpload && state.uploadedWords) {
    then([...state.uploadedWords], datasets.prettyName(state.uploadedName));
    router.rerender();
    return;
  }
  const deck = currentDeck();
  if (!deck) {
    toast('덱을 찾지 못했습니다');
    return;
  }
  const asked = ticket();
  datasets.loadDeck(deck)
    .then((words) => {
      // The learner picked another deck or left while this was loading.
      if (!stillOpen(asked)) return;
      if (!words.length) {
        toast('데이터를 불러오지 못했습니다');
        return;
      }
      then(words, deck.title);
      router.rerender();
    })
    .catch((err) => {
      if (stillOpen(asked)) toast(err.message);
    });
}

function startGame(words, label) {
  state.words = words;
  state.datasetLabel = label;
  state.shuffled = shuffleSpread(words.map((_, i) => i));
  state.cursor = 0;
  state.wrong = 0;
  state.correctSoFar = [];
  state.hintLevel = 0;
  state.feedback = null;
  state.startedAt = Date.now();
  state.outcome = null;
  state.celebrated = false;
  state.stage = 'play';
}

function answerCorrect(word) {
  state.correctSoFar.push(word);
  state.cursor++;
  state.hintLevel = 0;
  audio.playSound('success');
  state.feedback = {
    kind: 'success',
    message: `✅ 정답! ${state.cursor}. ${getBookEmoji(word)} ${word}`,
  };
  if (state.cursor >= state.words.length) state.outcome = 'clear';
}

function answerWrong(message) {
  state.wrong++;
  audio.playSound('fail');
  state.feedback = { kind: 'error', message };
  if (state.wrong >= state.maxWrong) state.outcome = 'over';
}

// ---------- setup ----------

function renderSetup() {
  return html`
    ${raw(bar({ sub: '순서 외우기' }))}

    <div class="stack">
      <div class="card stack">
        ${raw(deckField())}
        <label class="btn btn--sm" style="cursor:pointer">
          ${state.useUpload ? `📄 ${state.uploadedName}` : '📄 내 CSV 올리기 (order, name_ko, name_en)'}
          <input type="file" accept=".csv,text/csv" data-change="upload" class="sr-only">
        </label>
        ${state.useUpload ? raw(`
          <p class="hint-text keep-all">올린 CSV로 게임을 합니다.
            <button class="btn btn--sm btn--ghost" data-act="upload-clear">↩️ 덱으로 돌아가기</button>
          </p>`) : ''}
        ${raw(nameField())}
      </div>

      <div class="stack-sm stack">
        <span class="section-label">게임 방식</span>
        ${raw(modeField(allowedModes()))}
      </div>

      <div class="card">
        <div class="row-between">
          <span class="label" style="margin:0">허용 오답 수</span>
          <div class="stepper" style="width:150px">
            <button class="btn btn--sm btn--ghost" data-act="lives-down" aria-label="줄이기">−</button>
            <span class="stepper__value">${state.maxWrong}</span>
            <button class="btn btn--sm btn--ghost" data-act="lives-up" aria-label="늘리기">+</button>
          </div>
        </div>
      </div>

      <button class="btn btn--primary btn--block" data-act="start" data-key="space">
        🎮 게임 시작
      </button>
      <button class="btn btn--block" data-act="read">
        📖 순서 읽어보기
      </button>
      <p class="hint-text keep-all" style="text-align:center">
        순서를 먼저 읽어보고, 외우고 싶은 항목에서 바로 그 지점부터 게임을 시작할 수 있습니다.
      </p>
    </div>
  `;
}

// ---------- reading screen ----------

function readItem(word, index) {
  const emoji = getBookEmoji(word) || '📘';
  const summary = BIBLE_BOOK_HINTS[word] || '';
  const haystack = `${word} ${summary}`.toLowerCase();

  return `
    <article class="readitem" data-search="${esc(haystack)}">
      <div class="readitem__head">
        <span class="readitem__num">${index + 1}</span>
        <div class="readitem__ref">
          <p class="readitem__text">${esc(emoji)} ${esc(word)}</p>
          ${summary ? `<p class="meta keep-all">${esc(summary)}</p>` : ''}
        </div>
      </div>
      <div class="readitem__acts">
        ${jumpButtons({ index }, allowedModes())}
      </div>
    </article>
  `;
}

function renderRead() {
  return html`
    ${raw(bar({ sub: `읽기 · ${state.readLabel}`, font: true }))}

    <div class="stack">
      <div class="card">
        ${raw(searchField({ label: '🔎 찾기', placeholder: '이름 · 내용으로 검색' }))}
      </div>

      <p class="meta">전체 ${state.readWords.length}개 · 고른 항목부터 마지막까지 순서를 맞춥니다</p>

      <div class="readlist">
        ${state.readWords.map((word, i) => raw(readItem(word, i)))}
      </div>
      ${raw(searchEmpty())}

      <button class="btn btn--block" data-act="back-setup">🔙 설정으로 돌아가기</button>
    </div>
  `;
}

// ---------- play ----------

function header() {
  const remaining = state.maxWrong - state.wrong;
  const hearts = '❤️'.repeat(Math.max(0, remaining)) + '🖤'.repeat(state.wrong);
  return html`
    ${raw(bar({ sub: `${state.datasetLabel} · ${modeInfo('sequence', shared.mode).label}` }))}
    <div class="hearts" aria-label="남은 기회 ${remaining} / ${state.maxWrong}">${hearts}</div>
    ${raw(progress(state.cursor, state.words.length))}
    <p class="meta">진행 ${state.cursor} / ${state.words.length}</p>
  `;
}

function feedbackBlock() {
  if (!state.feedback) return '';
  return html`<div class="flash flash--${state.feedback.kind}">${state.feedback.message}</div>`;
}

function criticalHint() {
  const remaining = state.maxWrong - state.wrong;
  if (remaining !== 1 || state.cursor >= state.words.length) return '';
  const text = hints.bookHint(state.words[state.cursor], 3, BIBLE_BOOK_EMOJIS, BIBLE_BOOK_HINTS);
  return html`<div class="flash flash--error keep-all">${text}</div>`;
}

function hintBlock() {
  if (!state.hintLevel || state.cursor >= state.words.length) return '';
  const text = hints.bookHint(state.words[state.cursor], state.hintLevel,
    BIBLE_BOOK_EMOJIS, BIBLE_BOOK_HINTS);
  return html`<div class="hintbox keep-all" style="font-size:15px">${text}</div>`;
}

function chainBlock(label) {
  if (!state.correctSoFar.length) return '';
  const chain = state.correctSoFar
    .map((w, i) => `${i + 1}.${getBookEmoji(w)} ${w}`)
    .join(' → ');
  return html`<div class="chain keep-all">${label}<br>${chain}</div>`;
}

function renderClickMode() {
  const remaining = state.maxWrong - state.wrong;
  const choices = state.shuffled.filter((i) => i >= state.cursor);

  return html`
    ${raw(header())}
    <div class="stack">
      ${raw(feedbackBlock())}
      ${raw(criticalHint())}
      <div class="wordgrid">
        ${choices.map((i) => {
          const word = state.words[i];
          const emoji = getBookEmoji(word);
          const isNext = remaining === 1 && i === state.cursor;
          return raw(`<button class="btn${isNext ? ' btn--next' : ''}" data-act="pick" data-index="${i}">
            ${emoji ? `${esc(emoji)} ` : ''}${esc(word)}
          </button>`);
        })}
      </div>
      ${raw(chainBlock('✅ 정답 배열'))}
      <button class="btn btn--block" data-act="hint" data-key="hint">💡 힌트 보기</button>
      ${raw(hintBlock())}
    </div>
  `;
}

function renderTypingMode() {
  return html`
    ${raw(header())}
    <div class="stack">
      ${raw(feedbackBlock())}
      ${raw(criticalHint())}
      ${raw(chainBlock('✅ 지금까지 맞춘 단어'))}
      <div class="field">
        <label class="label" for="ord-input">📝 ${state.cursor + 1}번째 단어를 입력하세요</label>
        <input class="input" id="ord-input" placeholder="단어를 입력하세요…" autocomplete="off">
      </div>
      <div class="grid-2">
        <button class="btn" data-act="hint" data-key="hint">💡 힌트 보기</button>
        <button class="btn btn--primary" data-act="check" data-key="submit">확인</button>
      </div>
      ${raw(hintBlock())}
    </div>
  `;
}

function renderGameOver() {
  const items = state.words.map((w, i) => `${i + 1}.${getBookEmoji(w)} ${w}`);
  return html`
    ${raw(bar())}
    <div class="stack">
      <div class="card" style="text-align:center">
        <div style="font-size:38px">😢</div>
        <h2 style="margin-top:8px">게임 오버</h2>
        <p class="meta" style="margin-top:6px">
          ${state.correctSoFar.length} / ${state.words.length} 단어까지 맞췄습니다
        </p>
      </div>
      <details class="accordion">
        <summary>📋 전체 정답 보기</summary>
        <div class="accordion__body">
          <p class="keep-all" style="line-height:2;color:var(--text-2)">${items.join('  ·  ')}</p>
        </div>
      </details>
      <div class="grid-3">
        <button class="btn btn--primary" data-act="restart" data-key="space">🔄 다시 도전</button>
        <button class="btn" data-act="read">📖 순서 읽기</button>
        <button class="btn" data-act="home">🏠 처음으로</button>
      </div>
    </div>
  `;
}

function renderClear() {
  if (!state.celebrated) {
    state.celebrated = true;
    audio.playSound('complete');
    celebrate();
  }
  return html`
    ${raw(bar())}
    <div class="stack">
      ${raw(orderingCertificate({
        name: shared.userName,
        dataset: state.datasetLabel,
        mode: shared.mode,
        elapsedSeconds: (Date.now() - state.startedAt) / 1000,
        wrongCount: state.wrong,
      }))}
      <div class="grid-3">
        <button class="btn btn--primary" data-act="restart" data-key="space">🔄 다시 도전</button>
        <button class="btn" data-act="read">📖 순서 읽기</button>
        <button class="btn" data-act="home">🏠 처음으로</button>
      </div>
    </div>
  `;
}

// ---------- adapter ----------

export default {
  type: 'sequence',
  defaultMode: CLICK,

  /** A deck of this card type was opened. */
  enter() {
    reset();
    fitModeToDeck();
  },

  /** Another deck of this card type was picked on the setup screen. */
  onDeck() {
    state.useUpload = false;
    fitModeToDeck();
  },

  render() {
    if (state.stage === 'setup') return renderSetup();
    if (state.stage === 'read') return renderRead();
    if (state.outcome === 'clear') return renderClear();
    if (state.outcome === 'over') return renderGameOver();
    return shared.mode === CLICK ? renderClickMode() : renderTypingMode();
  },

  afterRender() {
    const input = document.getElementById('ord-input');
    if (input) input.focus();
  },

  onChange(action, el) {
    if (action !== 'upload') return;
    const file = el.files && el.files[0];
    if (!file) return;
    file.text()
      .then((text) => {
        const words = datasets.parseOrderingUpload(text);
        if (!words) {
          toast('CSV에 order, name_ko, name_en 열이 필요합니다');
          return;
        }
        state.uploadedWords = words;
        state.uploadedName = file.name;
        state.useUpload = true;
        toast(`${words.length}개 단어를 불러왔습니다`);
        router.rerender();
      })
      .catch((err) => toast(err.message));
  },

  onAction(action, el) {
    switch (action) {
      case 'upload-clear':
        state.useUpload = false;
        fitModeToDeck();
        break;

      case 'lives-up':
        state.maxWrong = Math.min(10, state.maxWrong + 1);
        break;

      case 'lives-down':
        state.maxWrong = Math.max(1, state.maxWrong - 1);
        break;

      case 'start':
        // The picker shows the filename to confirm an upload; the certificate
        // reads better without the extension, which withWords strips.
        withWords((words, label) => startGame(words, label));
        return;

      case 'read':
        withWords((words, label) => {
          state.readWords = words;
          state.readLabel = label;
          shared.readSearch = '';
          state.stage = 'read';
        });
        return;

      // Jump straight from the book being read into ordering from there on.
      case 'read-jump': {
        const at = Number(el.dataset.index);
        shared.mode = el.dataset.mode;
        const label = at === 0
          ? state.readLabel
          : `${state.readLabel} · ${state.readWords[at]}부터`;
        startGame(state.readWords.slice(at), label);
        break;
      }

      case 'back-setup':
        state.stage = 'setup';
        break;

      case 'pick': {
        const index = Number(el.dataset.index);
        const word = state.words[index];
        if (index === state.cursor) {
          answerCorrect(word);
        } else {
          answerWrong(`❌ '${getBookEmoji(word)} ${word}'는 ${state.cursor + 1}번이 아닙니다`);
        }
        break;
      }

      case 'check': {
        const typed = readInput('ord-input').trim();
        if (!typed) return;
        if (typed === state.words[state.cursor]) answerCorrect(state.words[state.cursor]);
        else answerWrong('❌ 틀렸습니다!');
        break;
      }

      case 'hint':
        state.hintLevel = Math.min(MAX_HINT, state.hintLevel + 1);
        break;

      case 'restart':
        startGame(state.words, state.datasetLabel);
        break;

      default:
        return;
    }
    router.rerender();
  },
};
