// How each study mode is presented.
//
// Which modes exist, and which of them a deck offers, comes from the deck
// registry (banki/decks.py → data/decks.json). This table only adds the words
// the study screen shows for a mode: its button label, a one-line description
// and the label of the "start from here" button on the reading list. The values
// are the registry's mode names, so web/tests/study.test.mjs fails when the two
// drift apart.

export const MODES = {
  verse: [
    { value: '학습', label: '학습', desc: '구절을 보고 가린 뒤 떠올립니다', jump: '📖 학습' },
    { value: '암송', label: '테스트 · 암송', desc: '가려진 구절을 기억해 확인합니다', jump: '🎤 암송' },
    { value: '받아쓰기', label: '테스트 · 받아쓰기', desc: '직접 입력해 정확도를 채점합니다', jump: '✍️ 받아쓰기' },
    { value: '구절찾기', label: '테스트 · 구절 찾기', desc: '구절 내용을 보고 어느 장절인지 맞춥니다', jump: '🔎 구절 찾기' },
  ],
  sequence: [
    { value: '클릭 배열', label: '🖱️ 클릭 배열', desc: '순서대로 눌러 배열합니다', jump: '🖱️ 여기부터 클릭 배열' },
    { value: '받아쓰기', label: '✍️ 받아쓰기', desc: '순서대로 직접 입력합니다', jump: '✍️ 여기부터 받아쓰기' },
  ],
  qa: [
    { value: '플래시카드', label: '📖 플래시카드', desc: '답을 가리고 스스로 평가합니다', jump: '📖 플래시카드' },
    { value: '객관식', label: '🔤 객관식', desc: '4개 보기 중에서 고릅니다', jump: '🔤 객관식' },
    { value: '주관식', label: '✍️ 주관식', desc: '답을 직접 입력해 채점받습니다', jump: '✍️ 주관식' },
  ],
};

/** Every mode of a card type, in the order the picker shows them. */
export function modesOfType(type) {
  return MODES[type] || [];
}

/**
 * The modes a deck offers, with their presentation. A mode the registry lists
 * but this table does not know still shows up, under its plain name.
 */
export function modesForDeck(deck) {
  if (!deck) return [];
  const known = modesOfType(deck.type);
  const listed = known.filter((m) => deck.modes.includes(m.value));
  const extra = deck.modes
    .filter((value) => !known.some((m) => m.value === value))
    .map((value) => ({ value, label: value, desc: '', jump: value }));
  return [...listed, ...extra];
}

/** Presentation of one mode of a card type; a bare entry for an unknown one. */
export function modeInfo(type, value) {
  return modesOfType(type).find((m) => m.value === value)
    || { value, label: value, desc: '', jump: value };
}
