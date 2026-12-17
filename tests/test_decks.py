"""The deck registry that scripts/build_site.py writes to data/decks.json."""
import csv
import json
import os

import pytest

from banki import config, decks

DATA_DIR = config.DATA_DIR


def write_csv(path, header, rows=()):
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        writer.writerows(rows)


def write_json(path, payload):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)


# ---------- card type inference ----------

@pytest.mark.parametrize("header, expected", [
    (["location", "verse_krv", "verse_niv"], "verse"),
    (["location", "topic", "verse_krv"], "verse"),
    (["order", "name_ko", "name_en"], "sequence"),
    (["id", "category", "question", "answer", "accept"], "qa"),
    (["location"], None),  # a verse deck needs at least one verse_ column
    (["front", "back"], None),
])
def test_infer_type(header, expected):
    assert decks.infer_type(header) == expected


@pytest.mark.parametrize("stem, expected", [
    ("sample_verses", "sample-verses"),
    ("kpccw 2026 성경암송", "kpccw-2026-성경암송"),
    ("  A__B  ", "a-b"),
])
def test_slugify(stem, expected):
    assert decks.slugify(stem) == expected


@pytest.mark.parametrize("deck_id, ok", [
    ("sample-verses", True),
    ("has space", False),
    ("old.csv", False),
    ("", False),
])
def test_valid_id(deck_id, ok):
    assert decks.valid_id(deck_id) is ok


# ---------- the bundled data ----------

@pytest.fixture(scope="module")
def bundled():
    return decks.build_registry(DATA_DIR)


def by_id(registry):
    return {d["id"]: d for d in registry["decks"]}


def test_bundled_decks_keep_the_three_themes(bundled):
    types = {d["type"] for d in bundled["decks"]}
    assert types == {"verse", "sequence", "qa"}
    assert set(bundled["card_types"]) == {"verse", "sequence", "qa"}


def test_bundled_deck_ids_are_fixed_by_descriptors(bundled):
    ids = by_id(bundled)
    assert ids["kpccw-2026-verses"]["files"] == ["kpccw 2026 성경암송.csv"]
    assert ids["sample-verses"]["files"] == ["sample_verses.csv"]
    assert ids["discipleship-verses"]["files"] == ["제자양육 성경암송.csv"]
    assert ids["pcusa-constitution-quiz"]["files"] == ["quiz_pcusa_constitution.csv"]
    assert ids["bible-books-66"]["files"] == ["bible_books_ot.csv", "bible_books_nt.csv"]


def test_default_deck_comes_first_in_each_type(bundled):
    first = {}
    for deck in bundled["decks"]:
        first.setdefault(deck["type"], deck["id"])
    assert first == {
        "verse": "kpccw-2026-verses",
        "sequence": "bible-books-ot",
        "qa": "pcusa-constitution-quiz",
    }
    assert by_id(bundled)[first["verse"]]["files"][0] == config.DEFAULT_FILE


def test_one_file_decks_own_their_old_file_name(bundled):
    ids = by_id(bundled)
    assert ids["kpccw-2026-verses"]["aliases"] == ["kpccw 2026 성경암송.csv"]
    assert ids["pcusa-constitution-quiz"]["aliases"] == ["quiz_pcusa_constitution.csv"]
    # a deck built from two files never had progress under either name
    assert ids["bible-books-66"]["aliases"] == []


def test_every_bundled_card_id_is_present_and_unique(bundled):
    for deck in bundled["decks"]:
        id_column = bundled["card_types"][deck["type"]]["id_column"]
        seen = []
        for name in deck["files"]:
            with open(os.path.join(DATA_DIR, name), encoding="utf-8-sig", newline="") as f:
                seen += [row[id_column].strip() for row in csv.DictReader(f)]
        assert all(seen), f"{deck['id']}: empty {id_column}"
        assert len(seen) == len(set(seen)), f"{deck['id']}: duplicate {id_column}"


def test_deck_modes_come_from_the_card_type(bundled):
    for deck in bundled["decks"]:
        allowed = bundled["card_types"][deck["type"]]["modes"]
        assert deck["modes"] and set(deck["modes"]) <= set(allowed)


def test_registry_is_json_serializable(bundled):
    assert json.loads(json.dumps(bundled, ensure_ascii=False)) == bundled


# ---------- a data directory built for the test ----------

def test_bare_csv_becomes_a_deck_by_its_header(tmp_path):
    write_csv(tmp_path / "English Words.csv", ["id", "category", "question", "answer"],
              [["w1", "기초", "apple", "사과"]])
    write_csv(tmp_path / "notes.csv", ["front", "back"], [["a", "b"]])
    registry = decks.build_registry(str(tmp_path))
    assert [d["id"] for d in registry["decks"]] == ["english-words"]
    deck = registry["decks"][0]
    assert deck["type"] == "qa"
    assert deck["title"] == "English Words"
    assert deck["aliases"] == ["English Words.csv"]
    assert deck["modes"] == decks.CARD_TYPES["qa"]["modes"]


def test_descriptor_sets_title_modes_and_aliases(tmp_path):
    write_csv(tmp_path / "v2.csv", ["location", "verse_krv"], [["요 3:16", "..."]])
    write_json(tmp_path / "v2.deck.json", {
        "id": "john", "title": "요한복음", "modes": ["학습", "암송"],
        "aliases": ["v1.csv"],
    })
    deck = decks.build_registry(str(tmp_path))["decks"][0]
    assert deck["id"] == "john"
    assert deck["title"] == "요한복음"
    assert deck["modes"] == ["학습", "암송"]
    # a renamed file keeps the progress saved under its old and new names
    assert deck["aliases"] == ["v1.csv", "v2.csv"]


@pytest.mark.parametrize("descriptor, message", [
    ({"id": "has space"}, "no spaces"),
    ({"id": "x.csv"}, "not end in .csv"),
    ({"modes": ["노래"]}, "unknown modes"),
    ({"modes": []}, None),  # empty → the card type's modes
    ({"files": ["missing.csv"]}, "not found"),
    ({"type": "bogus"}, "card type"),
])
def test_bad_descriptors_fail_the_build(tmp_path, descriptor, message):
    write_csv(tmp_path / "a.csv", ["location", "verse_krv"], [["요 1:1", "..."]])
    write_json(tmp_path / "a.deck.json", descriptor)
    if message is None:
        assert decks.build_registry(str(tmp_path))["decks"][0]["modes"]
        return
    with pytest.raises(decks.DeckError, match=message):
        decks.build_registry(str(tmp_path))


def test_duplicate_ids_fail_the_build(tmp_path):
    write_csv(tmp_path / "a.csv", ["location", "verse_krv"], [["요 1:1", "..."]])
    write_csv(tmp_path / "b.csv", ["location", "verse_krv"], [["요 1:2", "..."]])
    write_json(tmp_path / "b.deck.json", {"id": "a"})
    with pytest.raises(decks.DeckError, match="duplicate deck ids"):
        decks.build_registry(str(tmp_path))


def test_shared_file_is_nobodys_alias(tmp_path):
    write_csv(tmp_path / "a.csv", ["location", "verse_krv"], [["요 1:1", "..."]])
    write_json(tmp_path / "a.deck.json", {"id": "a-all"})
    write_json(tmp_path / "a-quick.deck.json", {"id": "a-quick", "files": ["a.csv"], "modes": ["암송"]})
    registry = decks.build_registry(str(tmp_path))
    assert all(d["aliases"] == [] for d in registry["decks"])


def test_alias_claimed_twice_fails_the_build(tmp_path):
    write_csv(tmp_path / "a.csv", ["location", "verse_krv"], [["요 1:1", "..."]])
    write_csv(tmp_path / "b.csv", ["location", "verse_krv"], [["요 1:2", "..."]])
    write_json(tmp_path / "b.deck.json", {"id": "bee", "aliases": ["a.csv"]})
    with pytest.raises(decks.DeckError, match="claimed by both"):
        decks.build_registry(str(tmp_path))
