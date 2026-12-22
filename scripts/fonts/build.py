#!/usr/bin/env python3
"""Instantiate, subset and verify the font catalog.

Reads a manifest produced by acquire.mjs (each instance: id, family, name,
weight, style, source path) and writes four subsetted static TTFs per family
into the catalog output directory. Exits non-zero if any verification fails.

Usage: python3 scripts/fonts/build.py <manifest.json> <out-dir>

Requires: fontTools (pip3 install fonttools).
"""

import json
import subprocess
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# Google Fonts latin subset (same range css2 serves for `/* latin */`).
LATIN_UNICODES = ",".join([
    "U+0000-00FF",
    "U+0131",
    "U+0152-0153",
    "U+02BB-02BC",
    "U+02C6",
    "U+02DA",
    "U+02DC",
    "U+0304",
    "U+0308",
    "U+0329",
    "U+2000-206F",
    "U+20AC",
    "U+2122",
    "U+2191",
    "U+2193",
    "U+2212",
    "U+2215",
    "U+FEFF",
    "U+FFFD",
])

EXPECTED = {
    "regular": (400, False),
    "bold": (700, False),
    "italic": (400, True),
    "boldItalic": (700, True),
}

FILE_NAMES = {
    "regular": "regular.ttf",
    "bold": "bold.ttf",
    "italic": "italic.ttf",
    "boldItalic": "bold-italic.ttf",
}


def is_variable(path: Path) -> bool:
    font = TTFont(path, lazy=True)
    return "fvar" in font


SUBFAMILY_NAMES = {
    "regular": "Regular",
    "bold": "Bold",
    "italic": "Italic",
    "boldItalic": "Bold Italic",
}


def normalize_names(font: TTFont, family: str, instance_name: str) -> None:
    """Force one canonical family name across every face of a family.

    Google-fonts instances sometimes embed the weight in nameID 1 (e.g.
    "Source Sans 3 ExtraLight" instead of "Source Sans 3"). The page groups
    faces by family name, so all four faces must share the same family or
    `font-family: "Source Sans 3"` will match nothing.
    """
    subfamily = SUBFAMILY_NAMES[instance_name]
    subfamily_nospace = subfamily.replace(" ", "")
    names = {
        1: family,
        2: subfamily,
        3: f"{family}-{subfamily_nospace}",
        4: f"{family} {subfamily}",
        6: f"{family.replace(' ', '')}-{subfamily_nospace}",
        16: family,
        17: subfamily,
    }
    name = font["name"]
    for record in name.names:
        if record.nameID not in names:
            continue
        value = names[record.nameID]
        record.string = value.encode("utf-16-be") if record.isUnicode() else value.encode("ascii", "replace")


def instantiate(src: Path, weight: int, dest: Path) -> None:
    font = TTFont(str(src))
    instantiateVariableFont(font, {"wght": weight}, inplace=True)
    font.save(str(dest))


def subset(src: Path, dest: Path) -> None:
    proc = subprocess.run(
        [
            "pyftsubset",
            str(src),
            f"--unicodes={LATIN_UNICODES}",
            "--layout-features=*",
            f"--output-file={dest}",
        ],
        check=False,
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"pyftsubset failed ({proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}"
        )


def verify(path: Path, family: str, weight: int, italic: bool) -> None:
    font = TTFont(str(path), lazy=True)
    name = font["name"]
    name_id_1 = name.getDebugName(1)
    if name_id_1 != family:
        raise AssertionError(f"{path.name}: family name {name_id_1!r} != {family!r}")
    us_weight = font["OS/2"].usWeightClass
    if us_weight != weight:
        raise AssertionError(f"{path.name}: usWeightClass {us_weight} != {weight}")
    fs_selection = font["OS/2"].fsSelection
    is_italic = bool(fs_selection & 0x01)
    if is_italic != italic:
        raise AssertionError(f"{path.name}: italic flag {is_italic} != {italic}")
    glyphs = len(font.getGlyphOrder())
    if glyphs < 200:
        raise AssertionError(f"{path.name}: only {glyphs} glyphs after subset")
    if path.stat().st_size < 5_000:
        raise AssertionError(f"{path.name}: suspiciously small ({path.stat().st_size} bytes)")
    font.close()


def main() -> None:
    manifest_path, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    manifest = json.loads(manifest_path.read_text())

    failures = []
    for family in manifest["fonts"]:
        out = out_dir / family["id"]
        out.mkdir(parents=True, exist_ok=True)
        for instance in family["instances"]:
            name, weight, italic = instance["name"], instance["weight"], instance["style"] == "italic"
            src = Path(instance["source"])
            dest = out / FILE_NAMES[name]
            try:
                staged = None
                if is_variable(src):
                    staged = out / f".stage-{name}.ttf"
                    instantiate(src, weight, staged)
                    inst = staged
                else:
                    inst = src
                normalize_font = TTFont(str(inst))
                normalize_names(normalize_font, family["family"], name)
                staged_named = out / f".stage-{name}.ttf"
                normalize_font.save(str(staged_named))
                if staged is None:
                    staged = staged_named
                subset(staged, dest)
                staged.unlink()
                verify(dest, family["family"], weight, italic)
            except Exception as exc:  # noqa: BLE001 - report every failure
                failures.append(f"{family['family']} {name}: {exc}")
                continue
            print(f"  ok {family['family']} {name}")

    if failures:
        print("\nFAILURES:")
        for f in failures:
            print(f"  - {f}")
        sys.exit(1)
    print(f"\nall {sum(len(f['instances']) for f in manifest['fonts'])} faces verified")


if __name__ == "__main__":
    main()