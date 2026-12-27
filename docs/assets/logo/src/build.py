"""Builds the SVG files of the logo.

usage: build.py JOST.ttf OUTDIR    (needs fonttools)
"""
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

import mark

NAME = "gander"
SLOGAN = "Take a proper gander."
GRAY = "#73757C"
GRAY_ON_DARK = "#A9A79F"
PAPER = "#F6F0DE"


def text(font_path, weight, words, size, tracking):
    """The path of the words with their baseline at y=0, and where its ink starts and ends."""
    font = instantiateVariableFont(TTFont(font_path), {"wght": weight})
    glyphs, names, scale = font.getGlyphSet(), font.getBestCmap(), size / font["head"].unitsPerEm
    pen, x = SVGPathPen(glyphs, lambda n: f"{n:.1f}"), 0.0
    for i, letter in enumerate(words):
        name = names[ord(letter)]
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x, 0)))
        bearing = font["hmtx"][name][1] * scale
        if i == 0:
            start = bearing
        if letter != " ":
            box = font["glyf"][name]
            end = x + box.xMax * scale
        x += glyphs[name].width * scale + tracking * size
    return pen.getCommands(), start, end


def place(fill, d, x, y):
    return f'<path fill="{fill}" transform="translate({x:.1f} {y:.1f})" d="{d}"/>'


def write(file, width, height, body, background=None):
    fill = f'<rect width="{width}" height="{height}" fill="{background}"/>' if background else ""
    with open(file, "w") as out:
        out.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">{fill}{body}</svg>\n')


def scaled(body, x, y, scale):
    return f'<g transform="translate({x:.1f} {y:.1f}) scale({scale:.5f})">{body}</g>'


def main(font, folder):
    name, name_start, name_end = text(font, 700, NAME, 170, 0)
    slogan, slogan_start, slogan_end = text(font, 400, SLOGAN, 43, 0.045)
    side = mark.SIZE + 2 * mark.FRAME

    write(f"{folder}/gander-mark.svg", side, side, mark.framed())
    write(f"{folder}/gander-icon.svg", mark.HEAD_SIDE, mark.HEAD_SIDE, mark.head())

    # The mark, and the name and the slogan under it. No background.
    width, picture = 640, 560
    def logo(ink, gray):
        return (scaled(mark.framed(), (width - picture) / 2, 20, picture / side)
                + place(ink, name, (width - name_start - name_end) / 2, 740)
                + place(gray, slogan, (width - slogan_start - slogan_end) / 2, 848))
    write(f"{folder}/gander-logo.svg", width, 880, logo(mark.INK, GRAY))
    write(f"{folder}/gander-logo-dark.svg", width, 880, logo(mark.CREAM, GRAY_ON_DARK))

    # The preview of links on GitHub.
    left = 625
    write(f"{folder}/gander-social.svg", 1280, 640,
          scaled(mark.framed(), 70, 70, 500 / side)
          + scaled(place(mark.INK, name, -name_start, 0), left, 345, 1)
          + scaled(place(GRAY, slogan, -slogan_start, 0), left + 4, 445, 1.1), PAPER)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
