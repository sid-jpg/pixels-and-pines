"""Make small previews and assemble the website into dist/.

The photos folder is not modified (scripts/strip.py does that), but every file
is still cleaned on its way into dist/, so nothing private can be published.

With --originals, full-size photos are linked from that address instead of being
copied, which keeps the published site small. This only happens for files that
are already clean; any other file is published as a cleaned copy.
"""
import argparse
import io
import json
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

from PIL import Image, ImageOps

from clean import EXIF_IFD, clean

ROOT = Path(__file__).resolve().parent.parent
SUPPORTED = {".jpg", ".jpeg", ".png", ".webp"}
CAMERA_NAME = re.compile(r"^(img|dsc|dscn|dscf|pxl|mvimg|photo|screenshot|whatsapp|signal|snapchat)?[\W_]*\d", re.I)


def caption_for(path, captions):
    if path.name in captions:
        return captions[path.name]
    if CAMERA_NAME.match(path.stem):  # IMG_2041 and friends are not captions
        return ""
    words = re.sub(r"[-_]+", " ", path.stem).strip()
    return words[:1].upper() + words[1:]


def date_from_name(stem):
    """Fallback for sorting: names such as IMG_20240114_123605 carry the date."""
    match = re.search(r"(20\d{6})_(\d{6})", stem)
    try:
        return datetime.strptime("".join(match.groups()), "%Y%m%d%H%M%S").isoformat() if match else ""
    except ValueError:
        return ""


def number(value):
    try:
        result = float(value)
        return result if result > 0 else None
    except (TypeError, ValueError, ZeroDivisionError):
        return None


def camera_details(image):
    exif = image.getexif()
    sub = exif.get_ifd(EXIF_IFD)
    make = str(exif.get(0x010F, "")).strip("\x00 ")
    model = str(exif.get(0x0110, "")).strip("\x00 ")
    if make and not model.lower().startswith(make.split()[0].lower()):
        model = f"{make} {model}".strip()
    if model == model.lower():  # some phones write "motorola edge ..."
        model = model.title()

    details = {}
    if model:
        details["Camera"] = model
    try:
        taken = datetime.strptime(str(sub.get(0x9003, "")).strip("\x00 "), "%Y:%m:%d %H:%M:%S")
        details["Taken"] = f"{taken.day} {taken:%B %Y, %H:%M}"
    except ValueError:
        taken = None
    if focal := number(sub.get(0x920A)):
        details["Focal length"] = f"{focal:.3g} mm"
    if aperture := number(sub.get(0x829D)):
        details["Aperture"] = f"f/{aperture:.3g}"
    if shutter := number(sub.get(0x829A)):
        details["Shutter speed"] = f"1/{round(1 / shutter)} s" if shutter < 1 else f"{shutter:.3g} s"
    iso = sub.get(0x8827)
    if isinstance(iso, tuple):
        iso = iso[0] if iso else None
    if iso:
        details["ISO"] = str(iso)
    return details, taken


def preview(image, longest, target):
    copy = image.copy()
    copy.thumbnail((longest, longest), Image.LANCZOS)
    copy.save(target, "WEBP", quality=82, method=4, icc_profile=image.info.get("icc_profile"))
    return copy.width


def process(path, out, originals=None):
    original = path.read_bytes()
    cleaned = clean(original)
    with Image.open(io.BytesIO(cleaned)) as opened:
        details, taken = camera_details(opened)
        image = ImageOps.exif_transpose(opened)
        profile = opened.info.get("icc_profile")
        if image.mode == "CMYK":
            image, profile = image.convert("RGB"), None
        elif image.mode not in ("RGB", "RGBA"):
            image = image.convert("RGBA" if "transparency" in image.info or "A" in image.mode else "RGB")
        image.info["icc_profile"] = profile

    width, height = image.size
    details["Dimensions"] = f"{width} × {height} px"
    details["Resolution"] = f"{width * height / 1_000_000:.1f} MP"
    details["File size"] = f"{len(cleaned) / 1_048_576:.1f} MB"

    if originals and cleaned == original:  # never link to a file that still has something to remove
        src = f"{originals}/{quote(path.name)}"
    else:
        (out / "photos" / path.name).write_bytes(cleaned)
        src = f"photos/{quote(path.name)}"
    sizes = []
    for longest in (800, 1600):
        name = f"{path.name}-{longest}.webp"
        sizes.append((f"previews/{quote(name)}", preview(image, longest, out / "previews" / name)))

    return {
        "name": path.name,
        "src": src,
        "small": sizes[0][0],
        "large": sizes[1][0],
        "srcset": ", ".join(f"{url} {w}w" for url, w in sizes),
        "width": width,
        "height": height,
        "details": details,
        "phone": details.get("Camera", ""),
        "sort": taken.isoformat() if taken else date_from_name(path.stem),
    }


def build(photos, out, captions_file, originals=None):
    originals = originals.rstrip("/") if originals else None
    captions = json.loads(captions_file.read_text(encoding="utf-8-sig")) if captions_file.exists() else {}
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "site", out)
    (out / "photos").mkdir()
    (out / "previews").mkdir()

    gallery, portrait, skipped = [], None, []
    for path in sorted(p for p in photos.iterdir() if p.is_file()):
        if path.name.startswith(".") or path.suffix.lower() == ".md":
            continue
        if path.suffix.lower() not in SUPPORTED:
            skipped.append((path.name, "use JPG, PNG or WebP"))
            continue
        try:
            entry = process(path, out, originals)
        except Exception as error:  # never publish a file that could not be cleaned
            skipped.append((path.name, str(error)))
            continue
        if path.stem.lower() == "portrait":  # shown in About, not in the gallery
            portrait = entry
        else:
            entry["caption"] = caption_for(path, captions)
            gallery.append(entry)

    gallery.sort(key=lambda e: e["sort"], reverse=True)  # newest first
    data = {"portrait": portrait, "photos": gallery}
    (out / "photos.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

    print(f"{len(gallery)} photo(s) in the gallery")
    if originals:
        print(f"{len(list((out / 'photos').iterdir()))} full-size file(s) copied into the site, the rest are linked")
    for name, reason in skipped:
        # "::warning::" shows up highlighted on the GitHub Actions page
        print(f"::warning::{name} was not published ({reason}).")
    return data, skipped


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, default=ROOT / "photos")
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    parser.add_argument("--captions", type=Path, default=ROOT / "captions.json")
    parser.add_argument("--originals", metavar="URL", help="where the photos folder can be downloaded from")
    args = parser.parse_args()
    build(args.photos, args.out, args.captions, args.originals)
