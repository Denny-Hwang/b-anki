# B-Anki

성경 구절 암송, 성경 66권 순서, PCUSA 헌법·규례 학습문제를 **간격 반복(SRS)** 으로 익히는 웹 앱.
[Anki](https://apps.ankiweb.net/)처럼 어려운 카드는 자주, 쉬운 카드는 드물게 나옵니다.

**웹앱**: https://denny-hwang.github.io/b-anki/ — 서버 없이 브라우저에서 바로 돌아갑니다.

## Features

### 테마 1 · 성경구절 암기
- **📖 읽기**: 구절집 전체를 정독하다가, 마음에 남는 구절에서 바로
  학습 · 암송 · 받아쓰기로 넘어갑니다 (검색 · 개역한글/WEB 나란히 보기 · 듣기)
- **네 가지 모드**: 학습(보고 가리고 복습) · 암송 · 받아쓰기 · 구절 찾기(구절 내용을 보고 장절 맞히기 — `롬 12:1`·`로마서 12장 1절` 모두 인정, 책·장만 맞으면 부분 점수)
- **구절 찾기 가리기**: 구절 전체 대신 `앞부분만` · `뒷부분만` · `군데군데 가리기`(30/50/70%)로 일부만 보여 줍니다. 정답을 확인하면 가렸던 부분이 강조됩니다
- **학습할 구절 수**: 설정에서 `5 · 10 · 15 · 20 · 전체` 칩이나 `−` `+` 로 한 번에 공부할 구절 수를 고릅니다(기본은 전체, 선택은 저장됩니다). SRS가 켜져 있으면 복습할 카드 → 새 카드 → 아직 이른 카드 순으로 그 수만큼만 나오고, 랜덤 순서와 함께 쓰면 무작위로 뽑습니다. 읽기에서 고른 구절부터 시작할 때도 그 수만큼만 이어서 학습합니다
- **랜덤 순서**: SRS가 켜져 있어도 섞입니다(복습할 카드가 먼저, 같은 순위 안에서 무작위). 원래 이어지던 구절이 나란히 나오지 않게 흩어 놓습니다
- **간격 반복(SRS)**: SM-2 알고리즘 — 어려운 카드는 자주, 쉬운 카드는 드물게
- **⏱️ 자동 난이도**: 정답 여부 · 걸린 시간 · 힌트 사용으로 난이도를 자동 평가합니다. 속도는 고정 기준이 아니라 **내 최근 평균 속도**와 비교하므로 타자가 느린 사람도 불리하지 않습니다 (아래 표). 언제든 `난이도 직접 고르기`로 바꿀 수 있고, 설정에서 끌 수 있습니다
- **같은 세션 재출제**: `다시`로 평가된 카드는 3장 뒤에, 어렵게 푼 카드는 6장 뒤에 한 번 더 나옵니다 (최대 2회 / 1회). 다시 나온 카드는 연습이라 복습 횟수를 또 올리지 않습니다
- **4단계 난이도 평가**: 다시 / 어려움 / 괜찮음 / 쉬움 (Anki 스타일)
- **점진적 힌트**: 초성 → 첫 단어 → 첫 어절 → 절반
- **받아쓰기 채점**: 구두점 무시 + Levenshtein 기반 유사어 부분 인정. **띄어쓰기는 틀려도 감점하지 않습니다** (`아무 것도` / `아무것도`)
- **TTS 듣기**: Web Speech API로 한/영 구절 음성 재생
- **다중 사용자**: 이름별로 진도/통계 분리 저장

#### 자동 난이도 규칙

| 정확도 | 빠름 | 보통 | 느림 |
|---|---|---|---|
| 정확 (95%↑ · 막힘없이 외움) | 🎉 쉬움 | 🙂 괜찮음 | 😅 어려움 |
| 대체로 정확 (80–94%) | 🙂 괜찮음 | 🙂 괜찮음 | 😅 어려움 |
| 부분 (50–79% · 조금 막힘) | 😅 어려움 | 😅 어려움 | 😅 어려움 |
| 오답 (50%↓ · 기억 안 남) | 🔁 다시 | 🔁 다시 | 🔁 다시 |

힌트를 한 번 쓰면 최대 `괜찮음`, 두 번 이상이면 최대 `어려움`입니다. 다시 도전해서 맞혀도
**첫 시도**를 기준으로 평가합니다. 속도는 구절 길이로 정한 기준 시간 대비 걸린 시간을
내 최근 정답 기록(모드별 최대 30건의 중앙값)과 견주어 정하며, 기록이 없을 때는 기본값을 씁니다.
다른 탭에 가 있던 시간은 빼고 잽니다. 암송은 정답이 없으므로 `막힘없이 / 조금 막혀 / 기억 안 남`을
직접 고르고, 막힘없이 외운 경우에만 속도가 반영됩니다. 구현은 `web/js/lib/pace.js`입니다.

### 테마 2 · 단어 순서 외우기
- **📖 읽기**: 순서와 책별 내용 요약을 훑어보다가, 고른 책부터 게임을 시작합니다
- **데이터셋**: 구약 39권 · 신약 27권 · 통합 66권 · 사용자 CSV
- **두 모드**: 🖱️ 클릭 배열 · ✍️ 받아쓰기
- **하트 시스템**: 허용 오답 1–10회 조정
- **단계적 힌트**: 책별 내용 요약 → 초성 → 글자수 (3단계)
- **이모지 배지**: 66권 각각 고유 이모지

### 테마 3 · PCUSA 헌법·규례 학습문제
- **📖 읽기**: 문제 · 정답 · 해설을 통째로 읽어보다가, 익히고 싶은 문제에서
  바로 플래시카드 · 객관식 · 주관식으로 넘어갑니다
- **문제은행**: 신임 제직 세미나 "PCUSA 직제사역의 이해" 5~7쪽 학습문제 34문제 (6개 분야)
- **세 가지 방식**: 📖 플래시카드(자기평가) · 🔤 객관식(4지선다) · ✍️ 주관식(직접 입력)
- **분야별 출제**: 교회의 구조와 헌법 · 당회 · 직제사역의 임기 · 직분과 제직선출 · 공천위원회 · 공동의회
- **자동 채점**: 주관식은 유사어 부분 인정, 대체 정답(`accept`) 허용
- **해설 제공**: 해설이 적힌 문제는 헌법 근거와 배경을 함께 표시 (현재 34문제 중 7문제)
- **📝 오답노트**: 틀린/부분정답 문제만 골라 다시 풀기
- **간격 반복(SRS)**: 테마 1과 동일한 SM-2 스케줄링을 문제 단위로 적용

### 공통
- **🗂️ 학습 화면 하나**: 세 테마가 같은 학습 화면을 씁니다. 화면 위의 `학습할 덱`에서 구절 · 순서 · 문답
  어느 덱으로든 바로 바꿀 수 있고, 이름과 (같은 유형의 덱이라면) 고른 모드가 그대로 따라옵니다.
  주소가 `#/study/<덱 id>`라서 덱마다 즐겨찾기를 해 둘 수 있습니다
- **📖 읽기 → 암기 이어가기**: 세 테마 모두 먼저 읽어볼 수 있고, 고른 지점부터
  끝까지 이어서 하거나 `고른 것만` 켜서 그 하나만 익힐 수 있습니다
- **📊 통계 대시보드**: 학습 스트릭, 평균 정확도, 일자별 복습량, 어려운 카드 Top
- **💾 백업**: 학습 기록을 JSON으로 내보내고 다른 기기에서 불러오기
- **📥 PNG 인증서**: 완료 시 html2canvas로 저장 가능
- **⌨️ 키보드 단축키**: Space · ←→ · H(힌트) · A/Z(글자 크기)
- **🌙 다크 모드**: 시스템 설정 자동 + 수동 전환
- **📱 모바일 반응형**
- **📲 홈 화면에 설치 · 오프라인**: 휴대폰 홈 화면에 추가하면 앱처럼 열리고, 한 번 연 뒤에는
  인터넷이 없어도 학습할 수 있습니다 (아래 [앱으로 설치하기 · 오프라인](#앱으로-설치하기--오프라인))
- **♿ 접근성**: aria-label, focus-visible 아웃라인, reduced-motion 대응
- **🔁 새로고침 안전**: 진도·이름·글자 크기를 브라우저에 영속화

## 학습 기록은 어디에 저장되나요?

**이 브라우저 안에만** 저장됩니다(localStorage). 기록이 서버로 전송되지 않으므로:

- 앱을 다시 배포해도 진도가 사라지지 않습니다
- 다른 사람이 내 이름을 알아도 내 기록을 볼 수 없습니다
- 대신 **기기 간 자동 동기화는 되지 않습니다** — 홈 화면의
  **백업 내려받기 / 불러오기**로 옮기세요

## 앱으로 설치하기 · 오프라인

웹앱은 PWA입니다. 설치해도 주소만 다를 뿐 같은 사이트이고, 학습 기록도 같은 브라우저 저장소를 씁니다.

- **Android (Chrome)**: 메뉴 → `홈 화면에 추가` 또는 `앱 설치`
- **iPhone · iPad (Safari)**: 공유 버튼 → `홈 화면에 추가`
- **PC (Chrome · Edge)**: 주소창 오른쪽의 설치 아이콘

한 번 온라인으로 열면 사이트 전체(화면 · 덱 CSV)가 기기에 보관되어, 그 뒤로는 인터넷이 없어도 열립니다.
`이제 오프라인에서도 열 수 있습니다`라는 알림이 뜨면 보관이 끝난 것입니다.

### 새 배포가 옛 캐시에 막히지 않게

서비스 워커(`web/sw.js`)는 두 가지 규칙으로 동작합니다.

1. **네트워크가 먼저입니다.** 앱의 파일은 항상 서버에 먼저 묻고(브라우저 HTTP 캐시도 거치지 않고 재검증),
   보관해 둔 사본은 네트워크가 실패하거나 서버가 5xx로 답하거나 4초 넘게 걸릴 때만 씁니다. 그래서 온라인인
   사람은 워커가 오래됐든 갱신에 실패했든 항상 최신 배포를 봅니다.
2. **오프라인 사본은 배포 하나를 통째로 담습니다.** `scripts/build_site.py`가 사이트 파일 전체의 해시를
   버전으로, 파일 목록과 함께 `sw.js`에 적어 넣습니다. 워커는 설치할 때 그 목록을 전부 받아
   `b-anki-site-<버전>` 캐시에 담고(하나라도 실패하면 설치 자체가 취소), 활성화될 때 옛 버전의 캐시를 지웁니다.
   그 뒤로는 이 캐시에 아무것도 더하지 않으므로 오프라인에서 두 배포의 파일이 섞이지 않습니다.

파일이 하나라도 바뀌면 버전이 바뀌므로 따로 버전 번호를 올릴 필요가 없습니다. 워커는 Cache Storage만
다루고, 학습 기록이 들어 있는 localStorage에는 접근할 수 없습니다. 글꼴과 인증서 라이브러리처럼 버전이
고정된 CDN 파일은 처음 받은 뒤 `b-anki-cdn-v1` 캐시에 따로 보관합니다.

```bash
# 매니페스트 · 아이콘 · 서비스 워커 동작 (브라우저 없이)
node web/tests/pwa.test.mjs

# 실제 브라우저에서 오프라인 · 새 배포 (사이트 사본을 직접 서빙합니다)
python3 scripts/build_site.py
node web/tests/pwa.e2e.test.mjs

# 아이콘 다시 그리기 (표준 라이브러리만 사용)
python3 scripts/gen_icons.py
```

## 개발

정적 사이트라 빌드 도구도 번들러도 필요 없습니다. Python은 데이터 복사와
`decks.json` 생성에만 쓰입니다.

```bash
# 빌드해서 로컬에서 띄우기 → http://localhost:8123
python3 scripts/build_site.py
python3 -m http.server -d _site 8123
```

### 테스트

```bash
# 1) 파이썬 기준 구현
pip install -r requirements.txt pytest
python -m pytest tests/ -v

# 2) 자바스크립트 포팅이 파이썬과 동일한지 (1,818개 검사)
python3 scripts/gen_fixtures.py
node web/tests/logic.test.mjs

# 3) 덱 목록 · 옛 진도 옮기기
node web/tests/decks.test.mjs

# 4) 통합 학습 화면 (브라우저 없이 카드 유형별로 화면을 그려 봅니다)
node web/tests/study.test.mjs

# 5) 실제 브라우저에서 세 테마 전체 흐름
npm install --no-save playwright && npx playwright install chromium
python3 scripts/build_site.py
python3 -m http.server -d _site 8123 &
node web/tests/e2e.test.mjs
```

크로미움이 이미 깔린 환경에서는 `CHROMIUM_PATH=/path/to/chrome`으로
내려받기를 건너뛸 수 있습니다.

## Architecture

브라우저에서 전부 실행되는 정적 사이트입니다. `banki/` 파이썬 패키지는
채점·SRS·힌트·문제 로직의 **기준 구현(reference implementation)** 으로 남아 있고,
`web/js/lib/`의 자바스크립트 포팅이 이와 같은 결과를 내는지 골든 픽스처로 검증합니다.

```
b-anki/
├── web/                       # GitHub Pages로 배포되는 정적 사이트
│   ├── index.html
│   ├── manifest.webmanifest   # 설치 정보 (이름 · 아이콘 · 시작 주소)
│   ├── sw.js                  # 서비스 워커: 네트워크 우선 + 배포별 오프라인 사본
│   ├── icons/                 # scripts/gen_icons.py 가 그린 앱 아이콘
│   ├── styles/app.css         # 디자인 토큰 · 컴포넌트 · 다크 모드
│   ├── js/
│   │   ├── app.js             # 진입점: 전역 액션 + 키보드 단축키
│   │   ├── router.js          # 뷰 등록 · 주소(#/study/<덱 id>) · 리렌더 루프
│   │   ├── ui.js              # 이스케이핑 템플릿, 앱바, 토스트, 컨페티
│   │   ├── lib/
│   │   │   ├── csv.js         # RFC 4180 파서
│   │   │   ├── grading.js     # ← banki/grading.py 포팅
│   │   │   ├── srs.js         # ← banki/srs.py 포팅
│   │   │   ├── hints.js       # ← banki/hints.py 포팅
│   │   │   ├── pace.js        # 반응 시간 → 자동 난이도 · 재출제 간격 (JS 전용)
│   │   │   ├── mask.js        # 구절 찾기에서 일부 단어 가리기 (JS 전용)
│   │   │   ├── count.js       # 한 번에 학습할 구절 수 (JS 전용)
│   │   │   ├── reference.js   # 장절 입력 채점 · 힌트 (JS 전용)
│   │   │   ├── quiz.js        # ← banki/quiz.py 포팅
│   │   │   ├── bible-data.js  # ← banki/bible_data.py 에서 생성
│   │   │   ├── storage.js     # localStorage 영속화 (SQLite 대체)
│   │   │   ├── decks.js       # decks.json 덱 목록 · 카드 유형 · 학습 모드
│   │   │   ├── datasets.js    # 덱의 CSV 로딩
│   │   │   ├── audio.js       # TTS · 효과음
│   │   │   └── certificate.js # 수료증 + PNG 저장
│   │   ├── views/             # home · study(모든 덱의 학습 화면) · stats
│   │   └── study/             # 학습 화면의 부품
│   │       ├── shell.js       #   모든 카드 유형이 같이 쓰는 것: 덱 · 이름 · 모드 · 검색
│   │       ├── modes.js       #   학습 모드의 이름표 (모드 목록 자체는 decks.json)
│   │       └── verse.js · sequence.js · qa.js   # 카드 유형별 어댑터
│   └── tests/
│       ├── logic.test.mjs     # 포팅이 파이썬과 일치하는지
│       ├── decks.test.mjs     # 덱 목록 · 옛 진도 옮기기
│       ├── study.test.mjs     # 통합 학습 화면 (브라우저 없이)
│       └── e2e.test.mjs       # 실제 브라우저 흐름
├── app.py, banki/             # 기존 Streamlit 앱 (아래 참고)
│   ├── decks.py               #   덱 목록과 카드 유형 표 (빌드가 decks.json으로 내보냄)
│   ├── config.py · grading.py · srs.py · quiz.py · hints.py · bible_data.py
│   │                          #   ↑ 웹앱이 포팅해 온 기준 구현
│   └── storage.py · *_mode.py · styles.py …
│                              #   ↑ Streamlit 전용 UI 계층
├── scripts/
│   ├── build_site.py          # web/ + data/ → _site/ + decks.json
│   ├── gen_fixtures.py        # 파이썬 출력 → tests/fixtures/logic.json
│   └── gen_bible_data.py      # bible_data.py → bible-data.js
├── data/                      # CSV 구절집 · 문제집
└── tests/                     # pytest + 골든 픽스처
```

### 왜 로직을 두 벌 유지하나요?

정적 호스팅에는 파이썬 런타임이 없어 채점·SRS를 브라우저에서 다시 구현해야 했습니다.
포팅이 원본과 어긋나면 점수와 복습 일정이 조용히 달라지므로,
`scripts/gen_fixtures.py`가 파이썬 출력을 고정하고
`web/tests/logic.test.mjs`가 자바스크립트 결과를 그것과 대조합니다.
CI에서 두 검사가 모두 돌아갑니다.

파이썬 `round()`는 은행가 반올림이라 `round(2.5) == 2`인 반면 `Math.round(2.5)`는 3입니다.
`web/js/lib/util.js`의 `pyRound()`가 이 차이를 맞춥니다.

## 덱 구조 (덱 · 카드 유형 · 학습 모드)

외울 거리는 모두 **덱**입니다. 덱은 카드 묶음이고, 덱마다 **카드 유형**이 하나 있습니다.
카드 유형이 그 덱의 열, 카드를 구분하는 열(카드 id), 쓸 수 있는 **학습 모드**를 정합니다.
카드 유형 표는 `banki/decks.py`의 `CARD_TYPES` 한 곳에만 있고, 빌드가 덱 목록과 함께
`data/decks.json`으로 내보내 브라우저가 읽습니다.

| 카드 유형 | 어댑터 | 꼭 있어야 하는 열 | 카드 id | 학습 모드 |
|---|---|---|---|---|
| `verse` | `study/verse.js` | `location` + `verse_`로 시작하는 열 하나 이상 | `location` | 학습 · 암송 · 받아쓰기 · 구절찾기 |
| `sequence` | `study/sequence.js` | `order`, `name_ko` | `name_ko` | 클릭 배열 · 받아쓰기 |
| `qa` | `study/qa.js` | `id`, `category`, `question`, `answer` | `id` | 플래시카드 · 객관식 · 주관식 |

### 학습 화면 하나

모든 덱은 같은 학습 화면(`web/js/views/study.js`, 주소 `#/study/<덱 id>`)에서 열립니다.
어느 덱이 열려 있는지, 누가 공부하는지, 어떤 모드를 골랐는지와 그것을 고르는 컨트롤(덱 고르기 ·
이름 · 모드 · 읽기 목록 검색)은 화면이 한 번만 가지고 있고(`study/shell.js`), 카드를 실제로
보여 주고 채점하는 부분만 카드 유형별 **어댑터**가 맡습니다. 덱의 카드 유형이 어댑터를 고르고,
덱의 `modes`가 모드 고르기를 채웁니다.

- 이미 있는 카드 유형의 덱을 더하는 데는 코드가 필요 없습니다(아래 [덱 추가하기](#덱-추가하기)).
- 새 카드 유형은 `CARD_TYPES`에 한 줄, `study/modes.js`에 모드 이름표, 어댑터 파일 하나를 더하고
  `views/study.js`의 `ADAPTERS`에 등록하면 됩니다. 어댑터는 `enter(deck)` · `onDeck(deck)` ·
  `render()` · `onAction()`만 있으면 됩니다.
- 화면이 셋이던 때의 주소(`#/verse` · `#/ordering` · `#/quiz`)는 그 카드 유형의 기본 덱으로 열립니다.

### 덱 추가하기

1. `data/`에 CSV를 넣습니다. 열 이름을 보고 카드 유형을 알아서 정하므로 이것만으로도 덱이 됩니다
   (덱 id는 파일 이름에서 만들어집니다: `My Words.csv` → `my-words`).
2. 이름과 id를 고정하려면 옆에 `<같은 이름>.deck.json`을 둡니다. **id를 고정해 두면 CSV 이름을
   바꿔도 진도가 그대로 남습니다.**

```json
{
  "id": "kpccw-2026-verses",
  "title": "kpccw 2026 성경암송",
  "description": "2026년 KPCCW 성경암송 구절",
  "default": true,
  "order": 1,
  "modes": ["학습", "암송"],
  "files": ["kpccw 2026 성경암송.csv"],
  "aliases": ["옛 파일 이름.csv"]
}
```

| 필드 | 설명 |
|---|---|
| `id` | 진도가 저장되는 키. 공백 없이, `.csv`로 끝나지 않게. 한 번 정하면 바꾸지 마세요 |
| `title` · `description` · `icon` | 화면에 보이는 이름과 설명 |
| `type` | `verse` · `sequence` · `qa`. 비우면 열 이름으로 정합니다 |
| `modes` | 이 덱에서 쓸 학습 모드(카드 유형의 모드 중 일부). 비우면 전부 |
| `files` | 덱을 이루는 CSV. 비우면 `<같은 이름>.csv`. 여러 개면 순서대로 이어 붙입니다 (`bible_books_66.deck.json`) |
| `default` · `order` | 같은 카드 유형 안에서 먼저 보일 덱과 순서 |
| `aliases` | 예전에 진도가 저장되던 이름. 파일 하나짜리 덱은 그 파일 이름이 자동으로 들어갑니다 |

설명 파일이 잘못되면(없는 파일, 공백 있는 id, 없는 모드, 겹치는 id) 빌드가 멈춰서
덱이 조용히 사라지는 일이 없습니다.

### 진도 옮기기

덱 이전에는 진도가 `"<CSV 파일 이름> <카드 id>"`로 저장됐습니다. 앱이 열릴 때
`decks.json`의 `aliases`를 보고 이 브라우저의 진도(카드 상태 · 복습 기록 · 세션)를
`"<덱 id> <카드 id>"`로 옮깁니다. 몇 번을 돌려도 결과가 같고, 어느 덱에도 속하지 않는
옛 기록은 건드리지 않습니다. 덱 이전에 받아 둔 백업 파일(version 1)도 불러올 때 같은
방식으로 옮겨집니다. 새 백업은 version 2입니다.

## Adding Verse Sets

`data/` 폴더에 CSV를 넣으면 빌드 시 `decks.json`에 덱으로 자동 등록됩니다.

| Column | Required | Description |
|---|---|---|
| `location` | ✅ | Book, chapter, and verse (e.g. `Romans 8:28`) — also the card id progress is saved under |
| `verse_krv` | ✅ | Verse text in Korean (개역한글 1961 — 저작권이 있는 개역개정과 섞이지 않게 주의) |
| `verse_niv` | ✅ | Verse text in English (World English Bible — 열 이름은 예전 진도·CSV와 맞추려고 그대로 둡니다) |
| `topic` | | 교재 진도 등 구절의 주제 — 있으면 장절 위에 함께 표시됩니다 |

```csv
location,verse_krv,verse_niv
빌립보서 4:13,내게 능력 주시는 자 안에서 내가 모든 것을 할 수 있느니라,"I can do all things through Christ, who strengthens me."
```

`data/제자양육 성경암송.csv`가 `topic` 열을 쓰는 예입니다.

> **본문 표기**: `verse_krv`는 대한성서공회 **개역한글**(1961)을, `verse_niv`는 **World English Bible**(WEB)을
> 따릅니다. 구두점은 넣지 않는 것이 이 저장소의 관례이고(채점도 구두점을 무시합니다), 띄어쓰기는
> 틀려도 받아쓰기 점수에 영향이 없습니다. 개역개정과 어휘가 다른 구절이 많으니(예: 로마서 12:1
> 개역한글 `산 제사` · 개역개정 `산 제물`) 다른 자료에서 옮길 때 판본을 꼭 확인하세요.
> 개역개정·NIV처럼 저작권이 있는 번역은 이 공개 저장소에 넣지 마세요(아래 [성경 본문 출처와 저작권](#성경-본문-출처와-저작권)).

A sample file with 10 verses is included at `data/sample_verses.csv`.

## 성경 본문 출처와 저작권

이 저장소와 배포된 사이트는 누구나 볼 수 있으므로, 성경 본문은 저작권 보호기간이 끝났거나
저작권이 없는 번역만 씁니다.

| 열 | 번역 | 상태 | 근거 |
|---|---|---|---|
| `verse_krv` | 개역한글 (1961) | 저작재산권 보호기간 만료 | 대한성서공회 저작권 안내: 성경전서 개역한글판 "2011년 12월 31일 저작재산권 보호기간 소멸" (https://www.bskorea.or.kr/bbs/content.php?co_id=subpage2_3_4_1) |
| `verse_niv` | World English Bible | 퍼블릭 도메인 | eBible.org: 본문에 저작권 없음. 본문을 고치면 "World English Bible"이라는 이름은 쓸 수 없음 (https://ebible.org/engwebp/copyright.htm) |

- 개역한글 본문은 [seven1m/open-bibles](https://github.com/seven1m/open-bibles)의 `kor-korean.osis.xml`에서
  가져왔고, 공개된 개역한글 데이터 두 벌과 대조했습니다. 히브리서 4:12의 `죄우에`는 원본 오타라 `좌우에`로
  바로잡았고, 이 저장소 관례대로 쉼표·마침표를 뺐습니다.
- WEB 본문은 같은 저장소의 `eng-web.usfx.xml`에서 각주와 교차 참조만 빼고 그대로 가져왔습니다. 구약에서는
  `the LORD` 대신 `Yahweh`라고 씁니다.
- 개역개정(대한성서공회)과 NIV(Biblica)는 저작권이 있어 웹·앱에 실으려면 허가가 필요하므로 넣지 않습니다.
  예전 커밋에는 두 번역 본문이 남아 있습니다.

## Adding Question Banks (테마 3)

Question banks are CSV files in `data/` with the columns below (the `qa` card type —
recognized by its header, so the `quiz_` file-name prefix is now just a convention). Columns:

| Column | Required | Description |
|---|---|---|
| `id` | ✅ | Unique question id — also the SRS card key, so keep it stable |
| `category` | ✅ | Grouping label used by the 분야 filter (e.g. `당회와 공동의회`) |
| `question` | ✅ | The prompt shown to the learner |
| `answer` | ✅ | The canonical answer |
| `accept` | | `\|`-separated alternate answers also graded correct |
| `distractors` | | `\|`-separated wrong options for 객관식 mode |
| `explanation` | | Background shown after answering |

`distractors` may be left empty — 객관식 mode then borrows other questions' answers
(closest in length first) as options. Categories appear in the order they first
occur in the file.

```csv
id,category,question,answer,accept,distractors,explanation
Q001,공의회,교역장로(목사)의 안수는 어느 공의회가 주관하는가?,노회,,당회|대회|총회,교역장로 안수는 노회 주관이다.
```

The bundled bank `data/quiz_pcusa_constitution.csv` holds the 34 학습문제 printed on
pages 5–7 of the 신임 제직 세미나 제2강 "PCUSA 직제사역의 이해" handout.

## 기존 Streamlit 앱

`app.py`의 Streamlit 버전은 그대로 동작합니다. 웹앱이 포팅해 온 채점·SRS·힌트·문제
로직(`banki/grading.py`, `srs.py`, `hints.py`, `quiz.py`, `bible_data.py`)이 기준
구현이자 파이썬 테스트의 대상이라 함께 유지됩니다.

```bash
pip install -r requirements.txt
streamlit run app.py     # http://localhost:8501
```

Streamlit 버전은 진도를 서버의 `data/banki.db`에 저장하므로 웹앱의 브라우저 기록과
공유되지 않습니다.

## 배포

**최초 1회 설정이 필요합니다**: 저장소 **Settings → Pages → Source**를
**GitHub Actions**로 바꿔 주세요. 이건 저장소 소유자만 할 수 있습니다 — 워크플로
토큰(`GITHUB_TOKEN`)에는 Pages 사이트를 만들 권한이 없어서
`configure-pages`의 `enablement: true`로도 대신할 수 없습니다.

그 뒤로는 `main`에 푸시할 때마다 `.github/workflows/pages.yml`이 `_site/`를 만들어
자동 배포합니다. 설정 전에는 빌드까지는 성공하고 `configure-pages` 단계에서
`Get Pages site failed … Please verify that the repository has Pages enabled`
로 멈춥니다.

## Tech Stack
- **Vanilla JS (ES modules)** — 빌드 도구·프레임워크 없음
- **localStorage** — 진도 영속화
- **Service Worker · Web App Manifest** — 홈 화면 설치, 오프라인
- **Web Speech API** — TTS (브라우저 내장, API 키 불필요)
- **html2canvas** — 인증서 PNG 저장 (CDN, 필요할 때만 로드)
- **Pretendard** — 한글 웹폰트 (CDN, 실패 시 시스템 폰트로 대체)
- **Python** — 기준 구현과 빌드 스크립트
