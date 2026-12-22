// End-to-end smoke test: walks each theme the way a learner does, so a broken
// route or a missing state key fails here instead of in someone's browser.
//
//   python3 scripts/build_site.py
//   python3 -m http.server -d _site 8123 &
//   node web/tests/e2e.test.mjs [baseUrl]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://127.0.0.1:8123';
const SHOTS = process.env.SHOT_DIR || '';
// Sandboxes that ship a pre-installed Chromium can point at it instead of
// letting Playwright download the build it was packaged with.
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '';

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

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

/** Click the first visible control whose text contains `text`. */
async function click(page, text) {
  const target = page.locator('button, label, summary', { hasText: text }).first();
  await target.waitFor({ state: 'visible', timeout: 5000 });
  await target.click();
  await page.waitForTimeout(120);
}

async function bodyText(page) {
  return page.locator('#app').innerText();
}

/** The "📍 장절" shown above a card, without the pin. */
async function currentLocation(page) {
  return (await page.locator('.location').first().innerText()).replace('📍', '').trim();
}

/** The verse_krv text for a location, read straight out of the shipped CSV. */
async function verseTextFor(page, file, location) {
  return page.evaluate(async ({ file, location }) => {
    const csv = await (await fetch(`./data/${encodeURIComponent(file)}`)).text();
    const mod = await import('./js/lib/csv.js');
    return mod.parseCsv(csv).find((r) => r.location === location).verse_krv;
  }, { file, location });
}

async function csvLocations(page, file) {
  return page.evaluate(async (name) => {
    const csv = await (await fetch(`./data/${encodeURIComponent(name)}`)).text();
    const mod = await import('./js/lib/csv.js');
    return mod.parseCsv(csv).map((r) => r.location);
  }, file);
}

/** The review log saved for a learner. */
async function reviewLog(page, name) {
  return page.evaluate(
    (n) => JSON.parse(localStorage.getItem(`banki.v1.user.${n}`) || '{}').log || [], name);
}

/** Pretend `ms` more milliseconds have passed (the app reads Date.now()). */
async function skew(page, ms) {
  await page.evaluate((v) => { window.__skew += v; }, ms);
}

/** Deck ids (data/*.deck.json) of the shipped CSVs the tests pick by file. */
const DECK_ID = {
  'sample_verses.csv': 'sample-verses',
  'kpccw 2026 성경암송.csv': 'kpccw-2026-verses',
};

/** Open the verse setup screen as a named learner on one of the shipped decks. */
async function openVerseSetup(page, name, file) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-name');
  await page.fill('#study-name', name);
  await page.locator('#study-name').blur();
  await page.waitForTimeout(120);
  if (file) await page.selectOption('#study-deck', DECK_ID[file] || file);
}

// A nested html`` template interpolated without raw() gets escaped and renders
// as visible markup. It shipped once; this catches the whole class.
const LEAKED_MARKUP = /class="|<\/?(?:p|div|span|button|b|s|ul|li|hr|br)\b/;

async function assertNoLeakedMarkup(page, where) {
  const text = await bodyText(page);
  const match = text.match(LEAKED_MARKUP);
  ok(`${where}: 마크업이 글자로 새지 않는다`, !match,
    match ? text.slice(Math.max(0, match.index - 60), match.index + 90) : '');
}

async function run() {
  const browser = await chromium.launch(
    CHROMIUM_PATH ? { executablePath: CHROMIUM_PATH } : {});
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  // Lets a test move the clock the app times answers with.
  await page.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    window.__skew = 0;
    Date.now = () => realNow() + window.__skew;
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    // The web font is a progressive enhancement served from a CDN; a sandbox
    // without egress must not fail the run over it.
    const text = msg.text();
    const externalAsset = /Failed to load resource/.test(text) && !text.includes('127.0.0.1');
    if (msg.type() === 'error' && !externalAsset) errors.push(text);
  });

  // ---------- home ----------
  console.log('\nhome');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const home = await bodyText(page);
  ok('세 테마가 모두 보인다',
    home.includes('성경구절 암기') && home.includes('단어순서') && home.includes('PCUSA'));
  ok('덱이 여럿인 테마는 덱 수를 알려 준다', home.includes('덱 3개'), home.slice(0, 400));
  await assertNoLeakedMarkup(page, '홈');
  await shot(page, '01-home');

  // ---------- theme 1: dictation ----------
  console.log('\n테마 1 · 받아쓰기');
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  ok('구절집 목록을 불러왔다', (await page.locator('#study-deck option').count()) >= 3);

  await page.fill('#study-name', '테스트학습자');
  await page.locator('#study-name').blur();
  await page.waitForTimeout(120);
  await click(page, '테스트 · 받아쓰기');
  await click(page, '시작하기');
  await page.waitForSelector('#verse-input');
  ok('받아쓰기 화면이 열렸다', (await bodyText(page)).includes('진행 0 /'));
  await shot(page, '02-verse-dictation');

  // hint ladder
  await click(page, '💡 힌트');
  ok('힌트가 나타난다', (await bodyText(page)).includes('첫 단어의 초성'));

  // answer with the real verse text, read straight out of the CSV
  const verse = await page.evaluate(async () => {
    const res = await fetch('./data/decks.json');
    const registry = await res.json();
    const first = registry.decks.find((d) => d.type === 'verse').files[0];
    const csv = await (await fetch(`./data/${encodeURIComponent(first)}`)).text();
    const mod = await import('./js/lib/csv.js');
    const rows = mod.parseCsv(csv);
    const location = document.querySelector('.location').textContent.replace('📍', '').trim();
    return rows.find((r) => r.location === location).verse_krv;
  });
  await page.fill('#verse-input', verse);
  await click(page, '제출');
  const graded = await bodyText(page);
  ok('정확히 입력하면 100%', graded.includes('100%'), graded.slice(0, 120));
  ok('SRS 난이도 버튼이 나온다', graded.includes('괜찮음'));
  await assertNoLeakedMarkup(page, '받아쓰기 채점');
  await shot(page, '03-verse-graded');

  await click(page, '🙂 괜찮음');
  ok('다음 카드로 넘어간다', (await bodyText(page)).includes('진행 1 /'));

  const stored = await page.evaluate(() => {
    const raw = localStorage.getItem('banki.v1.user.테스트학습자');
    return raw ? JSON.parse(raw) : null;
  });
  ok('진도가 localStorage에 저장된다',
    stored && Object.keys(stored.cards).length === 1 && stored.log.length === 1);
  ok('SM-2 일정이 잡힌다', stored && Object.values(stored.cards)[0].due_date > '2000-01-01');
  ok('반응 시간이 기록에 남는다',
    stored && stored.log[0].mode === '받아쓰기' && stored.log[0].hints === 1
      && stored.log[0].ok === true && typeof stored.log[0].ratio === 'number',
    JSON.stringify(stored && stored.log[0]));

  // ---------- theme 1: learning mode ----------
  console.log('\n테마 1 · 학습 모드');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await click(page, '시작하기');
  await page.waitForTimeout(200);
  ok('학습 모드가 기본이다', (await bodyText(page)).includes('가리기'));
  await click(page, '🙈 가리기');
  ok('구절이 가려진다', (await bodyText(page)).includes('구절을 떠올려'));
  await click(page, '👀 구절 확인');
  ok('다시 보여진다', (await bodyText(page)).includes('가리기'));

  // ---------- theme 1: the English (WEB) column ----------
  console.log('\n테마 1 · WEB');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#verse-version');
  await page.selectOption('#verse-version', 'WEB');
  await page.waitForTimeout(120);
  await click(page, '시작하기');
  await page.waitForTimeout(200);
  const niv = await page.locator('.verse').innerText();
  ok('WEB을 고르면 영문 구절이 나온다', /^[\sA-Za-z0-9,.'"“”‘’;:!?()\-—–]+$/.test(niv), niv.slice(0, 80));

  // ---------- theme 2: click mode ----------
  console.log('\n테마 2 · 클릭 배열');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '단어순서 외우기');
  await click(page, '🎮 게임 시작');
  await page.waitForSelector('.wordgrid');
  const grid = await bodyText(page);
  ok('39권이 모두 나온다', (await page.locator('.wordgrid button').count()) === 39);
  ok('하트가 3개다', grid.includes('❤️❤️❤️'));
  await shot(page, '04-ordering');

  await click(page, '창세기');
  const afterFirst = await bodyText(page);
  ok('첫 순서를 맞추면 정답 처리', afterFirst.includes('정답!') && afterFirst.includes('진행 1 / 39'));

  await click(page, '레위기');
  ok('틀리면 하트가 준다', (await bodyText(page)).includes('🖤'));

  await click(page, '💡 힌트 보기');
  ok('책 힌트가 나온다', (await bodyText(page)).includes('힌트'));

  // ---------- theme 3: multiple choice ----------
  console.log('\n테마 3 · 객관식');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '헌법·규례');
  await page.waitForSelector('.chips button');
  ok('분야 칩이 6개', (await page.locator('.chips button').count()) === 6);

  // 3 questions is enough to reach the result sheet quickly
  for (let i = 0; i < 3; i++) await click(page, '+');
  ok('문항 수를 3으로 지정했다', (await page.locator('.stepper__value').innerText()) === '3');
  await shot(page, '05-quiz-setup');

  await click(page, '🚀 학습 시작');
  await page.waitForTimeout(200);
  ok('4지선다가 나온다', (await page.locator('[data-act="pick"]').count()) === 4);
  await shot(page, '06-quiz-choice');

  for (let i = 0; i < 3; i++) {
    await page.locator('[data-act="pick"]').first().click();
    await page.waitForTimeout(120);
    await click(page, '다음 문제');
  }
  const result = await bodyText(page);
  ok('결과표에 도달한다', result.includes('학습 결과표'));
  await assertNoLeakedMarkup(page, '헌법 결과표');
  ok('등급이 표시된다', /등급 [SAB+CD]/.test(result));
  await shot(page, '07-quiz-result');

  // ---------- theme 3: short answer ----------
  console.log('\n테마 3 · 주관식');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '헌법·규례');
  await page.waitForSelector('.chips button');
  await click(page, '✍️ 주관식');
  await click(page, '+');
  await click(page, '🚀 학습 시작');
  await page.waitForSelector('#quiz-input');

  const answer = await page.evaluate(() => {
    // the queue lives in the view module's state; read the answer off the DOM
    // by re-grading against the bank instead
    return document.querySelector('.question').innerText;
  });
  ok('문제가 보인다', answer.includes('Q1.'));

  await page.fill('#quiz-input', '전혀 관계 없는 답변입니다');
  await click(page, '제출');
  ok('엉뚱한 답은 오답 처리', (await bodyText(page)).includes('오답'));
  await shot(page, '08-quiz-short');

  // ---------- theme 1: recitation + going back ----------
  console.log('\n테마 1 · 암송 · 이전');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-name');
  await page.fill('#study-name', '암송테스터');
  await page.locator('#study-name').blur();
  await page.waitForTimeout(120);
  await click(page, '테스트 · 암송');
  await click(page, '시작하기');
  await page.waitForTimeout(200);
  ok('암송 모드는 구절을 가린다', (await bodyText(page)).includes('버튼을 눌러 구절을 확인'));
  await click(page, '구절 확인');
  ok('확인하면 구절과 자기 평가 버튼이 나온다',
    (await bodyText(page)).includes('막힘없이 외웠어요'));
  await click(page, '✅ 막힘없이 외웠어요');
  ok('평가하면 다음 카드로 간다', (await bodyText(page)).includes('진행 1 /'));
  await click(page, '⬅️ 이전');
  ok('이전 버튼이 되돌린다', (await bodyText(page)).includes('진행 0 /'));

  // ---------- theme 1: reverse lookup (verse -> address) ----------
  console.log('\n테마 1 · 구절 찾기');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await page.selectOption('#study-deck', DECK_ID['sample_verses.csv']);
  await click(page, '테스트 · 구절 찾기');
  await click(page, '시작하기');
  await page.waitForSelector('#verse-input');
  const findText = await bodyText(page);
  ok('구절 찾기는 구절 내용을 보여준다', (await page.locator('.verse').count()) === 1);
  ok('구절 찾기는 장절을 가린다', !findText.includes('📍'));
  await click(page, '💡 힌트');
  ok('힌트가 나온다', (await page.locator('.hintbox').count()) === 1);
  await page.fill('#verse-input', '창세기 1:1');
  await click(page, '제출');
  ok('틀리면 오답과 정답 장절을 보여준다',
    (await bodyText(page)).includes('아쉽네요') && (await page.locator('.location').count()) === 1);
  const answerLoc = (await page.locator('.location').innerText()).replace('📍', '').trim();
  await click(page, '🔄 다시 도전');
  await page.fill('#verse-input', answerLoc.replace(/ /, ''));
  await click(page, '제출');
  ok('장절을 맞히면 정답 처리', (await bodyText(page)).includes('정답입니다'));

  // ---------- theme 1: automatic difficulty from response time ----------
  console.log('\n테마 1 · 암송 · 자동 난이도 · 재출제');
  await openVerseSetup(page, '자동난이도', 'sample_verses.csv');
  await click(page, '테스트 · 암송');
  ok('자동 난이도 스위치가 보인다', (await bodyText(page)).includes('자동 난이도'));
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  const firstCard = await currentLocation(page);

  await click(page, '구절 확인');
  let recited = await bodyText(page);
  ok('암송은 자기 평가 세 단계를 묻는다',
    recited.includes('막힘없이 외웠어요') && recited.includes('조금 막혔어요')
      && recited.includes('기억 안 났어요'));
  ok('걸린 시간이 보인다', /⏱️ \d+초/.test(recited), recited.slice(0, 200));
  ok('네 단계 버튼은 접혀 있다',
    !(await page.locator('button', { hasText: '🎉 쉬움' }).first().isVisible()));
  await assertNoLeakedMarkup(page, '자동 난이도');
  await shot(page, '17-verse-auto-recite');

  await click(page, '❌ 기억 안 났어요');
  ok('못 외운 카드는 완료로 세지 않는다', (await bodyText(page)).includes('진행 0 /'));

  const nextThree = [];
  for (let i = 0; i < 3; i++) {
    nextThree.push(await currentLocation(page));
    await click(page, '구절 확인');
    await click(page, '✅ 막힘없이 외웠어요');
  }
  ok('못 외운 카드 대신 다른 카드가 먼저 나온다', !nextThree.includes(firstCard),
    `${firstCard} / ${nextThree.join(', ')}`);
  ok('세 장 뒤에 그 카드가 다시 나온다', (await currentLocation(page)) === firstCard,
    await currentLocation(page));

  // the second time round is practice: rated, but not logged as another review
  await click(page, '구절 확인');
  await click(page, '✅ 막힘없이 외웠어요');
  ok('다시 나온 카드까지 끝내면 진행이 오른다', (await bodyText(page)).includes('진행 4 /'));
  let log = await reviewLog(page, '자동난이도');
  ok('다시 연습한 번은 복습 기록을 늘리지 않는다', log.length === 4, `${log.length}건`);
  ok('기록: 다시 → 쉬움 × 3 (빠르고 막힘없음)',
    log.map((r) => r.rating).join() === '1,4,4,4', log.map((r) => r.rating).join());
  ok('기록에 모드와 반응 시간이 남는다',
    log.every((r) => r.mode === '암송' && typeof r.seconds === 'number' && r.hints === 0));

  // a clean recitation that took forever is only "hard"
  await skew(page, 10 * 60 * 1000);
  await click(page, '구절 확인');
  ok('느리면 느림으로 표시된다', (await bodyText(page)).includes('느림'));
  await click(page, '✅ 막힘없이 외웠어요');
  log = await reviewLog(page, '자동난이도');
  ok('막힘없이 외웠어도 오래 걸리면 어려움', log[log.length - 1].rating === 2,
    String(log[log.length - 1].rating));

  // the learner can overrule the automatic rating
  await click(page, '구절 확인');
  await click(page, '난이도 직접 고르기');
  await click(page, '😅 어려움');
  log = await reviewLog(page, '자동난이도');
  ok('직접 고른 난이도가 우선한다', log[log.length - 1].rating === 2 && log.length === 6,
    `${log.length}건 / ${log[log.length - 1].rating}`);

  // going back after a miss pulls the card out of its later slot
  const missedCard = await currentLocation(page);
  await click(page, '구절 확인');
  await click(page, '❌ 기억 안 났어요');
  await click(page, '⬅️ 이전');
  ok('이전 버튼이 못 외운 카드를 바로 되돌린다', (await currentLocation(page)) === missedCard);
  await click(page, '구절 확인');
  await click(page, '✅ 막힘없이 외웠어요');
  let repeats = 0;
  for (let guard = 0; guard < 12; guard++) {
    if ((await bodyText(page)).includes('증명합니다')) break;
    if ((await currentLocation(page)) === missedCard) repeats++;
    await click(page, '구절 확인');
    await click(page, '✅ 막힘없이 외웠어요');
  }
  ok('되돌린 카드는 뒤에 또 나오지 않는다', repeats === 0, `${repeats}번`);
  ok('끝까지 마치면 수료증이 나온다', (await bodyText(page)).includes('증명합니다'));

  console.log('\n테마 1 · 받아쓰기 · 자동 난이도 · 띄어쓰기');
  await openVerseSetup(page, '받아쓰기자동', 'sample_verses.csv');
  await click(page, '테스트 · 받아쓰기');
  await click(page, '시작하기');
  await page.waitForSelector('#verse-input');

  let loc = await currentLocation(page);
  await page.fill('#verse-input', '전혀 다른 문장');
  await click(page, '제출');
  ok('틀리면 자동 평가는 다시', (await bodyText(page)).includes('자동 평가 🔁 다시'));
  await click(page, '🔄 다시 도전');
  await page.fill('#verse-input', await verseTextFor(page, 'sample_verses.csv', loc));
  await click(page, '제출');
  const retried = await bodyText(page);
  ok('다시 도전해서 맞혀도 자동 평가는 첫 시도 기준',
    retried.includes('100%') && retried.includes('첫 시도(0%) 기준') && retried.includes('자동 평가 🔁 다시'),
    retried.slice(0, 260));
  await click(page, '➡️ 다음');
  ok('틀린 카드는 완료로 세지 않고 다시 나온다', (await bodyText(page)).includes('진행 0 /'));

  loc = await currentLocation(page);
  await page.fill('#verse-input', await verseTextFor(page, 'sample_verses.csv', loc));
  await click(page, '제출');
  ok('빠르고 정확하면 쉬움', (await bodyText(page)).includes('자동 평가 🎉 쉬움'));
  await click(page, '➡️ 다음');

  loc = await currentLocation(page);
  const spaced = await verseTextFor(page, 'sample_verses.csv', loc);
  await skew(page, 10 * 60 * 1000);
  await page.fill('#verse-input', spaced);
  await click(page, '제출');
  ok('정확해도 오래 걸리면 어려움', (await bodyText(page)).includes('자동 평가 😅 어려움'));
  await click(page, '➡️ 다음');

  loc = await currentLocation(page);
  await click(page, '💡 힌트');
  await page.fill('#verse-input', await verseTextFor(page, 'sample_verses.csv', loc));
  await click(page, '제출');
  ok('힌트를 한 번 쓰면 괜찮음이 한계', (await bodyText(page)).includes('자동 평가 🙂 괜찮음'));
  await click(page, '➡️ 다음');

  loc = await currentLocation(page);
  const runTogether = (await verseTextFor(page, 'sample_verses.csv', loc)).replace(/\s+/g, '');
  await page.fill('#verse-input', runTogether);
  await click(page, '제출');
  ok('띄어쓰기를 모두 붙여 써도 100%', (await bodyText(page)).includes('100%'),
    (await bodyText(page)).slice(0, 200));
  await assertNoLeakedMarkup(page, '받아쓰기 자동 평가');
  log = await reviewLog(page, '받아쓰기자동');
  ok('받아쓰기 기록: 다시 · 쉬움 · 어려움 · 괜찮음',
    log.map((r) => r.rating).join() === '1,4,2,3', log.map((r) => r.rating).join());

  // ---------- theme 1: reverse lookup with part of the verse hidden ----------
  console.log('\n테마 1 · 구절 찾기 · 가리기');
  await openVerseSetup(page, '가리기테스터', 'sample_verses.csv');
  await click(page, '테스트 · 구절 찾기');
  ok('구절 보여주기 설정이 보인다', (await bodyText(page)).includes('구절 보여주기'));
  ok('전체 보기가 기본', (await page.locator('.chip[aria-pressed="true"]', { hasText: '전체 보기' }).count()) === 1);
  ok('전체 보기일 때는 가리는 정도가 없다', !(await bodyText(page)).includes('가리는 정도'));
  await click(page, '앞부분만');
  ok('가리는 정도 선택이 나타난다', (await bodyText(page)).includes('가리는 정도'));
  await click(page, '70%');
  await shot(page, '18-verse-mask-setup');

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await page.selectOption('#study-deck', DECK_ID['sample_verses.csv']);
  await click(page, '테스트 · 구절 찾기');
  ok('가리기 설정이 다음에도 남아 있다',
    (await page.locator('.chip[aria-pressed="true"]', { hasText: '앞부분만' }).count()) === 1
      && (await page.locator('.chip[aria-pressed="true"]', { hasText: '70%' }).count()) === 1);
  await click(page, '시작하기');
  await page.waitForSelector('#verse-input');

  const masked = await page.evaluate(async () => {
    const csv = await (await fetch('./data/sample_verses.csv')).text();
    const mod = await import('./js/lib/csv.js');
    const rows = mod.parseCsv(csv);
    const shown = document.querySelector('.verse__body').innerText.trim();
    const row = rows.find((r) => r.verse_krv.startsWith(shown));
    return {
      shown,
      verse: row ? row.verse_krv : null,
      masks: document.querySelectorAll('.verse__body .mask').length,
      speak: !!document.querySelector('[data-act="speak"]'),
    };
  });
  const verseWords = masked.verse ? masked.verse.split(/\s+/) : [];
  const expectedHidden = Math.min(verseWords.length - 1, Math.max(1, Math.round(verseWords.length * 0.7)));
  ok('앞부분만: 뒤쪽 단어가 가려진다',
    masked.verse && masked.masks === expectedHidden
      && masked.shown === verseWords.slice(0, verseWords.length - expectedHidden).join(' '),
    JSON.stringify(masked));
  const hiddenTail = verseWords.slice(verseWords.length - expectedHidden).join(' ');
  const maskedHtml = await page.locator('.verse__body').innerHTML();
  ok('가려진 부분의 글자는 화면(HTML)에도 없다',
    !maskedHtml.includes(hiddenTail) && !masked.shown.includes(hiddenTail), hiddenTail);
  ok('가린 동안에는 구절 듣기를 숨긴다', masked.speak === false);
  await assertNoLeakedMarkup(page, '구절 찾기 가리기');
  await shot(page, '19-verse-mask-run');

  await page.fill('#verse-input', '창세기 1:1');
  await click(page, '제출');
  const afterMask = await page.evaluate(() => ({
    marked: [...document.querySelectorAll('.verse__body .was-hidden')].map((n) => n.textContent),
    masks: document.querySelectorAll('.verse__body .mask').length,
    text: document.querySelector('.verse__body').innerText,
  }));
  ok('정답을 확인하면 가렸던 단어가 강조되어 나온다',
    afterMask.masks === 0 && afterMask.marked.length === expectedHidden
      && afterMask.text.trim() === masked.verse,
    JSON.stringify(afterMask));
  await shot(page, '20-verse-mask-revealed');

  // scattered gaps keep the opening visible only by chance, but never hide everything
  await click(page, '➡️ 다음');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await page.selectOption('#study-deck', DECK_ID['sample_verses.csv']);
  await click(page, '테스트 · 구절 찾기');
  await click(page, '군데군데 가리기');
  await click(page, '50%');
  await click(page, '시작하기');
  await page.waitForSelector('#verse-input');
  const scattered = await page.evaluate(() => ({
    masks: document.querySelectorAll('.verse__body .mask').length,
    visible: document.querySelector('.verse__body').innerText.trim().split(/\s+/).filter(Boolean).length,
  }));
  ok('군데군데: 일부만 가려지고 일부는 보인다', scattered.masks >= 1 && scattered.visible >= 1,
    JSON.stringify(scattered));

  // ---------- theme 1: random order must hold up with SRS on ----------
  console.log('\n테마 1 · 랜덤 순서');
  const sampleOrder = await csvLocations(page, 'sample_verses.csv');
  let reordered = 0;
  let touching = 0;
  for (let round = 0; round < 4; round++) {
    await openVerseSetup(page, '랜덤테스터', 'sample_verses.csv');
    await click(page, '테스트 · 암송');
    if (round === 0) {
      ok('SRS가 켜져 있다', (await page.locator('[data-act="toggle-srs"][aria-pressed="true"]').count()) === 1);
      await click(page, '랜덤 순서');
    } else {
      ok('랜덤 순서 설정이 다음에도 남아 있다',
        (await page.locator('[data-act="toggle-shuffle"][aria-pressed="true"]').count()) === 1);
    }
    await click(page, '시작하기');
    await page.waitForSelector('.location');
    const seen = [];
    for (let i = 0; i < 6; i++) {
      seen.push(sampleOrder.indexOf(await currentLocation(page)));
      await click(page, '건너뛰기');
    }
    if (seen.join() !== '0,1,2,3,4,5') reordered++;
    for (let i = 1; i < seen.length; i++) if (Math.abs(seen[i] - seen[i - 1]) === 1) touching++;
  }
  ok('SRS가 켜져 있어도 구절이 섞여 나온다', reordered === 4, `${reordered}/4`);
  ok('이어지는 구절이 붙어 나오지 않는다', touching === 0, `${touching}쌍`);

  // ---------- theme 3: wrong-answer notes ----------
  console.log('\n테마 3 · 오답노트');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '헌법·규례');
  await page.waitForSelector('.chips button');
  await click(page, '✍️ 주관식');
  await click(page, '+');
  await click(page, '+');
  await click(page, '🚀 학습 시작');
  await page.waitForSelector('#quiz-input');

  for (let i = 0; i < 2; i++) {
    await page.fill('#quiz-input', '틀린 답');
    await click(page, '제출');
    await click(page, '다음 문제');
  }
  const notes = await bodyText(page);
  ok('오답노트에 두 문제가 담긴다', notes.includes('오답노트 2문제'));
  await click(page, '오답만 다시');
  const requeued = await bodyText(page);
  ok('오답만 다시 풀기가 큐를 되돌린다',
    requeued.includes('진행 0 / 2') && requeued.includes('Q1.'));

  // ---------- stats and backup ----------
  console.log('\n통계 · 백업');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '내 학습 통계');
  await page.fill('#stats-name', '테스트학습자');
  await click(page, '조회');
  const dash = await bodyText(page);
  ok('통계 타일이 보인다', dash.includes('총 복습') && dash.includes('학습 카드'));
  await assertNoLeakedMarkup(page, '통계');

  // The name is remembered between themes, so this learner also owns the
  // reviews logged by the quiz rounds above — assert against storage, not a
  // hard-coded count.
  const logged = await page.evaluate(async () => {
    const mod = await import('./js/lib/storage.js');
    return mod.getUserStats('테스트학습자').total_reviews;
  });
  const tiles = await page.locator('.tile__num').allInnerTexts();
  ok('복습 기록이 집계된다', logged > 0 && tiles[1] === String(logged),
    `logged=${logged} tiles=${JSON.stringify(tiles)}`);
  ok('일자별 그래프가 그려진다', (await page.locator('.bars__col').count()) === 30);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-stats.png`, fullPage: true });

  const backup = await page.evaluate(async () => {
    const mod = await import('./js/lib/storage.js');
    const payload = mod.exportAll();
    return { users: payload.users.length, format: payload.format };
  });
  ok('백업을 만들 수 있다', backup.format === 'b-anki-backup' && backup.users >= 1);

  const roundTrip = await page.evaluate(async () => {
    const mod = await import('./js/lib/storage.js');
    const payload = mod.exportAll();
    localStorage.clear();
    mod.importAll(payload);
    return mod.getUserStats('테스트학습자').total_reviews;
  });
  ok('백업을 되돌려 복원할 수 있다', roundTrip === logged,
    `${logged} → ${roundTrip}`);

  // ---------- theme 3: flashcard ----------
  console.log('\n테마 3 · 플래시카드');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '헌법·규례');
  await page.waitForSelector('.chips button');
  ok('출제 문항 수 기본값은 전체',
    (await page.locator('.stepper__value').innerText()) === '전체');

  await click(page, '📖 플래시카드');
  await click(page, '🚀 학습 시작');
  await page.waitForTimeout(200);
  ok('플래시카드는 답을 가린다', (await bodyText(page)).includes('답을 떠올려'));
  ok('전체 문항이 출제된다', (await bodyText(page)).includes('/ 34'));

  await click(page, '정답 확인');
  const revealed = await bodyText(page);
  ok('정답과 자기평가 버튼이 나온다', revealed.includes('정답') && revealed.includes('확실함'));
  await assertNoLeakedMarkup(page, '플래시카드 정답');
  await click(page, '🙂 알았음');
  ok('자기평가가 다음 문제로 넘긴다', (await bodyText(page)).includes('진행 1 / 34'));

  // ---------- theme 3: the wrong-pick line that used to leak markup ----------
  console.log('\n테마 3 · 오답 선택 표시');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '헌법·규례');
  await page.waitForSelector('.chips button');
  await click(page, '🚀 학습 시작');
  await page.waitForTimeout(200);

  // pick a deliberately wrong option so the "내가 고른 답" line renders
  const wrongPicked = await page.evaluate(() => {
    const answer = document.querySelectorAll('[data-act="pick"]');
    return [...answer].map((b) => b.dataset.value);
  });
  const correctAnswer = await page.evaluate(async () => {
    const mod = await import('./js/lib/csv.js');
    const csv = await (await fetch('./data/quiz_pcusa_constitution.csv')).text();
    const rows = mod.parseCsv(csv);
    const q = document.querySelector('.question').innerText.replace(/^Q\d+\.\s*/, '').trim();
    const row = rows.find((r) => r.question.trim() === q);
    return row ? row.answer : null;
  });
  const wrongOption = wrongPicked.find((v) => v !== correctAnswer);
  await page.locator(`[data-act="pick"][data-value="${wrongOption.replace(/"/g, '\\"')}"]`).click();
  await page.waitForTimeout(150);
  const missed = await bodyText(page);
  ok('오답이면 고른 답을 보여준다', missed.includes('내가 고른 답 · ' + wrongOption),
    missed.slice(0, 160));
  await assertNoLeakedMarkup(page, '객관식 오답');

  // ---------- theme 2: typing, hearts running out ----------
  console.log('\n테마 2 · 받아쓰기 · 게임오버');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '단어순서 외우기');
  await click(page, '✍️ 받아쓰기');
  await click(page, '−');
  await click(page, '−');
  ok('허용 오답을 1로 줄였다', (await page.locator('.stepper__value').innerText()) === '1');
  await click(page, '🎮 게임 시작');
  await page.waitForSelector('#ord-input');

  await page.fill('#ord-input', '창세기');
  await click(page, '확인');
  ok('받아쓰기 정답이 처리된다', (await bodyText(page)).includes('진행 1 / 39'));

  await page.fill('#ord-input', '아무말');
  await click(page, '확인');
  const over = await bodyText(page);
  ok('하트를 다 쓰면 게임 오버', over.includes('게임 오버') && over.includes('1 / 39'));
  await assertNoLeakedMarkup(page, '게임 오버');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/13-ordering-over.png`, fullPage: true });

  // ---------- theme 2: uploaded set, played to the certificate ----------
  console.log('\n테마 2 · CSV 업로드 · 완주');
  const uploadPath = path.join(os.tmpdir(), 'banki-e2e-order.csv');
  fs.writeFileSync(uploadPath, 'order,name_ko,name_en\n2,둘째,Second\n1,첫째,First\n3,셋째,Third\n', 'utf8');

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '단어순서 외우기');
  await page.setInputFiles('input[type=file]', uploadPath);
  await page.waitForTimeout(250);
  ok('업로드한 CSV를 읽는다', (await bodyText(page)).includes('banki-e2e-order.csv'));
  await click(page, '🎮 게임 시작');
  await page.waitForSelector('.wordgrid');
  ok('업로드 단어만 출제된다', (await page.locator('.wordgrid button').count()) === 3);

  for (const word of ['첫째', '둘째', '셋째']) await click(page, word);
  const cleared = await bodyText(page);
  ok('완주하면 인증서가 나온다', cleared.includes('순서 암기 인증서'));
  ok('인증서는 확장자 없이 과목을 적는다',
    cleared.includes('banki-e2e-order') && !cleared.includes('banki-e2e-order.csv'));
  ok('인증서에 기록이 담긴다', cleared.includes('틀린 횟수') && cleared.includes('소요 시간'));
  await assertNoLeakedMarkup(page, '순서 인증서');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/14-ordering-cert.png`, fullPage: true });

  // ---------- theme 1: typing check inside 학습, skip queue, certificate ----------
  console.log('\n테마 1 · 학습 채점 · 건너뛰기 · 수료증');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await page.selectOption('#study-deck', DECK_ID['sample_verses.csv']);
  await page.waitForTimeout(120);
  await click(page, '시작하기');
  await page.waitForTimeout(200);

  await click(page, '🙈 가리기');
  await page.fill('#verse-input', '전혀 다른 문장');
  await click(page, '확인하기');
  const learnGraded = await bodyText(page);
  ok('학습 모드 타이핑도 채점된다', /%/.test(learnGraded) && learnGraded.includes('단어 일치'));
  await assertNoLeakedMarkup(page, '학습 채점');
  await click(page, '👀 다시 읽기');

  const totalVerses = Number((await bodyText(page)).match(/진행 0 \/ (\d+)/)[1]);
  for (let i = 0; i < totalVerses; i++) await click(page, '건너뛰기');
  const queueEnd = await bodyText(page);
  ok('건너뛴 구절을 모아 보여준다', queueEnd.includes(`건너뛴 구절이 ${totalVerses}개`));
  await click(page, '건너뛴 구절 다시 학습');
  ok('건너뛴 구절을 다시 큐에 넣는다', (await bodyText(page)).includes('진행 0 /'));

  for (let i = 0; i < totalVerses; i++) await click(page, '건너뛰기');
  await click(page, '그냥 완료하기');
  const finished = await bodyText(page);
  ok('완료하면 수료증이 나온다', finished.includes('수 료 증'));
  ok('수료증에 구절 수가 들어간다', finished.includes(`${totalVerses}구절`));
  await assertNoLeakedMarkup(page, '성경암송 수료증');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/15-verse-cert.png`, fullPage: true });

  // ---------- theme 1: reading, then jumping into memorization ----------
  console.log('\n테마 1 · 읽기 · 바로 암기');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await page.selectOption('#study-deck', DECK_ID['sample_verses.csv']);
  await page.waitForTimeout(120);
  await click(page, '전체 구절 읽어보기');
  await page.waitForSelector('.readitem');
  const verseItems = await page.locator('.readitem').count();
  ok('구절집 전체를 읽기 목록으로 볼 수 있다', verseItems >= 3, `${verseItems}개`);
  await assertNoLeakedMarkup(page, '구절 읽기');
  await shot(page, '16-verse-read');

  const pickedRef = (await page.locator('.readitem .location').nth(2).innerText())
    .replace('📍', '').trim();
  await page.fill('#study-search', pickedRef);
  await page.waitForTimeout(150);
  const narrowed = await page.locator('.readitem:not([hidden])').count();
  ok('검색이 목록을 좁힌다', narrowed >= 1 && narrowed < verseItems, `${narrowed} / ${verseItems}`);
  await page.fill('#study-search', '');
  await page.waitForTimeout(150);
  ok('검색어를 지우면 전부 다시 보인다',
    (await page.locator('.readitem:not([hidden])').count()) === verseItems);

  await page.locator('.readitem').nth(2).locator('[data-mode="받아쓰기"]').click();
  await page.waitForSelector('#verse-input');
  const jumped = await bodyText(page);
  ok('읽던 구절에서 바로 받아쓰기로 넘어간다', jumped.includes(pickedRef), jumped.slice(0, 140));
  ok('고른 구절부터 끝까지 이어서 학습한다',
    jumped.includes(`진행 0 / ${verseItems - 2}`), jumped.slice(0, 140));

  // 고른 구절만: a single-verse session, with a way back to the list
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await page.selectOption('#study-deck', DECK_ID['sample_verses.csv']);
  await page.waitForTimeout(120);
  await click(page, '전체 구절 읽어보기');
  await page.waitForSelector('.readitem');
  await click(page, '고른 구절만 학습');
  await page.locator('.readitem').nth(1).locator('[data-mode="학습"]').click();
  await page.waitForTimeout(200);
  ok('고른 구절만 켜면 그 구절 하나만 학습한다',
    (await bodyText(page)).includes('진행 0 / 1'));
  await click(page, '📖 목록');
  ok('학습 중에도 목록으로 돌아갈 수 있다',
    (await bodyText(page)).includes('하던 학습 이어서'));
  await click(page, '하던 학습 이어서 하기');
  ok('목록에서 하던 학습으로 돌아온다', (await bodyText(page)).includes('진행 0 / 1'));

  // ---------- theme 1: choosing how many verses to study ----------
  console.log('\n테마 1 · 학습 구절 수');
  const countFile = 'kpccw 2026 성경암송.csv';
  const countLearner = '개수테스터';
  const countLocations = await csvLocations(page, countFile);
  const countTotal = countLocations.length;

  const countValue = () => page.locator('#count-value').innerText();
  const countDesc = () => page.locator('#count-desc').innerText();
  const chooseCount = async (value) => {
    await page.locator(`[data-act="count-set"][data-value="${value}"]`).click();
    await page.waitForTimeout(120);
  };
  // The stepper is clicked from inside the page so a long run of presses stays quick.
  const stepCount = async (direction, times = 1) => {
    await page.evaluate(({ direction, times }) => {
      for (let i = 0; i < times; i++) document.querySelector(`[data-act="count-${direction}"]`).click();
    }, { direction, times });
    await page.waitForTimeout(120);
  };
  const setSwitch = async (action, wanted) => {
    const button = page.locator(`[data-act="${action}"]`);
    if ((await button.getAttribute('aria-pressed') === 'true') !== wanted) {
      await button.click();
      await page.waitForTimeout(120);
    }
  };
  /** The locations a session shows, found by skipping through `cards` of them. */
  const walkSession = async (cards) => {
    const seen = [];
    for (let i = 0; i < cards; i++) {
      seen.push(await currentLocation(page));
      await click(page, '건너뛰기');
    }
    return seen;
  };
  const sessionSize = async () => Number(((await bodyText(page)).match(/진행 0 \/ (\d+)/) || [])[1]);
  const openCountSetup = async (file = countFile) => {
    await openVerseSetup(page, countLearner, file);
    await page.waitForSelector('#count-value');
  };

  await openCountSetup();
  ok('설정 화면에 학습할 구절 수가 있다', (await bodyText(page)).includes('학습할 구절 수'));
  ok('구절 수는 처음에 전체다',
    (await countValue()) === '전체' && (await countDesc()) === `전체 ${countTotal}구절`,
    `${await countValue()} / ${await countDesc()}`);
  const presets = [5, 10, 15, 20].filter((n) => n < countTotal);
  ok('자주 쓰는 구절 수가 칩으로 나온다',
    (await page.locator('[data-act="count-set"]').count()) === presets.length + 1);
  await assertNoLeakedMarkup(page, '구절 수 선택');
  await shot(page, '20-verse-count');

  await chooseCount(10);
  ok('칩으로 구절 수를 고른다',
    (await countValue()) === '10' && (await countDesc()) === `전체 ${countTotal}구절 중 10구절`,
    `${await countValue()} / ${await countDesc()}`);
  ok('고른 칩이 눌린 상태로 보인다',
    (await page.locator('[data-act="count-set"][data-value="10"]').getAttribute('aria-pressed')) === 'true');
  await stepCount('up');
  ok('+ 로 하나 늘린다', (await countValue()) === '11');
  await stepCount('down', 2);
  ok('− 로 하나씩 줄인다', (await countValue()) === '9');
  await stepCount('down', countTotal);
  ok('한 구절 아래로는 줄지 않는다', (await countValue()) === '1');
  await stepCount('up', countTotal);
  ok('끝까지 늘리면 전체가 된다', (await countValue()) === '전체');
  await stepCount('down');
  ok('전체에서 줄이면 한 구절이 빠진다', (await countValue()) === String(countTotal - 1));

  // 7 verses, shuffled: the chosen number comes out, all different, and it survives a reload
  await chooseCount(5);
  await stepCount('up', 2);
  await openCountSetup();
  ok('고른 구절 수가 다시 열어도 남아 있다', (await countValue()) === '7', await countValue());
  await setSwitch('toggle-shuffle', true);
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  ok('고른 개수만큼만 출제된다', (await sessionSize()) === 7, String(await sessionSize()));
  const sevenSeen = await walkSession(7);
  ok('섞어도 서로 다른 일곱 구절이 나온다',
    new Set(sevenSeen).size === 7 && sevenSeen.every((loc) => countLocations.includes(loc)),
    sevenSeen.join(', '));
  ok('일곱 구절이 끝나면 큐가 끝난다', (await bodyText(page)).includes('건너뛴 구절이 7개'));

  // SRS: the cut keeps due cards first, then new ones; what was studied today waits
  await openCountSetup();
  await setSwitch('toggle-shuffle', false);
  await chooseCount(0);
  await click(page, '테스트 · 암송');
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  for (let i = 0; i < 3; i++) {
    await click(page, '구절 확인');
    await click(page, '✅ 막힘없이 외웠어요');
  }
  ok('앞의 세 구절을 외운 것으로 기록했다', (await bodyText(page)).includes('진행 3 /'));

  await openCountSetup();
  await chooseCount(5);
  await click(page, '테스트 · 암송');
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  const newFirst = await walkSession(5);
  ok('오늘 외운 구절은 뒤로 미루고 새 구절부터 고른다',
    newFirst.join() === countLocations.slice(3, 8).join(), newFirst.join(', '));

  // two cards from the end of the file become due, as if reviewed long ago —
  // saved under the old file-name key, the way a browser from before decks
  // has them. Reopening the page moves them to the deck id.
  await page.evaluate(({ name, file, locations }) => {
    const key = `banki.v1.user.${name}`;
    const record = JSON.parse(localStorage.getItem(key));
    locations.forEach((location) => {
      record.cards[`${file} ${location}`] = {
        ease: 2.5, interval_days: 1, repetitions: 1,
        last_reviewed: '1999-12-31', due_date: '2000-01-01', lapses: 0,
      };
    });
    localStorage.setItem(key, JSON.stringify(record));
  }, { name: countLearner, file: countFile, locations: countLocations.slice(-2) });
  await openCountSetup();
  ok('복습할 카드 수는 그대로 알려 준다',
    (await bodyText(page)).includes('오늘 복습할 카드 2개'));
  const movedKeys = await page.evaluate(({ name, file }) => {
    const record = JSON.parse(localStorage.getItem(`banki.v1.user.${name}`));
    const keys = Object.keys(record.cards);
    return { old: keys.filter((k) => k.startsWith(`${file} `)).length, total: keys.length };
  }, { name: countLearner, file: countFile });
  ok('옛 파일 이름으로 저장된 진도가 덱 id로 옮겨진다', movedKeys.old === 0 && movedKeys.total > 0,
    JSON.stringify(movedKeys));
  await click(page, '테스트 · 암송');
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  const dueFirst = await walkSession(5);
  ok('복습할 구절이 먼저, 남는 자리는 새 구절로 채운다',
    dueFirst.join() === [...countLocations.slice(-2), ...countLocations.slice(3, 6)].join(),
    dueFirst.join(', '));

  // the reading list: jump in and study that many from the picked verse
  await openCountSetup();
  await chooseCount(5);
  await click(page, '전체 구절 읽어보기');
  await page.waitForSelector('.readitem');
  ok('읽기 화면에도 구절 수가 있다', (await countValue()) === '5');
  ok('범위 설명에 구절 수가 들어간다', (await bodyText(page)).includes('최대 5구절'));
  await assertNoLeakedMarkup(page, '읽기 · 구절 수');
  await page.locator('.readitem').nth(2).locator('[data-mode="학습"]').click();
  await page.waitForSelector('.location');
  ok('고른 구절부터 정한 개수만 이어서 학습한다',
    (await sessionSize()) === 5 && (await currentLocation(page)) === countLocations[2],
    `${await sessionSize()}개 · ${await currentLocation(page)}`);
  await click(page, '📖 목록');
  await page.locator('.readitem').nth(countTotal - 2).locator('[data-mode="학습"]').click();
  await page.waitForSelector('.location');
  ok('끝 근처에서는 남은 구절만큼만 학습한다', (await sessionSize()) === 2, String(await sessionSize()));
  await click(page, '📖 목록');
  await click(page, '고른 구절만 학습');
  ok('고른 구절만 학습하면 구절 수는 숨긴다', (await page.locator('#count-value').count()) === 0);

  // a saved count bigger than another file means all of that file
  await openCountSetup();
  await chooseCount(presets[presets.length - 1] || 0);
  const biggest = await countValue();
  const smallFile = 'sample_verses.csv';
  const smallTotal = (await csvLocations(page, smallFile)).length;
  await page.selectOption('#study-deck', DECK_ID[smallFile]);
  await page.waitForFunction(
    (n) => document.querySelector('#count-desc')?.textContent.includes(`전체 ${n}구절`), smallTotal);
  const smallShows = Number(biggest) >= smallTotal ? '전체' : biggest;
  ok('작은 구절집에서는 넘치는 구절 수를 전체로 본다', (await countValue()) === smallShows,
    `${biggest} → ${await countValue()}`);
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  ok('작은 구절집은 있는 만큼만 출제된다',
    (await sessionSize()) === Math.min(Number(biggest) || Infinity, smallTotal), String(await sessionSize()));
  await openCountSetup();
  ok('큰 구절집으로 돌아오면 고른 구절 수가 그대로다', (await countValue()) === biggest, await countValue());
  await chooseCount(0);
  ok('전체를 고르면 모든 구절을 출제한다', (await countValue()) === '전체');
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  ok('전체로 되돌리면 모든 구절이 나온다', (await sessionSize()) === countTotal, String(await sessionSize()));

  // ---------- theme 3: reading the bank, then jumping into a question ----------
  console.log('\n테마 3 · 문제집 읽기 · 바로 풀기');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '헌법·규례');
  await page.waitForSelector('.chips button');
  await click(page, '문제집 읽어보기');
  await page.waitForSelector('.readitem');
  const quizItems = await page.locator('.readitem').count();
  ok('문제집 전체를 읽을 수 있다', quizItems >= 30, `${quizItems}문제`);
  ok('읽기 목록은 정답도 함께 보여준다',
    (await page.locator('.readitem .answerbox').count()) === quizItems);
  await assertNoLeakedMarkup(page, '문제집 읽기');
  await shot(page, '17-quiz-read');

  const firstQuestion = (await page.locator('.readitem .readitem__text').first().innerText())
    .trim().slice(0, 20);
  await page.fill('#study-search', firstQuestion);
  await page.waitForTimeout(150);
  const quizNarrowed = await page.locator('.readitem:not([hidden])').count();
  ok('문제 검색이 목록을 좁힌다', quizNarrowed >= 1 && quizNarrowed < quizItems,
    `${quizNarrowed} / ${quizItems}`);
  await page.fill('#study-search', '');
  await page.waitForTimeout(150);

  const secondQuestion = (await page.locator('.readitem .readitem__text').nth(1).innerText())
    .trim();
  await page.locator('.readitem').nth(1).locator('[data-mode="주관식"]').click();
  await page.waitForSelector('#quiz-input');
  const quizJumped = await bodyText(page);
  ok('읽던 문제에서 바로 주관식으로 넘어간다', quizJumped.includes(secondQuestion.slice(0, 15)),
    quizJumped.slice(0, 140));
  ok('고른 문제부터 이어서 푼다', quizJumped.includes(`진행 0 / ${quizItems - 1}`),
    quizJumped.slice(0, 140));

  // ---------- theme 2: reading the order, then starting from one book ----------
  console.log('\n테마 2 · 순서 읽기 · 고른 책부터');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '단어순서 외우기');
  await click(page, '순서 읽어보기');
  await page.waitForSelector('.readitem');
  ok('구약 39권이 순서대로 나온다', (await page.locator('.readitem').count()) === 39);
  ok('책 소개도 함께 읽을 수 있다', (await bodyText(page)).includes('창세기'));
  await assertNoLeakedMarkup(page, '순서 읽기');
  await shot(page, '18-ordering-read');

  await page.fill('#study-search', '이사야');
  await page.waitForTimeout(150);
  ok('책 검색이 목록을 좁힌다', (await page.locator('.readitem:not([hidden])').count()) < 39);
  await page.fill('#study-search', '');
  await page.waitForTimeout(150);

  await page.locator('.readitem').nth(35).locator('[data-mode="클릭 배열"]').click();
  await page.waitForSelector('.wordgrid');
  ok('고른 책부터 남은 책만 출제된다',
    (await page.locator('.wordgrid button').count()) === 4);
  ok('시작 지점이 부제에 적힌다', (await bodyText(page)).includes('부터'));

  // ---------- one study screen for every deck ----------
  console.log('\n통합 학습 화면');
  const studyDeck = () => page.locator('#study-deck').inputValue();
  const pressedMode = () => page.locator('[data-act="mode"][aria-pressed="true"]').innerText();
  const openHash = async (hash) => {
    await page.evaluate((h) => { window.location.hash = h; }, hash);
    await page.waitForTimeout(250);
    // every card type's setup screen has a start button once its deck is ready
    await page.waitForSelector('[data-act="start"]');
  };

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  ok('학습 화면 주소에 덱 id가 들어간다', page.url().endsWith('#/study/kpccw-2026-verses'), page.url());
  const shippedDecks = await page.evaluate(async () =>
    (await (await fetch('./data/decks.json')).json()).decks.length);
  ok('덱 고르기 하나에 모든 카드 유형의 덱이 있다',
    (await page.locator('#study-deck optgroup').count()) === 3
      && (await page.locator('#study-deck option').count()) === shippedDecks);
  ok('앱바가 열린 덱의 이름을 보여 준다',
    (await page.locator('.appbar__title').innerText()).includes('kpccw 2026 성경암송'));

  await page.fill('#study-name', '통합학습자');
  await page.locator('#study-name').blur();
  await page.waitForTimeout(120);
  await click(page, '테스트 · 암송');
  await page.selectOption('#study-deck', 'sample-verses');
  await page.waitForFunction(
    () => document.querySelector('#count-desc')?.textContent.includes('전체 10구절'));
  ok('같은 유형의 덱으로 바꾸면 고른 모드가 그대로다', (await pressedMode()).includes('암송'));
  ok('덱을 바꾸면 주소도 바뀐다', page.url().endsWith('#/study/sample-verses'), page.url());

  // another card type, without leaving the screen
  await page.selectOption('#study-deck', 'pcusa-constitution-quiz');
  await page.waitForSelector('.chips button');
  ok('같은 화면에서 문답 덱이 열린다',
    page.url().endsWith('#/study/pcusa-constitution-quiz')
      && (await page.locator('[data-act="mode"]').count()) === 3
      && (await bodyText(page)).includes('🚀 학습 시작'));
  ok('문답 덱은 객관식으로 시작한다', (await pressedMode()).includes('객관식'));
  ok('덱을 바꿔도 이름이 그대로다', (await page.locator('#study-name').inputValue()) === '통합학습자');
  await assertNoLeakedMarkup(page, '통합 화면 · 문답 설정');

  await page.selectOption('#study-deck', 'bible-books-nt');
  await page.waitForSelector('[data-act="lives-up"]');
  ok('같은 화면에서 순서 덱이 열린다',
    (await page.locator('[data-act="mode"]').count()) === 2 && (await studyDeck()) === 'bible-books-nt');
  await click(page, '🎮 게임 시작');
  await page.waitForSelector('.wordgrid');
  ok('고른 덱(신약 27권)으로 게임이 열린다', (await page.locator('.wordgrid button').count()) === 27);
  await assertNoLeakedMarkup(page, '통합 화면 · 순서 게임');

  // the address reopens the same deck
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#study-deck');
  ok('새로고침해도 같은 덱이 열린다', (await studyDeck()) === 'bible-books-nt');
  await openHash('#/study/discipleship-verses');
  ok('주소를 바꾸면 그 덱이 열린다',
    (await studyDeck()) === 'discipleship-verses' && (await bodyText(page)).includes('시작하기'));
  await openHash('#/study/no-such-deck');
  ok('없는 덱 주소는 첫 덱으로 열린다', (await studyDeck()) === 'kpccw-2026-verses', page.url());

  // addresses from before the screens were merged
  for (const [oldRoute, deckId] of [
    ['verse', 'kpccw-2026-verses'], ['ordering', 'bible-books-ot'], ['quiz', 'pcusa-constitution-quiz'],
  ]) {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await openHash(`#/${oldRoute}`);
    await page.waitForSelector('#study-deck');
    ok(`예전 주소 #/${oldRoute} 도 학습 화면으로 열린다`,
      (await studyDeck()) === deckId && page.url().endsWith(`#/study/${deckId}`), page.url());
  }

  // progress still lands under the deck id, whichever way the deck was opened
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await openHash('#/study/sample-verses');
  await page.waitForSelector('#study-deck');
  await click(page, '시작하기');
  await page.waitForSelector('.location');
  const unifiedLocation = await currentLocation(page);
  await click(page, '✅ 학습완료');
  const unifiedCards = await page.evaluate(() =>
    Object.keys(JSON.parse(localStorage.getItem('banki.v1.user.통합학습자') || '{}').cards || {}));
  ok('통합 화면의 진도도 덱 id로 저장된다',
    unifiedCards.includes(`sample-verses ${unifiedLocation}`), JSON.stringify(unifiedCards));

  // ---------- dark mode ----------
  console.log('\n다크 모드 · 키보드');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('[data-act="theme"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-act="theme"]').click();
  await page.waitForTimeout(150);
  ok('테마 토글이 dark까지 순환한다',
    (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await shot(page, '09-home-dark');

  await click(page, '성경구절 암기');
  await page.waitForSelector('#study-deck');
  await click(page, '시작하기');
  await page.waitForTimeout(200);
  const before = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--verse-size'));
  await page.keyboard.press('a');
  await page.waitForTimeout(100);
  const after = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--verse-size'));
  ok('A 키로 글자가 커진다', parseInt(after, 10) === parseInt(before, 10) + 4,
    `${before} → ${after}`);

  await page.keyboard.press('z');
  await page.waitForTimeout(100);
  const shrunk = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--verse-size'));
  ok('Z 키로 글자가 작아진다', parseInt(shrunk, 10) === parseInt(before, 10),
    `${after} → ${shrunk}`);

  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  ok('스페이스가 기본 동작을 누른다', (await bodyText(page)).includes('구절을 떠올려'));
  await shot(page, '10-verse-dark');

  // ---------- mobile ----------
  console.log('\n모바일 레이아웃');
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto(BASE, { waitUntil: 'networkidle' });
  const overflow = await mobile.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok('가로 스크롤이 없다', overflow <= 0, `overflow ${overflow}px`);
  if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/11-mobile.png`, fullPage: true });

  await click(mobile, '성경구절 암기');
  await mobile.waitForSelector('#study-deck');
  await mobile.waitForSelector('#count-value');
  const setupOverflow = await mobile.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok('구절 수 선택이 있어도 설정 화면에 가로 스크롤이 없다', setupOverflow <= 0,
    `overflow ${setupOverflow}px`);
  await click(mobile, '전체 구절 읽어보기');
  await mobile.waitForSelector('.readitem');
  const readOverflow = await mobile.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok('읽기 목록도 가로 스크롤이 없다', readOverflow <= 0, `overflow ${readOverflow}px`);
  if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/19-mobile-read.png`, fullPage: true });
  await mobile.close();

  ok('자바스크립트 오류가 없다', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    failures.forEach((f) => console.error(`  ✗ ${f}`));
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
