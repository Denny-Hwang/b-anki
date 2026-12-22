"""The site build: what ships, and the stamp the service worker is given.

The stamp is what keeps a deploy from being stuck behind an old offline copy:
its version must change whenever the site does, and its file list must be the
whole site, addressed the way the browser asks for it.
"""
import json
import os
import re
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import build_site  # noqa: E402


def read_stamp(out_dir):
    with open(os.path.join(out_dir, "sw.js"), encoding="utf-8") as f:
        source = f.read()
    match = re.search(r"/\* build:begin \*/(.*?)/\* build:end \*/", source, re.S)
    assert match, "sw.js lost its build markers"
    return json.loads(match.group(1))


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    out_dir = str(tmp_path_factory.mktemp("site"))
    _registry, stamp = build_site.build(out_dir)
    return out_dir, stamp


def test_the_shipped_worker_is_stamped(site):
    out_dir, stamp = site
    assert read_stamp(out_dir) == stamp
    assert re.fullmatch(r"[0-9a-f]{16}", stamp["version"])
    assert stamp["version"] != "dev"


def test_the_source_worker_keeps_its_placeholder():
    with open(os.path.join(ROOT, "web", "sw.js"), encoding="utf-8") as f:
        source = f.read()
    assert source.count(build_site.SW_BEGIN) == 1
    assert source.count(build_site.SW_END) == 1
    assert "version: 'dev'" in source


def test_every_site_file_is_in_the_offline_copy(site):
    out_dir, stamp = site
    shipped = set()
    for folder, _dirs, names in os.walk(out_dir):
        for name in names:
            shipped.add(os.path.relpath(os.path.join(folder, name), out_dir).replace(os.sep, "/"))
    expected = shipped - {"sw.js", ".nojekyll"}
    listed = stamp["files"]
    assert listed[0] == "./"
    assert len(listed) == len(set(listed))
    assert {build_site.precache_url(rel) for rel in expected} == set(listed[1:])
    # the pieces a learner needs offline
    for needed in ("index.html", "manifest.webmanifest", "js/app.js", "js/pwa.js",
                   "styles/app.css", "data/decks.json", "icons/icon-192.png"):
        assert needed in listed, needed


def test_every_deck_file_can_be_studied_offline(site):
    out_dir, stamp = site
    with open(os.path.join(out_dir, "data", "decks.json"), encoding="utf-8") as f:
        registry = json.load(f)
    for deck in registry["decks"]:
        for name in deck["files"]:
            assert build_site.precache_url(f"data/{name}") in stamp["files"], name


def test_development_files_do_not_ship(site):
    out_dir, stamp = site
    assert not os.path.exists(os.path.join(out_dir, "tests"))
    assert not os.path.exists(os.path.join(out_dir, "package.json"))
    assert not any(entry.startswith("tests/") for entry in stamp["files"])


def test_addresses_are_escaped_like_encodeURIComponent():
    assert build_site.precache_url("data/kpccw 2026 성경암송.csv") == (
        "data/kpccw%202026%20%EC%84%B1%EA%B2%BD%EC%95%94%EC%86%A1.csv")
    # encodeURIComponent leaves these alone, so the cache key must too
    assert build_site.precache_url("data/a(1)!~*'.csv") == "data/a(1)!~*'.csv"
    assert build_site.precache_url("data/a&b#c?.csv") == "data/a%26b%23c%3F.csv"


def test_the_same_site_always_gets_the_same_version(site, tmp_path):
    _out_dir, stamp = site
    _registry, again = build_site.build(str(tmp_path / "again"))
    assert again == stamp


def test_any_change_to_the_site_changes_the_version(site, tmp_path):
    out_dir, _stamp = site
    files = build_site.site_files(out_dir)
    base = build_site.site_version(out_dir, files)

    # a file's contents
    copy = str(tmp_path / "copy")
    import shutil
    shutil.copytree(out_dir, copy)
    with open(os.path.join(copy, "styles", "app.css"), "a", encoding="utf-8") as f:
        f.write("\n/* a deploy */\n")
    assert build_site.site_version(copy, files) != base

    # a file added
    with open(os.path.join(out_dir, "data", "decks.json"), "rb") as f:
        decks_json = f.read()
    extra = str(tmp_path / "extra")
    shutil.copytree(out_dir, extra)
    with open(os.path.join(extra, "data", "new deck.csv"), "wb") as f:
        f.write(decks_json)
    assert build_site.site_version(extra, build_site.site_files(extra)) != base

    # the worker's own code
    assert build_site.site_version(out_dir, files, "changed worker") != base


def test_a_worker_without_its_placeholder_fails_the_build(tmp_path):
    out_dir = tmp_path / "broken"
    out_dir.mkdir()
    (out_dir / "sw.js").write_text("const BUILD = { version: 'dev', files: [] };", encoding="utf-8")
    with pytest.raises(SystemExit):
        build_site.stamp_service_worker(str(out_dir))
