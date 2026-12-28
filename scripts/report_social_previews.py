"""Generate crawler-readable share pages for the public PDF reports."""
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

MARKER = "<!-- Generated report share page. -->"
SAFE_TICKER = re.compile(r"[A-Za-z0-9.^=-]+\Z")


def _name(row, ticker):
    name = str(row.get("Name") or ticker).strip()
    return re.sub(r"\s*\(Equity MC, USD B\)\s*$", "", name)


def _render_cover(pdf, output, company, ticker):
    """Use the public report cover; a labeled card keeps missing Poppler non-blocking."""
    renderer = shutil.which("pdftoppm")
    if renderer:
        with tempfile.TemporaryDirectory() as temp:
            prefix = str(Path(temp) / "cover")
            result = subprocess.run(
                [renderer, "-f", "1", "-l", "1", "-singlefile",
                 "-scale-to-x", "600", "-scale-to-y", "-1", "-png",
                 str(pdf), prefix],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=45,
            )
            if result.returncode == 0 and Path(prefix + ".png").exists():
                with Image.open(prefix + ".png") as source:
                    source = source.convert("RGB")
                    canvas = Image.new("RGB", (600, 600), "white")
                    canvas.paste(source.crop((0, 0, min(600, source.width),
                                              min(600, source.height))), (0, 0))
                    canvas.save(output, format="PNG", optimize=True)
                    return
    # A company-specific card also works when Poppler is unavailable.
    canvas = Image.new("RGB", (600, 600), "#0e1725")
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("arial.ttf", 44)
        small = ImageFont.truetype("arial.ttf", 26)
    except OSError:
        font = small = ImageFont.load_default()
    draw.text((38, 54), "1amInvesting  /  RESEARCH", fill="#9db3cc", font=small)
    # Wrap on words to avoid clipping long company names.
    lines, line = [], ""
    for word in company.split():
        candidate = (line + " " + word).strip()
        if line and draw.textlength(candidate, font=font) > 520:
            lines.append(line)
            line = word
        else:
            line = candidate
    lines.append(line)
    draw.multiline_text((38, 210), "\n".join(lines[:5]), fill="white",
                        font=font, spacing=12)
    draw.text((38, 490), ticker, fill="#59c7a8", font=small)
    canvas.save(output, format="PNG", optimize=True)


def sp500_names(repo):
    """Resolve names from the public index roster without importing research files."""
    path = Path(repo) / "sp500-data.js"
    if not path.exists():
        return {}
    raw = path.read_text(encoding="utf-8").strip()
    prefix, sep, payload = raw.partition("=")
    if not sep or prefix.strip() != "window.SP500_DATA":
        raise ValueError("Unexpected S&P roster format")
    companies = json.loads(payload.strip().removesuffix(";"))["companies"]
    names = {symbols[0]: name for symbols, name, *_ in companies}
    ndx = Path(repo) / "nasdaq100-data.js"
    if ndx.exists():
        from research_pages import js
        roster = js(Path(repo), "nasdaq100-data")
        for ticker, details in roster["extra"].items():
            if ticker in roster["caps"]:
                names.setdefault(ticker, details[0])
    from research_pages import js
    for ticker, result in js(Path(repo), "global-data").get("results", {}).items():
        names.setdefault(ticker, result["name"])
    return names


def generate_all(repo, manifest):
    repo = Path(repo)
    raw = (repo / "data.js").read_text(encoding="utf-8")
    data = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
    rows = {row["Ticker"]: row for row in data["en"] if row.get("Ticker")}
    chinese_rows = {row["Ticker"]: row for row in data.get("zh-CN", []) if row.get("Ticker")}
    for ticker, name in sp500_names(repo).items():
        rows.setdefault(ticker, {"Name": name, "Ticker": ticker})
    alias_file = repo / "company-names-zh.js"
    aliases = {}
    if alias_file.exists():
        definitions = alias_file.read_text(encoding="utf-8")
        aliases = json.loads(definitions[definitions.index("{"):definitions.rindex("}") + 1])
    from research_pages import Library
    library = Library(repo, manifest, rows)
    root = repo / "r"
    root.mkdir(exist_ok=True)
    rendered = 0
    for ticker, entry in sorted(manifest.items()):
        if not SAFE_TICKER.fullmatch(ticker) or ticker in {".", ".."}:
            raise ValueError(f"Unsafe report ticker: {ticker!r}")
        if entry.get("format") != "pdf" or ticker not in rows:
            raise ValueError(f"Invalid public report: {ticker}")
        version = str(entry["version"])
        if not re.fullmatch(r"[0-9a-f]{16}", version):
            raise ValueError(f"Invalid report version: {ticker}")
        company = _name(rows[ticker], ticker)
        folder = root / ticker
        folder.mkdir(exist_ok=True)
        page, cover = folder / "index.html", folder / "cover.png"
        old = page.read_text(encoding="utf-8") if page.exists() else ""
        if MARKER not in old and old:
            raise ValueError(f"Refusing to replace an unmanaged page: {page}")
        if not cover.exists() or f'content="{version}"' not in old:
            _render_cover(repo / "deep-dives" / f"{ticker}.pdf", cover, company, ticker)
            rendered += 1
        content = library.profile(ticker, company, entry, False)
        if content != old:
            page.write_text(content, encoding="utf-8", newline="\n")
        zh = folder / "zh" / "index.html"
        previous = zh.read_text(encoding="utf-8") if zh.exists() else ""
        if previous and MARKER not in previous:
            raise ValueError(f"Refusing to replace an unmanaged page: {zh}")
        translated_name = aliases.get(ticker) or _name(chinese_rows.get(ticker, rows[ticker]), ticker)
        translated = library.profile(ticker, translated_name, entry, True)
        if previous != translated:
            zh.parent.mkdir(exist_ok=True)
            zh.write_text(translated, encoding="utf-8", newline="\n")
    library.finish()
    # Remove only share pages previously generated by this script.
    for folder in root.iterdir():
        if not folder.is_dir() or folder.name in manifest:
            continue
        page = folder / "index.html"
        if not page.exists() or MARKER not in page.read_text(encoding="utf-8"):
            continue
        localized = folder / "zh" / "index.html"
        if localized.exists() and MARKER in localized.read_text(encoding="utf-8"):
            localized.unlink()
            (localized.parent / "graphic.png").unlink(missing_ok=True)
            if not any(localized.parent.iterdir()):
                localized.parent.rmdir()
        page.unlink()
        (folder / "graphic.png").unlink(missing_ok=True)
        cover = folder / "cover.png"
        if cover.is_file():
            cover.unlink()
        if not any(folder.iterdir()):
            folder.rmdir()
    print(f"Share pages: {len(manifest)}, covers refreshed: {rendered}")


if __name__ == "__main__":
    repo = Path(__file__).resolve().parent.parent
    manifest = json.loads((repo / "deep-dives" / "index.json").read_text(encoding="utf-8"))
    generate_all(repo, manifest)
