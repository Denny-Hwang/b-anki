// Home: card-type picker (from the deck registry), personal stats lookup, and
// backup import/export. A card opens the study screen on that type's default deck.

import { html, raw, esc, appbar, toast, readInput } from '../ui.js';
import * as router from '../router.js';
import * as storage from '../lib/storage.js';
import * as decks from '../lib/decks.js';
import { statsPanel } from './stats.js';

/**
 * One home card per card type that has decks, from the registry's card type
 * table (banki/decks.py). A new deck of an existing type shows up here and in
 * that type's deck picker without any change to this file.
 */
function themes() {
  return decks.activeCardTypes().map((type) => {
    const count = decks.decksOfType(type.name).length;
    return {
      type: type.name,
      ...type.home,
      tags: count > 1 ? `${type.home.tags} · 덱 ${count}개` : type.home.tags,
    };
  });
}

const state = {
  statsName: '',
  statsOpen: false,
};

function themeCard(theme) {
  return html`
    <button class="theme-card" data-act="go" data-type="${theme.type}">
      <span class="theme-card__icon" aria-hidden="true">${theme.icon}</span>
      <span class="theme-card__body">
        <span class="theme-card__eyebrow">${theme.eyebrow}</span>
        <span class="theme-card__title" style="display:block">${theme.title}</span>
        <span class="theme-card__desc keep-all" style="display:block">${theme.desc}</span>
      </span>
      <span class="theme-card__tags">${theme.tags}</span>
    </button>
  `;
}

export default {
  name: 'home',

  enter() {
    state.statsName = storage.getPrefs().lastUser || '';
  },

  render() {
    const users = storage.listUsers();

    return html`
      ${raw(appbar({ title: 'B-Anki', sub: '성경 암기 · 교회 헌법 학습', home: false }))}

      <div class="stack-lg stack">
        <div class="hero">
          <div class="hero__mark" aria-hidden="true">📖</div>
          <h1 class="hero__title">무엇을 외워볼까요?</h1>
          <p class="hero__sub keep-all">말씀과 교회의 규례를 간격 반복으로 익힙니다.</p>
        </div>

        <div class="themes">
          ${themes().length
            ? themes().map((t) => raw(themeCard(t)))
            : raw('<div class="empty">학습할 덱을 불러오지 못했습니다. 새로고침해 보세요.</div>')}
        </div>

        <details class="accordion" ${state.statsOpen ? raw('open') : ''}>
          <summary data-act="stats-toggle">📊 내 학습 통계</summary>
          <div class="accordion__body stack">
            <div class="field">
              <label class="label" for="stats-name">이름을 입력하면 이 기기에 저장된 기록을 보여줍니다</label>
              <div class="row">
                <input class="input" id="stats-name" list="known-users" value="${state.statsName}"
                  placeholder="이름 입력" autocomplete="off">
                <button class="btn btn--sm" data-act="stats-lookup" data-key="submit">조회</button>
              </div>
              <datalist id="known-users">
                ${users.map((u) => raw(`<option value="${esc(u)}"></option>`))}
              </datalist>
            </div>

            ${state.statsName ? raw(statsPanel(state.statsName)) : ''}

            <hr class="hr">
            <p class="hint-text keep-all">
              학습 기록은 이 브라우저에만 저장됩니다. 다른 기기로 옮기려면 백업 파일을 사용하세요.
            </p>
            <div class="grid-2">
              <button class="btn btn--sm" data-act="export">⬇️ 백업 내려받기</button>
              <label class="btn btn--sm" style="cursor:pointer">
                ⬆️ 백업 불러오기
                <input type="file" accept="application/json,.json" data-change="import" class="sr-only">
              </label>
            </div>
          </div>
        </details>

        <p class="footnote">
          단축키 · Space 확인 · ← → 이동 · H 힌트 · A / Z 글자 크기<br>
          기록은 이 브라우저에 저장됩니다<br>
          홈 화면에 추가하면 앱처럼 열리고, 한 번 연 뒤에는 오프라인에서도 쓸 수 있습니다
        </p>
      </div>
    `;
  },

  onAction(action, el) {
    switch (action) {
      // Every card type opens the same study screen, on its default deck.
      case 'go':
        router.navigate('study', { type: el.dataset.type });
        break;

      case 'stats-toggle':
        // The <summary> click toggles <details> itself; just remember the state.
        state.statsOpen = !state.statsOpen;
        break;

      case 'stats-lookup': {
        const name = readInput('stats-name').trim();
        state.statsName = name;
        state.statsOpen = true;
        if (name) storage.setPref('lastUser', name);
        router.rerender();
        break;
      }

      case 'export': {
        const blob = new Blob([JSON.stringify(storage.exportAll(), null, 2)],
          { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `b-anki-backup-${new Date().toISOString().slice(0, 10)}.json`;
        link.click();
        URL.revokeObjectURL(link.href);
        toast('백업 파일을 내려받았습니다');
        break;
      }

      default:
        break;
    }
  },

  onChange(action, el) {
    if (action !== 'import') return;
    const file = el.files && el.files[0];
    if (!file) return;
    file.text()
      .then((text) => {
        const count = storage.importAll(JSON.parse(text));
        toast(`${count}명의 기록을 불러왔습니다`);
        state.statsOpen = true;
        router.rerender();
      })
      .catch((err) => toast(`불러오기 실패 · ${err.message}`));
  },
};
