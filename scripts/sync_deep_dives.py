"""
Copy public stock artifacts from the user's local Artifacts folder into
the repo's deep-dives/ folder, naming each one to match the ticker as it
appears in data.js (e.g. SIVE.ST.md, HPS-A.TO.md, BESI.AS.md).

The artifact files use mixed naming conventions:
  SIVE.ST_SiversSemiconductors_DeepDive.md       (full ticker preserved)
  AIXADE_Aixtron_DeepDive.md                     (dot stripped)
  ALRIBPA_Riber_DeepDive.md                      (Yahoo .PA suffix concat'd)
  HPSA.TO_HammondPower_DeepDive.md               (dash stripped from HPS-A.TO)
  BESI_BESemiconductor_DeepDive.md               (.AS exchange suffix dropped)

Strategy: for each ticker in data.js, generate candidate filename prefixes
and find the first matching artifact. Falls back to alphanum-equal match
to catch HPSA.TO ↔ HPS-A.TO style mismatches.

All stock PDFs may be public (owner approval, 2026-10-13).
ALL Markdown stays private. There is no Markdown fallback.
Never copy frameworks or unrelated artifacts.

Run from the repo root:
    python scripts/sync_deep_dives.py
"""

import json
import hashlib
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
ARTIFACTS = REPO.parent / "Artifacts"
DEEP_DIVES = REPO / "deep-dives"

ALPHANUM = re.compile(r"[^A-Z0-9]")


def alphanum(s):
    return ALPHANUM.sub("", s.upper())


def candidate_prefixes(ticker):
    """Yield possible filename-prefix candidates for a given xlsx ticker."""
    seen = set()

    def add(c):
        if c and c not in seen:
            seen.add(c)
            yield c

    # 1. Exact ticker
    yield from add(ticker)
    # DapuStor's source report uses the company name as its filename.
    if ticker.upper() == "301666.SZ":
        yield from add("DAPUSTOR")
    # 2. Strip dots and dashes (HPS-A.TO -> HPSATO, AIXA.DE -> AIXADE)
    yield from add(ticker.replace(".", "").replace("-", ""))
    # 3. Just the base before first dot (BESI.AS -> BESI, EOS.AX -> EOS)
    if "." in ticker:
        yield from add(ticker.split(".", 1)[0])
    # 4. Just the base before first dash (HPS-A.TO -> HPS)
    if "-" in ticker:
        yield from add(ticker.split("-", 1)[0])
    # 5. Suffix synonyms — Yahoo and the analyst's filenames sometimes
    #    disagree on Mainland-China exchange codes. Yahoo uses .SZ and
    #    .SS (compact), but artifacts often write SZSE / SSE (full).
    #    Mirror both directions so either filename style matches.
    if "." in ticker:
        base, suffix = ticker.split(".", 1)
        suffix_synonyms = {
            "SZ": ["SZSE"],     # Shenzhen short -> full
            "SZSE": ["SZ"],     # Shenzhen full -> short
            "SS": ["SSE", "SH"],
            "SSE": ["SS", "SH"],
            "SH": ["SS", "SSE"],
            "TW": ["TWO"],
            "TWO": ["TW"],
        }
        for alt in suffix_synonyms.get(suffix.upper(), []):
            yield from add(f"{base}.{alt}")
            yield from add(f"{base}{alt}")     # dot-stripped form too
    # 6. Yahoo-concat form for xlsx tickers that drop the exchange suffix
    #    (ALRIB -> ALRIBPA on Paris Euronext, NKT -> NKTCO on Copenhagen)
    if ticker.upper() in {"ALRIB", "NKT", "XFAB"}:
        for suffix in ("PA", "CO", "AS", "OL", "AX", "KS", "L", "DE", "TO"):
            yield from add(ticker + suffix)


def load_artifacts():
    if not ARTIFACTS.exists():
        print(f"Artifacts folder not found at {ARTIFACTS}", file=sys.stderr)
        sys.exit(1)
    return {f.name: f for f in ARTIFACTS.iterdir() if f.is_file()
            and f.suffix.lower() == ".pdf"}


def load_tickers():
    raw = (REPO / "data.js").read_text(encoding="utf-8")
    m = re.match(r"^\s*window\.PORTFOLIO_DATA\s*=\s*", raw)
    if not m:
        print("data.js missing prefix", file=sys.stderr)
        sys.exit(1)
    body = raw[m.end():].rstrip()
    if body.endswith(";"):
        body = body[:-1].rstrip()
    data = json.loads(body)
    out = []
    for row in data.get("en", []):
        t = (row.get("Ticker") or "").strip()
        if not t or "PRE-IPO" in t:
            continue
        out.append(t)
    return out


def find_match(ticker, artifacts):
    """Return (path, source_filename) or (None, None).

    When several artifacts match the same ticker — a filename-prefix collision,
    e.g. 1888HK_Kingboard_... vs 1888HK_KingboardLaminates_... — prefer the
    most-recently-modified file and print a WARNING. glob() order is not stable
    across filesystems, so "first match wins" would ship a non-deterministic
    (and, in practice, often stale) deep-dive. This has bitten several times
    (the Samsung stub, then stale Kingboard/PCL analyses).
    """
    candidates = {alphanum(c) for c in candidate_prefixes(ticker)}
    matches = []
    for fname, path in artifacts.items():
        stem = path.stem
        # Global frameworks/review batches are not stock research reports.
        if re.match(r"^(FRAMEWORK|Evidence_Batch|Research_Folder|Serenity_X_Post)(?:_|$)", stem, re.I):
            continue
        # Ticker identities can precede or follow the company name, including
        # split exchange codes: Alchip_3661_TW_Deep_Dive.pdf. Never match a
        # substring inside a longer ticker or model/version suffix.
        identity = re.split(r"_(?:Deep_?Dive|Deep_Dive|Wrapper|Source_Verification|Framework)(?:_|$)", stem, flags=re.I)[0]
        parts = identity.split("_")
        tokens = {alphanum(part) for part in parts}
        tokens.update(alphanum(parts[i] + parts[i + 1]) for i in range(len(parts) - 1))
        if candidates.intersection(tokens):
            matches.append((path, fname))
    if not matches:
        return None, None
    if len(matches) > 1:
        # Newest mtime wins, deterministically; surface the losers so stale
        # duplicate sources in Artifacts/ get noticed instead of silently
        # shipping the wrong analysis.
        matches.sort(key=lambda pf: (-pf[0].stat().st_mtime, pf[1].casefold()))
        losers = ", ".join(fn for _, fn in matches[1:])
        print(f"  WARNING: {ticker}: {len(matches)} colliding artifacts - "
              f"using newest '{matches[0][1]}' (ignored: {losers})")
    return matches[0]


def select_artifact(ticker, artifacts):
    """Select a PDF for a stock in the website roster; never fall back to MD."""
    candidates = {name: path for name, path in artifacts.items() if path.suffix.lower() == ".pdf"}
    return find_match(ticker, candidates)


def prune_private_artifacts(public_tickers=()):
    """Remove generated public copies only, never source Artifacts files."""
    output_root = DEEP_DIVES.resolve()
    if output_root != (REPO / "deep-dives").resolve() or output_root == ARTIFACTS.resolve():
        raise ValueError("Unexpected deep-dives output directory")
    removed = []
    allowed_names = {ticker + ".pdf" for ticker in public_tickers}
    for path in DEEP_DIVES.iterdir():
        if path.suffix.lower() not in {".pdf", ".md"} or path.name in allowed_names:
            continue
        if path.resolve().parent != output_root or not path.is_file():
            raise ValueError(f"Unsafe generated artifact path: {path}")
        path.unlink()
        removed.append(path.name)
    return sorted(removed)


def published_index_reports(repo, master_tickers):
    """Retain verified index reports and reviewed public editions in current coverage."""
    folder = repo / "deep-dives"
    index = folder / "index.json"
    if not index.exists():
        return {}
    from report_social_previews import sp500_names
    master = set(master_tickers)
    eligible = set(sp500_names(repo)).difference(master) if (repo / "sp500-data.js").exists() else set()
    retained = {}
    for ticker, item in json.loads(index.read_text(encoding="utf-8")).items():
        reviewed = item.get("edition") == "public"
        if ticker not in eligible and not (reviewed and ticker in master):
            continue
        if item.get("format") != "pdf":
            if reviewed:
                raise ValueError(f"Invalid public edition format for {ticker}")
            continue
        if not re.fullmatch(r"[A-Z0-9]+(?:[.-][A-Z0-9]+)*", ticker):
            raise ValueError(f"Invalid public report symbol: {ticker}")
        path = folder / f"{ticker}.pdf"
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Missing public PDF for {ticker}")
        content = path.read_bytes()
        if not content.startswith(b"%PDF-") or hashlib.sha256(content).hexdigest()[:16] != item.get("version"):
            raise ValueError(f"Public PDF version mismatch for {ticker}")
        retained[ticker] = item
    return retained


def main():
    # Force UTF-8 stdout so the renamed-from arrow doesn't crash Windows consoles.
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    DEEP_DIVES.mkdir(exist_ok=True)
    artifacts = load_artifacts()
    tickers = load_tickers()
    print(f"Scanning {len(artifacts)} artifact files for {len(tickers)} tickers...\n")

    manifest = published_index_reports(REPO, tickers)
    copied, missing = [], []
    for ticker in tickers:
        # A fresh source may contain confidential material. Only the reviewed
        # edition publisher can replace these files after a successful review.
        if manifest.get(ticker, {}).get("edition") == "public":
            continue
        path, src_name = select_artifact(ticker, artifacts)
        if path is None:
            missing.append(ticker)
            continue
        if not re.fullmatch(r"[A-Za-z0-9.^=-]+", ticker):
            raise ValueError(f"Unsafe artifact ticker: {ticker!r}")
        content = path.read_bytes()
        extension = path.suffix.lower()
        if extension == ".pdf" and not content.startswith(b"%PDF-"):
            raise ValueError(f"Invalid PDF artifact: {src_name}")
        dst = DEEP_DIVES / f"{ticker}{extension}"
        shutil.copy2(path, dst)
        copied.append((ticker + extension, src_name))
        manifest[ticker] = {
            "format": extension[1:],
            "version": hashlib.sha256(content).hexdigest()[:16],
            "updated": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(),
        }

    print(f"Copied {len(copied)} deep-dives to {DEEP_DIVES.relative_to(REPO)}/:")
    for filename, src in copied:
        print(f"  {filename}   <- {src}")
    if missing:
        print(f"\nNo public artifact selected for {len(missing)} tickers:")
        for t in missing:
            print(f"  {t}")

    removed = prune_private_artifacts(manifest)
    if removed:
        print(f"\nRemoved {len(removed)} private artifact copies from public output: " + ", ".join(removed))

    # Write manifest of available deep-dives. The frontend reads this to
    # decide which ticker symbols get clickable styling and which render
    # as plain text (implicit signal that no deep-dive exists yet).
    manifest = dict(sorted(manifest.items()))
    manifest_path = DEEP_DIVES / "index.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote manifest with {len(manifest)} tickers: {manifest_path.relative_to(REPO)}")
    print(f"Public formats: {sum(v['format'] == 'pdf' for v in manifest.values())} PDFs, "
          f"{sum(v['format'] == 'md' for v in manifest.values())} Markdown files")
    if (REPO / "data.js").exists():
        from report_social_previews import generate_all
        generate_all(REPO, manifest)


if __name__ == "__main__":
    main()
