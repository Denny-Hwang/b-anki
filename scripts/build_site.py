"""Assemble the static site served by GitHub Pages.

Copies web/ and the CSVs in data/ into _site/ and writes data/decks.json — the
deck registry from banki/decks.py. A static host has no directory listing, so
which decks exist, their card types and study modes are baked in at build time.

The last step stamps the service worker (sw.js) with the list of the site's
files and a version hashed from their contents, so each deploy has its own
offline copy and the browser can tell a new deploy from the one it has.

    python3 scripts/build_site.py && python3 -m http.server -d _site 8000
"""
import argparse
import hashlib
import json
import os
import shutil
import sys
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from banki import decks  # noqa: E402

WEB_DIR = os.path.join(ROOT, "web")
DATA_DIR = os.path.join(ROOT, "data")

#: Development-only files that must not reach the published site.
EXCLUDE = {"package.json", "tests", "node_modules"}

SERVICE_WORKER = "sw.js"
#: The service worker keeps a placeholder between these markers; see web/sw.js.
SW_BEGIN = "/* build:begin */"
SW_END = "/* build:end */"
#: Not part of the offline copy: the worker itself, and the Jekyll switch.
NOT_PRECACHED = {SERVICE_WORKER, ".nojekyll"}


def copy_web(out_dir):
    for entry in os.listdir(WEB_DIR):
        if entry in EXCLUDE:
            continue
        source = os.path.join(WEB_DIR, entry)
        target = os.path.join(out_dir, entry)
        if os.path.isdir(source):
            shutil.copytree(source, target)
        else:
            shutil.copy2(source, target)


def site_files(out_dir):
    """Every file the offline copy holds, as sorted paths relative to out_dir."""
    found = []
    for folder, _dirs, names in os.walk(out_dir):
        for name in names:
            rel = os.path.relpath(os.path.join(folder, name), out_dir).replace(os.sep, "/")
            if rel not in NOT_PRECACHED:
                found.append(rel)
    return sorted(found)


def site_version(out_dir, files, worker_source=""):
    """A short hash of the site: any file added, removed or changed gives a new one.

    The worker's own source counts too, so a change to how it caches also
    replaces the offline copy.
    """
    digest = hashlib.sha256()
    digest.update(worker_source.encode("utf-8"))
    for rel in files:
        digest.update(b"\0" + rel.encode("utf-8") + b"\0")
        with open(os.path.join(out_dir, rel), "rb") as f:
            digest.update(f.read())
    return digest.hexdigest()[:16]


def precache_url(rel):
    """A file's address as the browser requests it.

    Escaped the way JavaScript's encodeURIComponent does (the app builds data
    addresses with it), so the worker's cache keys match those requests for
    names with spaces, Hangul or brackets.
    """
    return "/".join(quote(part, safe="!~*'()") for part in rel.split("/"))


def stamp_service_worker(out_dir):
    """Write the file list and version into the copied sw.js. Returns the stamp."""
    path = os.path.join(out_dir, SERVICE_WORKER)
    with open(path, encoding="utf-8") as f:
        source = f.read()
    if source.count(SW_BEGIN) != 1 or source.count(SW_END) != 1:
        sys.exit(f"{SERVICE_WORKER}: expected one '{SW_BEGIN} … {SW_END}' placeholder")
    head, rest = source.split(SW_BEGIN)
    _placeholder, tail = rest.split(SW_END)

    files = site_files(out_dir)
    stamp = {
        "version": site_version(out_dir, files, head + tail),
        # "./" is the page itself, as the address bar asks for it.
        "files": ["./"] + [precache_url(rel) for rel in files],
    }
    with open(path, "w", encoding="utf-8") as f:
        f.write(f"{head}{SW_BEGIN} {json.dumps(stamp, ensure_ascii=False)} {SW_END}{tail}")
    return stamp


def build(out_dir):
    """Build the site into out_dir (emptied first). Returns (registry, stamp)."""
    if os.path.exists(out_dir):
        shutil.rmtree(out_dir)
    os.makedirs(out_dir)

    copy_web(out_dir)

    data_out = os.path.join(out_dir, "data")
    os.makedirs(data_out, exist_ok=True)
    csvs = [f for f in os.listdir(DATA_DIR) if f.endswith(".csv")]
    for name in csvs:
        shutil.copy2(os.path.join(DATA_DIR, name), os.path.join(data_out, name))

    try:
        registry = decks.build_registry(DATA_DIR)
    except decks.DeckError as err:
        sys.exit(f"deck error: {err}")
    with open(os.path.join(data_out, "decks.json"), "w", encoding="utf-8") as f:
        json.dump(registry, f, ensure_ascii=False, indent=2)

    # Pages runs Jekyll by default, which would skip files starting with "_".
    open(os.path.join(out_dir, ".nojekyll"), "w").close()

    # Last, so the stamp covers everything written above.
    stamp = stamp_service_worker(out_dir)
    return registry, stamp


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=os.path.join(ROOT, "_site"))
    args = parser.parse_args()
    out_dir = os.path.abspath(args.out)

    registry, stamp = build(out_dir)

    print(f"built {out_dir}")
    for card_type in registry["card_types"]:
        ids = [d["id"] for d in registry["decks"] if d["type"] == card_type]
        print(f"  {card_type}: {len(ids)} decks · {', '.join(ids)}")
    print(f"  offline copy: version {stamp['version']} · {len(stamp['files'])} files")


if __name__ == "__main__":
    main()
