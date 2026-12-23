"""Render site icons and the social card from the self-contained header SVGs.

Run python scripts/gen_brand_assets.py with requirements-local.txt installed.
All lettering is outlined in the source artwork, so no system fonts are needed.
"""

from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image
from resvg_py import svg_to_bytes

ASSETS = Path(__file__).resolve().parents[1] / "assets"
SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)


def render(name, theme, symbol, size, width, background=None):
    """Place a symbol from one of the two wordmarks on a centered canvas."""
    svg = ET.parse(ASSETS / f"wordmark-{theme}.svg").getroot()
    art = svg.find(f".//{{{SVG}}}symbol[@id='{symbol}']")
    if art is None:
        raise ValueError(f"Missing {symbol} in the {theme} wordmark")
    _, _, w, h = map(float, art.attrib["viewBox"].split())
    height = width * h / w
    x, y = size
    svg.attrib.update(viewBox=f"0 0 {x} {y}", width=str(x), height=str(y))
    use = svg.find(f"{{{SVG}}}use")
    use.attrib.update(href=f"#{symbol}", width=str(width), height=str(height),
                      x=str((x - width) / 2), y=str((y - height) / 2))
    png = svg_to_bytes(svg_string=ET.tostring(svg, encoding="unicode"),
                       background=background, zoom=4, skip_system_fonts=True)
    with Image.open(BytesIO(png)) as image:
        image = image.resize(size, Image.Resampling.LANCZOS)
        if background:
            image = image.convert("RGB")
        image.save(ASSETS / name, optimize=True)
    print(f"Wrote {name} ({x}x{y})")


if __name__ == "__main__":
    render("favicon.png", "light", "dial", (64, 64), 64)
    render("favicon-dark.png", "dark", "night-clock", (64, 64), 64)
    render("apple-touch-icon.png", "light", "dial", (180, 180), 150, "#ffffff")
    render("og-card.png", "dark", "type-a", (1200, 630), 930, "#101522")
