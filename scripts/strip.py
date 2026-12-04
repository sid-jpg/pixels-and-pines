"""Remove private metadata from every image in the repository, in place.

GitHub runs this on each push (see .github/workflows/publish.yml) and commits
whatever it changed. Images are recognised by their contents, so a wrong file
extension or a subfolder does not let one slip through.

Exits with status 1 if there is a file it cannot clean.
"""
import argparse
import sys
from pathlib import Path

from clean import clean

ROOT = Path(__file__).resolve().parent.parent
SKIP_FOLDERS = {".git", "dist", "__pycache__"}
# may carry location, but this script cannot clean them
UNCLEANABLE = {".heic", ".heif", ".avif", ".tif", ".tiff", ".dng", ".raw", ".gif", ".bmp",
               ".mp4", ".mov", ".3gp", ".zip"}


def looks_cleanable(path):
    with path.open("rb") as file:
        head = file.read(12)
    return (head[:2] == b"\xff\xd8" or head[:8] == b"\x89PNG\r\n\x1a\n"
            or (head[:4] == b"RIFF" and head[8:12] == b"WEBP"))


def strip_tree(root):
    """Clean every image below root. Returns (cleaned paths, [(path, reason)])."""
    changed, problems = [], []
    for path in sorted(root.rglob("*")):
        relative = path.relative_to(root)
        if not path.is_file() or path.is_symlink() or SKIP_FOLDERS & set(relative.parts):
            continue
        name = relative.as_posix()
        try:
            if looks_cleanable(path):
                original = path.read_bytes()
                cleaned = clean(original)
                if cleaned != original:
                    path.write_bytes(cleaned)
                    changed.append(name)
            elif path.suffix.lower() in UNCLEANABLE:
                problems.append((name, "this format cannot be cleaned; use JPG, PNG or WebP"))
            elif relative.parts[0] == "photos" and path.suffix.lower() != ".md" and not path.name.startswith("."):
                problems.append((name, "not a readable JPG, PNG or WebP image"))
        except Exception as error:
            problems.append((name, str(error)))
    return changed, problems


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=ROOT)
    changed, problems = strip_tree(parser.parse_args().root)
    for name in changed:
        print(f"cleaned {name}")
    print(f"{len(changed)} file(s) cleaned, {len(problems)} could not be cleaned")
    for name, reason in problems:
        # "::warning::" shows up highlighted on the GitHub Actions page
        print(f"::warning::{name} still has its metadata ({reason}). Delete or replace it.")
    sys.exit(1 if problems else 0)
