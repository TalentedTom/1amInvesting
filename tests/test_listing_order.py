import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import model_snapshots as models


class ListingOrderTests(unittest.TestCase):
    def test_two_additions_displace_two_oldest_and_keep_order_on_refresh(self):
        original = [f"X{i}" for i in range(10)]
        rows = [{"Ticker": t} for t in reversed(original)]
        rows.extend([{"Ticker": "A"}, {"Ticker": "B"}, {"Ticker": "DRAM", "_synthetic": {"holdings": []}}])
        updated = models.listing_order(original, rows)
        self.assertEqual(updated[:10], ["B", "A"] + original[:8])
        self.assertEqual(updated[10:], original[8:])
        refreshed = [dict(row, Base=80) for row in reversed(rows)]
        self.assertEqual(models.listing_order(updated, refreshed), updated)

    def test_removal_backfills_and_returning_stock_is_newest(self):
        tickers = [f"X{i}" for i in range(11)]
        rows = [{"Ticker": t} for t in tickers if t != "X2"]
        remaining = models.listing_order(tickers, rows)
        self.assertEqual(remaining[9], "X10")
        self.assertNotIn("X2", remaining)
        self.assertEqual(models.listing_order(remaining, rows + [{"Ticker": "X2"}]), ["X2"] + remaining)

    def test_stored_order_and_history_round_trip_independently(self):
        history = {"A": [{"at": "2026-01-01", "inputs": {"base": 70}}], "B": []}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "model-snapshots.js"
            models.save(path, history, ["B", "A"])
            text = path.read_text(encoding="utf-8")
            self.assertEqual(models.read_order(text), ["B", "A"])
            self.assertEqual(models.js_object(text), history)

    def test_public_order_matches_all_current_stocks_once(self):
        data = models.js_object((ROOT / "data.js").read_text(encoding="utf-8"))
        order = models.read_order((ROOT / "model-snapshots.js").read_text(encoding="utf-8"))
        active = [r["Ticker"] for r in data["en"] if r.get("Ticker") and not r.get("_synthetic")]
        self.assertCountEqual(order, active)
        self.assertEqual(len(set(order)), len(order))
