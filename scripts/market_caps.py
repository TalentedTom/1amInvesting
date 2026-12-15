"""Estimate company equity value in USD at each listing's own share price.

TradingView quotes remain in native units. Explicit USD FX pairs, listing-
equivalent shares and prices travel together in a bounded, optional snapshot.
"""
import argparse
import concurrent.futures
import datetime as dt
import json
import math
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENDPOINT = "https://scanner.tradingview.com/global/"
EXCHANGES = {"KS": "KRX", "KQ": "KOSDAQ", "TW": "TWSE", "TWO": "TPEX",
             "HK": "HKEX", "SH": "SSE", "SS": "SSE", "SSE": "SSE", "SZ": "SZSE", "SZSE": "SZSE",
             "T": "TSE", "ST": "OMXSTO", "L": "LSE", "PA": "EURONEXT", "AS": "EURONEXT",
             "DE": "XETR", "SW": "SIX", "TO": "TSX", "V": "TSXV", "AX": "ASX", "VI": "VIE", "MI": "MIL", "KL": "MYX"}
ALIASES = {"XFAB": "EURONEXT:XFAB", "ALRIB": "EURONEXT:ALRIB", "ABBN": "SIX:ABBN",
           "HUBN": "SIX:HUBN", "STLTECH": "NSE:STLTECH", "SKHY": "NASDAQ:SKHY"}


COLUMNS = ["description", "currency", "close", "total_shares_outstanding",
           "total_shares_outstanding_calculated", "type"]
FX_CURRENCIES = "AUD CAD CHF CNY DKK EUR GBP HKD INR JPY KRW MYR NOK SEK SGD TWD".split()
# Ordinary shares represented by ONE receipt. The logo directory can identify
# the home exchange, so the US trading symbol above takes precedence.
RECEIPTS = {"NASDAQ:SKHY": ("KRX:000660", 1, 10),
            "NYSE:TSM": ("TWSE:2330", 5, 1), "NYSE:BABA": ("HKEX:9988", 8, 1)}
# Distinct share classes are additive. Depositary receipts never are.
SHARE_GROUPS = [
    ("SSE:603986", "HKEX:3986"), ("SSE:603083", "HKEX:6166"),
    ("SSE:601869", "HKEX:6869"), ("SSE:688008", "HKEX:6809"),
    ("SZSE:000725", "SZSE:200725"), ("KRX:005930", "KRX:005935"),
    ("KRX:009150", "KRX:009155"),
]
CLASSES = {symbol: group for group in SHARE_GROUPS for symbol in group}


def positive(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def post(route, body, timeout=4):
    request = urllib.request.Request(ENDPOINT + route, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.load(response)


def listing_candidates(row, identities):
    ticker = str(row.get("Ticker") or "").strip()
    if row.get("_synthetic"):
        return []  # ETFs have assets under management, not company market caps.
    known = ALIASES.get(ticker) or identities.get(ticker, {}).get("symbol")
    if known:
        return [known]
    if "." in ticker:
        base, suffix = ticker.rsplit(".", 1)
        exchange = EXCHANGES.get(suffix)
        return [exchange + ":" + (base.lstrip("0") if suffix == "HK" else base)] if exchange else []
    return [exchange + ":" + ticker for exchange in ("NASDAQ", "NYSE", "AMEX", "OTC")]


def identity_matches(row, item, identities):
    ticker = row["Ticker"]
    pinned = ALIASES.get(ticker) or identities.get(ticker, {}).get("symbol")
    if pinned:
        return item["s"] == pinned
    # Unmapped/new companies must have both an exact ticker and matching name.
    words = lambda s: set(re.findall(r"[a-z0-9]{3,}", str(s).lower())) - {"inc", "corp", "ltd", "limited", "company", "corporation", "holdings", "group"}
    return bool(words(row.get("Name", "")) & words(item["d"][0]))


def listing_shares(symbol, quotes):
    description, _, _, shares, calculated, kind = quotes[symbol]
    if symbol in RECEIPTS:
        home, numerator, denominator = RECEIPTS[symbol]
        ordinary = quotes[home][3] if home in quotes else None
        if kind != "dr" or not positive(ordinary):
            return None, "receipt"
        equivalent = ordinary * denominator / numerator
        # An independent receipt-unit count catches a changed ratio or a bad mapping.
        if positive(shares) and not math.isclose(equivalent, shares, rel_tol=.01):
            return None, "receipt"
        return equivalent, "receipt"
    if symbol in CLASSES:
        group = CLASSES[symbol]
        counts = [quotes[s][3] for s in group if s in quotes and quotes[s][5] == "stock"]
        if len(counts) == len(group) and all(map(positive, counts)):
            return round(sum(counts)), "combined_classes"
        return None, "combined_classes"
    # A single traded class may exclude unlisted or restricted shares. Use
    # TradingView's company-equivalent estimate for these issuers.
    # POET's listing field still reflects the pre-issuance count.
    if re.search(r"\bClass [A-Z]\b", description or "", re.I) or symbol in {
            "NASDAQ:SPCX", "NASDAQ:VICR", "NASDAQ:EXPE", "NASDAQ:POET"}:
        return calculated, "estimated_all_classes"
    # TradingView reports DR counts in receipt equivalents, already adjusted.
    return shares, "receipt" if kind == "dr" else "outstanding"


def units_per_usd(currency, quotes):
    if currency == "USD":
        return 1
    fx_currency = "GBP" if currency == "GBX" else currency
    rate = quotes.get("FX_IDC:USD" + fx_currency)
    if rate and rate[1] == fx_currency and rate[5] == "forex" and positive(rate[2]):
        return rate[2] * (100 if currency == "GBX" else 1)
    return None


def build_snapshot(rows, identities, scan, *, retrieved_at):
    quotes = {item["s"]: item["d"] for item in scan.get("data", [])
              if len(item.get("d", [])) == len(COLUMNS)}
    tickers = {}
    for row in rows:
        ticker = str(row.get("Ticker") or "").strip()
        if not ticker:
            continue
        symbol = next((s for s in listing_candidates(row, identities)
                       if s in quotes and quotes[s][5] in ("stock", "dr")
                       and identity_matches(row, {"s": s, "d": quotes[s]}, identities)), None)
        if not symbol:
            reason = "ETF: company market cap not applicable" if row.get("_synthetic") else "Listing unavailable"
            tickers[ticker] = {"market_cap_usd": None, "reason": reason}
            continue
        description, currency, price = quotes[symbol][:3]
        entry = {"market_cap_usd": None, "source_symbol": symbol, "company": description}
        tickers[ticker] = entry
        if not isinstance(currency, str) or not re.fullmatch(r"[A-Z]{3}", currency):
            entry["reason"] = "Listing currency unavailable"
            continue
        entry["listing_currency"] = currency
        shares, basis = listing_shares(symbol, quotes)
        rate = units_per_usd(currency, quotes)
        if not all(map(positive, (price, shares, rate))) or not positive(price * shares / rate):
            entry["reason"] = "Price, equivalent shares or USD exchange rate unavailable"
            continue
        entry.update(listing_price=price, equivalent_shares=shares, share_basis=basis,
                     units_per_usd=rate, market_cap_listing_units=price * shares,
                     market_cap_usd=price * shares / rate)
    available = sum(positive(item.get("market_cap_usd")) for item in tickers.values())
    return {"schema_version": 2, "currency": "USD", "source": "TradingView", "retrieved_at": retrieved_at,
            "conversion": "Listing price x company shares in listing units / local units per USD (FX_IDC). GBX in pence.",
            "time_basis": "Snapshot retrieval time. Listing quotes and FX can reflect different market hours and delays.",
            "available_count": available, "unavailable_count": len(tickers) - available, "tickers": tickers}


def load_identities():
    path = ROOT / "company-logos.js"
    if not path.exists():
        return {}
    text = path.read_text(encoding="utf-8")
    return json.loads(text[text.index("{"):text.rindex("}") + 1])


def fetch_market_caps(rows, *, timeout=4, deadline=6):
    identities = load_identities()
    symbols = {symbol for row in rows for symbol in listing_candidates(row, identities)}
    for symbol in list(symbols):
        if symbol in RECEIPTS:
            symbols.add(RECEIPTS[symbol][0])
        symbols.update(CLASSES.get(symbol, ()))
    # Request the exchange rates alongside native prices. This avoids inferring
    # FX from two separately timed company caps or converting a USD cap twice.
    symbols.update("FX_IDC:USD" + code for code in FX_CURRENCIES)
    body = {"symbols": {"tickers": sorted(symbols)}, "columns": COLUMNS,
            "price_conversion": {"to_symbol": True}}
    executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)
    future = executor.submit(post, "scan", body, timeout)
    try:
        scan = future.result(timeout=deadline)
    finally:
        future.cancel()
        executor.shutdown(wait=False, cancel_futures=True)
    timestamp = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    snapshot = build_snapshot(rows, identities, scan, retrieved_at=timestamp)
    stock_count = sum(not row.get("_synthetic") for row in rows if row.get("Ticker"))
    if stock_count and snapshot["available_count"] / stock_count < .75:
        raise ValueError("Market-cap coverage below 75%; keep the previous snapshot")
    return snapshot


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--output", default=str(ROOT / "market-caps.json"))
    args = parser.parse_args()
    raw = (ROOT / "data.js").read_text(encoding="utf-8")
    rows = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])["en"]
    snapshot = fetch_market_caps(rows)
    Path(args.output).write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Implied USD market caps: {snapshot['available_count']} available, {snapshot['unavailable_count']} unavailable; {snapshot['retrieved_at']}")


if __name__ == "__main__":
    main()
