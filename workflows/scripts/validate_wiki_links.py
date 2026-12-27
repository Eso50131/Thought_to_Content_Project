"""Compare generated wikilinks with verified readable paths, without opening a Vault."""
from pathlib import Path
import argparse
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("markdown", type=Path)
parser.add_argument("--paths", type=Path, required=True, help="Verified readable note paths, one per line")
args = parser.parse_args()


def normalize(path):
    return path.strip().replace("\\", "/").removesuffix(".md")


paths = {normalize(p) for p in args.paths.read_text("utf-8-sig").splitlines() if p.strip()}
links = [normalize(re.split(r"\\?\||#", raw, maxsplit=1)[0])
         for raw in re.findall(r"\[\[([^\]]+)\]\]", args.markdown.read_text("utf-8-sig"))]
if not links:
    raise SystemExit("No wikilinks found.")
missing = sorted(set(links) - paths)
if missing:
    raise SystemExit(f"Unverified targets: {missing}")
print(f"PASS: {len(links)} verified wikilinks")
