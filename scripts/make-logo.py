"""
Builds the Collections Desk logo files. Run: python3 scripts/make-logo.py
The mark: a sorted list of three lines on a navy tile, with a green tick for "dealt with".
The wordmark is set in Schibsted Grotesk (the app's typeface) and converted to outlines, so the
SVG needs no font to render.
"""
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import pathlib, subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
INK, GREEN, WHITE = "#1b2231", "#35c98a", "#ffffff"

def mark(x=0, y=0, size=64):
    k = size / 64
    r = lambda v: round(v * k, 2)
    return (
        f'<g transform="translate({x} {y})">'
        f'<rect width="{r(64)}" height="{r(64)}" rx="{r(14)}" fill="{INK}"/>'
        f'<rect x="{r(14)}" y="{r(17)}" width="{r(36)}" height="{r(6.5)}" rx="{r(3.25)}" fill="{WHITE}"/>'
        f'<rect x="{r(14)}" y="{r(28.75)}" width="{r(24)}" height="{r(6.5)}" rx="{r(3.25)}" fill="{WHITE}" opacity="0.82"/>'
        f'<rect x="{r(14)}" y="{r(40.5)}" width="{r(13)}" height="{r(6.5)}" rx="{r(3.25)}" fill="{WHITE}" opacity="0.6"/>'
        f'<circle cx="{r(43.5)}" cy="{r(42.5)}" r="{r(9.5)}" fill="{GREEN}"/>'
        f'<path d="M{r(39.2)} {r(42.7)} l{r(3.1)} {r(3.1)} l{r(5.4)} {r(-6.1)}" fill="none" stroke="{INK}" stroke-width="{r(2.6)}" stroke-linecap="round" stroke-linejoin="round"/>'
        "</g>"
    )

def outlined(text, font, px, x0, baseline, tracking=-0.012):
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    upm = font["head"].unitsPerEm
    scale = px / upm
    x = x0
    paths = []
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
        d = pen.getCommands()
        if d:
            paths.append(d)
        x += glyphs[name].width * scale + tracking * px
    return " ".join(paths), x

src = ROOT / "node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2"
font = instantiateVariableFont(TTFont(src), {"wght": 650})

# Mark only.
mark_svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Collections Desk">{mark()}</svg>\n'
(ROOT / "public/logo-mark.svg").write_text(mark_svg)
(ROOT / "app/icon.svg").write_text(mark_svg)

# Lockup: mark + wordmark.
def lockup(fill):
    d, end = outlined("Collections Desk", font, 34, 80, 44)
    w = round(end + 2)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} 64" width="{w}" height="64" role="img" aria-label="Collections Desk">{mark()}<path d="{d}" fill="{fill}"/></svg>\n', w

svg, w = lockup(INK)
(ROOT / "public/logo.svg").write_text(svg)
for name, width in [("logo.png", 1200), ("logo-mark.png", 512)]:
    srcsvg = "logo.svg" if name == "logo.png" else "logo-mark.svg"
    subprocess.run(["rsvg-convert", "-w", str(width), str(ROOT / "public" / srcsvg), "-o", str(ROOT / "public" / name)], check=True)
print("lockup width", w)
