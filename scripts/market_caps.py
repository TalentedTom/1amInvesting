"""Estimate company equity value in USD at each listing's own Yahoo Finance price.

The optional price publisher requests quotes, share counts and FX in bounded
batches. The browser can reprice the same share base with newer live quotes.
"""
import argparse
import concurrent.futures
import datetime as dt
import json
import math
import re
from pathlib import Path

if __package__:
    from .fetch_yahoo import BARE_TO_YAHOO, yahoo_candidates
else:
    from fetch_yahoo import BARE_TO_YAHOO, yahoo_candidates

ROOT = Path(__file__).resolve().parents[1]
ENDPOINT = "https://query1.finance.yahoo.com/v7/finance/quote"
BATCH_SIZE = 100
ALIASES = {**BARE_TO_YAHOO, "ABBN": "ABBN.SW", "HUBN": "HUBN.SW", "STLTECH": "STLTECH.NS"}
FX_CURRENCIES = "AUD CAD CHF CNY DKK EUR GBP HKD INR JPY KRW MYR NOK SEK SGD TWD".split()
# Ordinary shares represented by ONE receipt. Yahoo also returns the count
# in receipt units, which lets us check the ratio without applying it twice.
RECEIPTS = {"SKHY": ("000660.KS", 1, 10), "TSM": ("2330.TW", 5, 1), "BABA": ("9988.HK", 8, 1)}
# Distinct classes can have different implied totals on Yahoo. Sum the class
# counts once for a consistent company share base across the linked listings.
SHARE_GROUPS = [
    ("603986.SS", "3986.HK"), ("603083.SS", "6166.HK"),
    ("601869.SS", "6869.HK"), ("688008.SS", "6809.HK"),
    ("000725.SZ", "200725.SZ"), ("005930.KS", "005935.KS"),
    ("009150.KS", "009155.KS"),
]
CLASSES = {symbol: group for group in SHARE_GROUPS for symbol in group}


def positive(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def listing_candidates(ticker):
    if ticker in ALIASES:
        return [ALIASES[ticker]]
    candidates = list(yahoo_candidates(ticker))
    if ticker.endswith((".SSE", ".SH", ".SZSE")):
        return candidates[1:]  # Yahoo uses .SS for Shanghai and .SZ for Shenzhen.
    return candidates


def request_quotes(symbols, timeout):
    # Reuse the same Yahoo client/session as the price publisher.
    from yfinance.data import YfData

    client = YfData()
    quotes = {}
    for index in range(0, len(symbols), BATCH_SIZE):
        batch = symbols[index:index + BATCH_SIZE]
        params = {"symbols": ",".join(batch), "formatted": "false", "region": "US", "lang": "en-US"}
        try:
            response = client.get_raw_json(ENDPOINT, params=params, timeout=timeout)["quoteResponse"]
        except Exception as error:
            # Avoid including session-bearing query strings in public job logs.
            raise RuntimeError(f"Yahoo quote request failed ({type(error).__name__})") from None
        if response.get("error") or not response.get("result"):
            raise ValueError("Yahoo returned an empty or invalid quote batch")
        for item in response["result"]:
            if item.get("symbol") in batch and item.get("quoteType") in ("EQUITY", "CURRENCY"):
                quotes[item["symbol"]] = item
    return quotes


def company_shares(quote):
    # Yahoo's implied count includes other classes (e.g. GOOGL and DELL).
    implied = quote.get("impliedSharesOutstanding")
    return quote.get("sharesOutstanding") if implied is None else implied


def listing_shares(symbol, equities):
    shares = company_shares(equities[symbol])
    if symbol in RECEIPTS:
        home, numerator, denominator = RECEIPTS[symbol]
        ordinary = company_shares(equities.get(home, {}))
        if not positive(ordinary):
            return None, "receipt"
        equivalent = ordinary * denominator / numerator
        if shares is not None and (not positive(shares) or not math.isclose(equivalent, shares, rel_tol=.01)):
            return None, "receipt"
        return equivalent, "receipt"
    if symbol in CLASSES:
        counts = [equities.get(s, {}).get("sharesOutstanding") for s in CLASSES[symbol]]
        return (sum(counts) if all(map(positive, counts)) else None), "combined_classes"
    basis = "implied" if equities[symbol].get("impliedSharesOutstanding") is not None else "outstanding"
    return shares, basis


def units_per_usd(currency, quotes):
    if currency == "USD":
        return 1
    # Yahoo's GBP=X is pounds per dollar. A London GBp price is in pence.
    fx_currency = "GBP" if currency == "GBX" else currency
    fx = quotes.get(fx_currency + "=X", {})
    rate = fx.get("regularMarketPrice")
    scale = 100 if currency == "GBX" else 1
    if fx.get("quoteType") == "CURRENCY" and fx.get("currency") == fx_currency and positive(rate):
        return rate * scale
    # Yahoo occasionally omits a direct pair. Its inverse quotes USD per local unit.
    inverse = quotes.get(fx_currency + "USD=X", {})
    rate = inverse.get("regularMarketPrice")
    if inverse.get("quoteType") == "CURRENCY" and inverse.get("currency") == "USD" and positive(rate):
        return scale / rate
    return None


def build_snapshot(rows, quotes, *, retrieved_at):
    equities = {s: q for s, q in quotes.items() if q.get("quoteType") == "EQUITY"}
    tickers = {}
    for row in rows:
        ticker = str(row.get("Ticker") or "").strip()
        if not ticker:
            continue
        entry = tickers[ticker] = {"market_cap_usd": None}
        if row.get("_synthetic"):
            entry["reason"] = "ETF: company market cap not applicable"
            continue
        symbol = next((s for s in listing_candidates(ticker) if s in equities), None)
        if not symbol:
            entry["reason"] = "Listing unavailable"
            continue
        quote = equities[symbol]
        entry.update(source_symbol=symbol, company=quote.get("longName") or quote.get("shortName") or ticker)
        price = quote.get("regularMarketPrice")
        currency = quote.get("currency")
        if currency == "GBp":
            currency = "GBX"
        if not isinstance(currency, str) or not re.fullmatch(r"[A-Z]{3}", currency):
            entry["reason"] = "Listing currency unavailable"
            continue
        entry["listing_currency"] = currency
        shares, basis = listing_shares(symbol, equities)
        rate = units_per_usd(currency, quotes)
        if not all(map(positive, (price, shares, rate))) or not positive(price * shares / rate):
            entry["reason"] = "Price, equivalent shares or USD exchange rate unavailable"
            continue
        entry.update(listing_price=price, equivalent_shares=shares, share_basis=basis,
                     units_per_usd=rate, market_cap_listing_units=price * shares,
                     market_cap_usd=price * shares / rate)
    available = sum(positive(item["market_cap_usd"]) for item in tickers.values())
    return {"schema_version": 3, "currency": "USD", "source": "Yahoo Finance", "retrieved_at": retrieved_at,
            "conversion": "Listing price x company shares in listing units / local units per USD. GBX in pence.",
            "time_basis": "Snapshot retrieval time. Listing quotes and FX can reflect different market hours and delays.",
            "available_count": available, "unavailable_count": len(tickers) - available, "tickers": tickers}


def fetch_market_caps(rows, *, timeout=4, deadline=6):
    symbols = {s for row in rows if row.get("Ticker") and not row.get("_synthetic")
               for s in listing_candidates(row["Ticker"].strip())}
    for symbol in list(symbols):
        if symbol in RECEIPTS:
            symbols.add(RECEIPTS[symbol][0])
        symbols.update(CLASSES.get(symbol, ()))
    symbols.update(code + suffix for code in FX_CURRENCIES for suffix in ("=X", "USD=X"))
    executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)
    future = executor.submit(request_quotes, sorted(symbols), timeout)
    try:
        quotes = future.result(timeout=deadline)
    finally:
        future.cancel()
        executor.shutdown(wait=False, cancel_futures=True)
    timestamp = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    snapshot = build_snapshot(rows, quotes, retrieved_at=timestamp)
    # A currency-wide gap would erase good caps for a whole market.
    entries = snapshot["tickers"].values()
    required = {e["listing_currency"] for e in entries if e.get("listing_currency")}
    covered = {e["listing_currency"] for e in entries if positive(e["market_cap_usd"])}
    if required - covered:
        missing = ", ".join(sorted(required - covered))
        raise ValueError(f"No Yahoo caps for {missing}. Keep the previous snapshot")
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
