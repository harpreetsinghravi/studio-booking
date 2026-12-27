"""Cuts the Material Symbols variable font down to the named icons. Run by generate.mjs (`npm run icons`).

Usage: subset.py <source.woff2> <target.woff2> <icon name>...

Kept: the FILL and opsz axes (filled icons; the browser picks the optical size from the font size, as before).
Fixed: wght 400 and GRAD 0, the only values the app renders.
"""

import sys
from io import BytesIO

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont


def subtables(lookup):
    for table in lookup.SubTable:
        yield getattr(table, "ExtSubTable", table)


def ligatures(font):
    """Every ligature of the font: tuple of component glyphs -> icon glyph."""
    found = {}
    for lookup in font["GSUB"].table.LookupList.Lookup:
        for table in subtables(lookup):
            for first, entries in getattr(table, "ligatures", {}).items():
                for entry in entries:
                    found[(first, *entry.Component)] = entry.LigGlyph
    return found


def single_substitutions(font):
    """Every one-for-one swap: with FILL at 1 the font replaces an icon by its filled drawing."""
    found = {}
    for lookup in font["GSUB"].table.LookupList.Lookup:
        for table in subtables(lookup):
            found.update(getattr(table, "mapping", {}))
    return found


def main(source, target, names):
    font = TTFont(source, recalcTimestamp=False)
    instantiateVariableFont(font, {"wght": 400, "GRAD": 0}, inplace=True)
    # Written and read back: the subsetter expects the tables as they come from a file.
    buffer = BytesIO()
    font.flavor = None
    font.save(buffer)
    buffer.seek(0)
    font = TTFont(buffer, recalcTimestamp=False)
    cmap = font.getBestCmap()
    by_components = ligatures(font)
    swaps = single_substitutions(font)

    glyphs = {".notdef"}
    unknown = []
    for name in names:
        letters = tuple(cmap.get(ord(c)) for c in name)
        icon = by_components.get(letters)
        if icon is None:
            unknown.append(name)
            continue
        glyphs.update(letters)
        glyphs.add(icon)
        if icon in swaps:
            glyphs.add(swaps[icon])
    if unknown:
        sys.exit(f"Not a Material Symbols icon: {', '.join(unknown)}")

    options = Options()
    options.flavor = "woff2"
    # Without this every icon that can be spelled with the kept letters would come back in.
    options.layout_closure = False
    options.layout_features = ["rlig", "rclt"]
    options.notdef_outline = True
    # Keep the copyright and licence records (Apache-2.0).
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.recalc_timestamp = False
    subsetter = Subsetter(options)
    subsetter.populate(glyphs=sorted(glyphs))
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(target)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
