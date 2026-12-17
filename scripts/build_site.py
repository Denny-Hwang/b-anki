"""Assemble the static site served by GitHub Pages.

Copies web/ and the CSVs in data/ into _site/ and writes data/decks.json — the
deck registry from banki/decks.py. A static host has no directory listing, so
which decks exist, their card types and study modes are baked in at build time.

    python3 scripts/build_site.py && python3 -m http.server -d _site 8000
"""
import argparse
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from banki import decks  # noqa: E402

WEB_DIR = os.path.join(ROOT, "web")
DATA_DIR = os.path.join(ROOT, "data")

#: Development-only files that must not reach the published site.
EXCLUDE = {"package.json", "tests", "node_modules"}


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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=os.path.join(ROOT, "_site"))
    args = parser.parse_args()
    out_dir = os.path.abspath(args.out)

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

    print(f"built {out_dir}")
    for card_type in registry["card_types"]:
        ids = [d["id"] for d in registry["decks"] if d["type"] == card_type]
        print(f"  {card_type}: {len(ids)} decks · {', '.join(ids)}")


if __name__ == "__main__":
    main()
