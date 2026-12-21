"""Record published model changes and keep the active stock roster newest first."""
import json
import math
from datetime import datetime, timezone
from pathlib import Path

from score import TARGET_COLS

ROOT = Path(__file__).resolve().parents[1]
ASSIGNMENT = "window.MODEL_SNAPSHOTS = "
ORDER_ASSIGNMENT = "window.LISTING_ORDER = "
# Listings added after the USD market-cap seed was generated.
CURRENCIES = {"ANT": "USD", "301666.SZ": "CNY", "ASTS": "USD", "RKLB": "USD", "LWLG": "USD", "DRAM": "USD"}


def js_object(text):
    return json.loads(text[text.index("{"):text.rindex("}") + 1])


def number(value):
    if value in (None, ""):
        return None
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def record(history, rows, currencies, quarter, stamp):
    result = {}
    for row in rows:
        ticker = row.get("Ticker")
        if not ticker:
            continue
        units = currencies.get(ticker, {}).get("listing_currency") or CURRENCIES.get(ticker)
        if row.get("_synthetic"):
            # Holdings weights are model inputs. The ETF's calculated prices change with quotes.
            inputs = {"weights": {h["ticker"]: h["weight"] for h in row["_synthetic"]["holdings"]}}
        else:
            inputs = {"quarter": quarter, "target": number(row.get(quarter)), "base": number(row.get("Base")), "currency": units}
        entries = list(history.get(ticker, []))
        if not entries or entries[-1]["inputs"] != inputs:
            entry = {"at": stamp, "inputs": inputs}
            # A new quarter provides a comparison baseline for future revisions.
            prior = entries[-1]["inputs"] if entries else {}
            if (prior.get("quarter") and inputs.get("quarter")
                    and prior["quarter"] != inputs["quarter"]
                    and prior.get("base") == inputs["base"]
                    and prior.get("currency") == inputs["currency"]):
                entry["quarterBaseline"] = True
            entries.append(entry)
        result[ticker] = entries
    return result


def listing_order(previous, rows):
    """Keep additions ahead of previous listings regardless of rank or rescores."""
    active = dict.fromkeys(row["Ticker"] for row in rows if row.get("Ticker") and not row.get("_synthetic"))
    known = set(previous)
    # The last new row in a single delivery takes the first position.
    added = [ticker for ticker in reversed(active) if ticker not in known]
    return added + [ticker for ticker in previous if ticker in active]


def read_order(text):
    for line in text.splitlines():
        if line.startswith(ORDER_ASSIGNMENT):
            return json.loads(line[len(ORDER_ASSIGNMENT):].removesuffix(";"))
    return []


def save(path, history, order):
    lines = [
        "    " + json.dumps(ticker) + ": " + json.dumps(entries, ensure_ascii=False, separators=(",", ":"))
        for ticker, entries in history.items()
    ]
    text = ASSIGNMENT + "{\n" + ",\n".join(lines) + "\n};\n"
    text += ORDER_ASSIGNMENT + json.dumps(order, separators=(",", ":")) + ";\n"
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return
    temp = path.with_suffix(".tmp")
    temp.write_text(text, encoding="utf-8", newline="\n")
    temp.replace(path)


def main():
    dest = ROOT / "model-snapshots.js"
    previous = dest.read_text(encoding="utf-8") if dest.exists() else ""
    history = js_object(previous) if previous else {}
    rows = js_object((ROOT / "data.js").read_text(encoding="utf-8"))["en"]
    currencies = json.loads((ROOT / "market-caps.json").read_text(encoding="utf-8"))["tickers"]
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    order = listing_order(read_order(previous), rows)
    save(dest, record(history, rows, currencies, TARGET_COLS[0], stamp), order)


if __name__ == "__main__":
    main()
