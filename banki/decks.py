"""Deck registry: what can be studied, built from the files in data/.

A **deck** is one set of cards the learner studies (a verse list, a question
bank, a list to put in order). Every deck has a **card type**, which says what
columns its rows carry, which column identifies a card, and which **study
modes** can drill it. The web app reads the registry that build_site.py writes
to data/decks.json, so adding content means adding a data file — no screen code.

A deck is either

* a bare CSV in data/ whose card type is inferred from its header, or
* a ``<name>.deck.json`` descriptor next to it that names the deck and pins its
  id. Descriptors can also join several CSVs into one deck.

Progress is stored under the deck **id**, not the file name, so a descriptor
with a fixed ``id`` keeps a learner's progress when the CSV is renamed. Files
a deck used to be stored under (old file names) are listed as ``aliases`` and
the browser moves saved progress from them on load.
"""
import csv
import json
import os
import re

DESCRIPTOR_SUFFIX = ".deck.json"

#: Card types, in the order the home screen shows them.
#:
#: ``required`` columns identify the type when a CSV is inferred; ``id_column``
#: is the per-card key progress is saved under; ``modes`` are the study modes
#: the type's cards can be drilled in; ``view`` is the web route that studies the
#: type — every type shares the one study screen, which picks its card type
#: adapter by the type's name. The ``home`` block is the card the home screen
#: shows for the type.
CARD_TYPES = {
    "verse": {
        "label": "구절",
        "view": "study",
        "required": ["location"],
        "required_prefix": "verse_",
        "id_column": "location",
        "modes": ["학습", "암송", "받아쓰기", "구절찾기"],
        "srs": True,
        "home": {
            "icon": "📜",
            "eyebrow": "테마 1",
            "title": "성경구절 암기",
            "desc": "구절을 읽어보고, 보고 가리고 다시 떠올리는 플래시카드",
            "tags": "전체 읽기 · 간격 반복 · 받아쓰기 채점",
        },
    },
    "sequence": {
        "label": "순서",
        "view": "study",
        "required": ["order", "name_ko"],
        "required_prefix": None,
        "id_column": "name_ko",
        "modes": ["클릭 배열", "받아쓰기"],
        "srs": False,
        "home": {
            "icon": "🔢",
            "eyebrow": "테마 2",
            "title": "단어순서 외우기",
            "desc": "성경 66권의 순서를 맞추는 게임",
            "tags": "전체 읽기 · 구약 39권 · 신약 27권",
        },
    },
    "qa": {
        "label": "문답",
        "view": "study",
        "required": ["id", "category", "question", "answer"],
        "required_prefix": None,
        "id_column": "id",
        "modes": ["플래시카드", "객관식", "주관식"],
        "srs": True,
        "home": {
            "icon": "⚖️",
            "eyebrow": "테마 3",
            "title": "PCUSA 헌법·규례",
            "desc": "미국장로교 헌법·규례서 학습문제",
            "tags": "전체 읽기 · 플래시카드 · 객관식 · 주관식",
        },
    },
}

#: Deck ids are progress keys joined to card ids with a space, so they must not
#: contain whitespace. They also must not end in ".csv", which is how the old
#: file-name keys are told apart from deck ids.
_ID_OK = re.compile(r"^[^\s]+$")


class DeckError(ValueError):
    """A descriptor or CSV that cannot become a deck."""


def slugify(stem):
    """File stem → deck id: lower case, runs of space/underscore → '-'."""
    slug = re.sub(r"[\s_]+", "-", stem.strip().lower())
    slug = re.sub(r"-+", "-", slug).strip("-")
    return slug or "deck"


def valid_id(deck_id):
    return bool(deck_id) and bool(_ID_OK.match(deck_id)) and not deck_id.lower().endswith(".csv")


def read_header(path):
    """Column names of a CSV, BOM stripped. Empty list for an empty file."""
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [c.strip() for c in next(csv.reader(f), [])]


def infer_type(columns):
    """The card type a header belongs to, or None when it fits none."""
    cols = set(columns)
    for name, spec in CARD_TYPES.items():
        if not all(c in cols for c in spec["required"]):
            continue
        prefix = spec["required_prefix"]
        if prefix and not any(c.startswith(prefix) for c in cols):
            continue
        return name
    return None


def _title_from(file_name):
    return re.sub(r"\.csv$", "", file_name, flags=re.IGNORECASE)


def _check_modes(deck_id, card_type, modes):
    allowed = CARD_TYPES[card_type]["modes"]
    unknown = [m for m in modes if m not in allowed]
    if unknown:
        raise DeckError(f"{deck_id}: unknown modes {unknown} for type {card_type} (allowed {allowed})")
    if not modes:
        raise DeckError(f"{deck_id}: modes must list at least one mode")


def load_descriptor(data_dir, name):
    """Read one ``*.deck.json``. Paths in ``files`` are relative to data_dir."""
    path = os.path.join(data_dir, name)
    with open(path, encoding="utf-8") as f:
        try:
            raw = json.load(f)
        except json.JSONDecodeError as err:
            raise DeckError(f"{name}: not valid JSON ({err})") from err
    if not isinstance(raw, dict):
        raise DeckError(f"{name}: expected a JSON object")
    stem = name[: -len(DESCRIPTOR_SUFFIX)]
    files = raw.get("files") or [f"{stem}.csv"]
    if isinstance(files, str):
        files = [files]
    return raw, files


def build_registry(data_dir):
    """Every deck in data_dir, plus the card type table, as written to decks.json.

    Raises DeckError for a descriptor that is wrong, so a broken deck fails the
    build instead of silently vanishing from the site.
    """
    names = sorted(os.listdir(data_dir))
    csvs = [n for n in names if n.lower().endswith(".csv")]
    descriptors = [n for n in names if n.endswith(DESCRIPTOR_SUFFIX)]

    decks = []
    claimed = set()

    for name in descriptors:
        raw, files = load_descriptor(data_dir, name)
        missing = [f for f in files if f not in csvs]
        if missing:
            raise DeckError(f"{name}: files not found in data/: {missing}")
        headers = [read_header(os.path.join(data_dir, f)) for f in files]
        inferred = {infer_type(h) for h in headers}
        card_type = raw.get("type") or (inferred.pop() if len(inferred) == 1 else None)
        if card_type not in CARD_TYPES:
            raise DeckError(f"{name}: cannot tell the card type; set \"type\" to one of {list(CARD_TYPES)}")
        stem = name[: -len(DESCRIPTOR_SUFFIX)]
        deck_id = raw.get("id") or slugify(stem)
        if not valid_id(deck_id):
            raise DeckError(f"{name}: id {deck_id!r} must have no spaces and not end in .csv")
        modes = raw.get("modes") or list(CARD_TYPES[card_type]["modes"])
        _check_modes(deck_id, card_type, modes)
        decks.append(_deck(deck_id, card_type, files, raw, modes))
        claimed.update(files)

    for name in csvs:
        if name in claimed:
            continue
        card_type = infer_type(read_header(os.path.join(data_dir, name)))
        if card_type is None:
            print(f"  skip {name}: header fits no card type")
            continue
        deck_id = slugify(_title_from(name))
        decks.append(_deck(deck_id, card_type, [name], {}, list(CARD_TYPES[card_type]["modes"])))

    ids = [d["id"] for d in decks]
    dupes = sorted({i for i in ids if ids.count(i) > 1})
    if dupes:
        raise DeckError(f"duplicate deck ids: {dupes}")

    # Before decks, progress was saved under the CSV's file name. A one-file
    # deck therefore owns whatever was saved under that name — unless another
    # one-file deck reads the same CSV, when neither can claim it safely.
    single = [d["files"][0] for d in decks if len(d["files"]) == 1]
    for d in decks:
        if len(d["files"]) == 1 and single.count(d["files"][0]) == 1:
            if d["files"][0] not in d["aliases"]:
                d["aliases"].append(d["files"][0])
    owners = {}
    for d in decks:
        for alias in d["aliases"]:
            if alias in ids:
                raise DeckError(f"{d['id']}: alias {alias!r} is another deck's id")
            if alias in owners:
                raise DeckError(f"alias {alias!r} claimed by both {owners[alias]} and {d['id']}")
            owners[alias] = d["id"]

    order = list(CARD_TYPES)
    decks.sort(key=lambda d: (order.index(d["type"]), not d["default"], d["order"], d["files"][0]))
    for d in decks:
        del d["order"]

    return {"version": 1, "card_types": CARD_TYPES, "decks": decks}


def _deck(deck_id, card_type, files, raw, modes):
    aliases = list(raw.get("aliases") or [])
    return {
        "id": deck_id,
        "type": card_type,
        "title": raw.get("title") or _title_from(files[0]),
        "description": raw.get("description", ""),
        "icon": raw.get("icon") or CARD_TYPES[card_type]["home"]["icon"],
        "files": files,
        "modes": modes,
        "aliases": [a for a in aliases if a != deck_id],
        "default": bool(raw.get("default", False)),
        "order": raw.get("order", 1000),
    }
