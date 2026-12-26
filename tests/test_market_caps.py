import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import market_caps
import fetch_live


class MarketCapTests(unittest.TestCase):
    @staticmethod
    def equity(price, shares, currency="USD", implied=None):
        return {"quoteType": "EQUITY", "currency": currency, "regularMarketPrice": price,
                "sharesOutstanding": shares, "impliedSharesOutstanding": implied}

    @staticmethod
    def fx(code, rate):
        return {"quoteType": "CURRENCY", "currency": code, "regularMarketPrice": rate}

    def snapshot(self, quotes, *symbols):
        rows = [{"Ticker": t, "_synthetic": t == "DRAM"} for t in symbols]
        result = market_caps.build_snapshot(rows, quotes, retrieved_at="2026-12-15T05:00:00Z")
        self.assertEqual(result["source"], "Yahoo Finance")
        self.assertEqual(result["schema_version"], 3)
        return result["tickers"]

    def test_micron_december_close_and_pence_conversion(self):
        quotes = {
            "MU": self.equity(739.65, 1134934313, implied=1134934313),
            "FTC.L": self.equity(200, 3e8, "GBp"),
            "GBP=X": self.fx("GBP", .75),
        }
        rows = self.snapshot(quotes, "MU", "FTC.L", "DRAM")
        self.assertEqual(rows["MU"]["market_cap_usd"], 839454164610.45)
        self.assertEqual(rows["FTC.L"]["market_cap_usd"], 8e8)
        self.assertEqual(rows["FTC.L"]["market_cap_listing_units"], 6e10)
        self.assertEqual(rows["FTC.L"]["listing_currency"], "GBX")
        self.assertIsNone(rows["DRAM"]["market_cap_usd"])
        self.assertIn("ETF", rows["DRAM"]["reason"])

    def test_skhynix_own_quotes_same_share_base_and_once_only_conversion(self):
        quotes = {
            "SKHY": self.equity(120, 7e9),
            "000660.KS": self.equity(1200000, 7e8, "KRW"),
            "KRW=X": self.fx("KRW", 1400),
        }
        rows = self.snapshot(quotes, "SKHY", "000660.KS")
        self.assertEqual(rows["SKHY"]["source_symbol"], "SKHY")
        self.assertEqual(rows["SKHY"]["market_cap_usd"], 840e9)
        self.assertEqual(rows["000660.KS"]["market_cap_usd"], 600e9)
        quotes["SKHY"]["regularMarketPrice"] = 80
        self.assertEqual(self.snapshot(quotes, "SKHY")["SKHY"]["market_cap_usd"], 560e9)
        quotes["SKHY"]["sharesOutstanding"] = 7e8
        self.assertIsNone(self.snapshot(quotes, "SKHY")["SKHY"]["market_cap_usd"])
        del quotes["SKHY"]
        self.assertIsNone(self.snapshot(quotes, "SKHY")["SKHY"]["market_cap_usd"])

    def test_receipts_with_multiple_ordinary_shares_per_unit(self):
        rows = self.snapshot({
            "TSM": self.equity(300, 5e9),
            "2330.TW": self.equity(2000, 25e9, "TWD"),
            "BABA": self.equity(80, 2.5e9),
            "9988.HK": self.equity(82, 20e9, "HKD"),
        }, "TSM", "BABA")
        self.assertEqual(rows["TSM"]["market_cap_usd"], 1.5e12)
        self.assertEqual(rows["BABA"]["market_cap_usd"], 2e11)

    def test_company_totals_use_distinct_classes_once(self):
        quotes = {
            "603986.SS": self.equity(210, 670e6, "CNY", 700e6),
            "3986.HK": self.equity(200, 30e6, "HKD", 700e6),
            "CNY=X": self.fx("CNY", 7),
            "HKD=X": self.fx("HKD", 8),
            "DELL": self.equity(100, 3e8, implied=6e8),
        }
        rows = self.snapshot(quotes, "603986.SH", "3986.HK", "DELL")
        self.assertEqual(rows["603986.SH"]["market_cap_usd"], 21e9)
        self.assertEqual(rows["3986.HK"]["market_cap_usd"], 17.5e9)
        self.assertEqual(rows["DELL"]["market_cap_usd"], 6e10)
        del quotes["603986.SS"]
        self.assertIsNone(self.snapshot(quotes, "3986.HK")["3986.HK"]["market_cap_usd"])

    def test_missing_or_invalid_inputs_are_unavailable(self):
        quotes = {"000660.KS": self.equity(1e6, 7e8, "KRW")}
        for fx in [None, float("nan"), -1, 0, "1.35"]:
            quotes["KRW=X"] = self.fx("KRW", fx)
            self.assertIsNone(self.snapshot(quotes, "000660.KS")["000660.KS"]["market_cap_usd"])
        quotes["KRW=X"] = self.fx("JPY", 145)
        self.assertIsNone(self.snapshot(quotes, "000660.KS")["000660.KS"]["market_cap_usd"])
        for field in ("regularMarketPrice", "sharesOutstanding", "impliedSharesOutstanding"):
            item = self.equity(100, 1e9)
            item[field] = float("nan")
            self.assertIsNone(self.snapshot({"MU": item}, "MU")["MU"]["market_cap_usd"])

    def test_yahoo_aliases_and_quote_types(self):
        quotes = {"ABBN.SW": self.equity(65, 1e9, "CHF"), "CHF=X": self.fx("CHF", .85),
                  "3105.TW": {"quoteType": "NONE"}, "3105.TWO": self.equity(100, 1e8, "TWD"),
                  "TWD=X": self.fx("TWD", 31)}
        rows = self.snapshot(quotes, "ABBN", "3105.TW")
        self.assertEqual(rows["3105.TW"]["source_symbol"], "3105.TWO")
        self.assertEqual(rows["ABBN"]["source_symbol"], "ABBN.SW")
        self.assertEqual(market_caps.listing_candidates("XFAB"), ["XFAB.PA"])
        self.assertEqual(market_caps.listing_candidates("688498.SSE"), ["688498.SS"])
        self.assertEqual(market_caps.listing_candidates("300476.SZSE"), ["300476.SZ"])

    def test_bounded_batches_use_only_requested_yahoo_quotes(self):
        def batch(url, params, timeout):
            self.assertEqual(url, "https://query1.finance.yahoo.com/v7/finance/quote")
            self.assertEqual(timeout, 4)
            symbols = params["symbols"].split(",")
            self.assertLessEqual(len(symbols), market_caps.BATCH_SIZE)
            return {"quoteResponse": {"error": None, "result": [
                dict(self.equity(1, 10), symbol=s) for s in symbols + ["UNREQUESTED"]]}}
        with patch("yfinance.data.YfData.get_raw_json", side_effect=batch) as get:
            symbols = ["SYM" + str(i) for i in range(205)]
            self.assertEqual(set(market_caps.request_quotes(symbols, 4)), set(symbols))
            self.assertEqual(get.call_count, 3)

    def test_inverse_fx_is_only_used_when_direct_quote_fails(self):
        pairs = {"CADUSD=X": self.fx("USD", .8), "GBPUSD=X": self.fx("USD", 1.25)}
        self.assertEqual(market_caps.units_per_usd("CAD", pairs), 1.25)
        self.assertEqual(market_caps.units_per_usd("GBX", pairs), 80)
        pairs["CAD=X"] = self.fx("CAD", 1.4)
        self.assertEqual(market_caps.units_per_usd("CAD", pairs), 1.4)
        pairs["HKDUSD=X"] = self.fx("HKD", .128)
        self.assertIsNone(market_caps.units_per_usd("HKD", pairs))

    def test_currency_outage_cannot_erase_market_caps(self):
        quotes = {s: self.equity(60, 100) for s in ("MU", "NVDA", "DELL")}
        quotes["0700.HK"] = self.equity(345, 8000, "HKD")
        rows = [{"Ticker": symbol} for symbol in quotes]
        with patch.object(market_caps, "request_quotes", return_value=quotes) as request:
            with self.assertRaisesRegex(ValueError, "HKD"):
                market_caps.fetch_market_caps(rows)
            self.assertIn("HKDUSD=X", request.call_args.args[0])
            quotes["HKDUSD=X"] = self.fx("USD", .125)
            result = market_caps.fetch_market_caps(rows)
            self.assertEqual(result["tickers"]["0700.HK"]["market_cap_usd"], 345000)

    def test_yahoo_outage_preserves_last_good_snapshot(self):
        with patch.object(market_caps, "request_quotes", return_value={}):
            with self.assertRaisesRegex(ValueError, "coverage"):
                market_caps.fetch_market_caps([{"Ticker": "MU"}])

    def test_market_cap_outage_does_not_block_price_publication(self):
        stats = {'fetched': 1, 'expected': 1, 'scored': 1, 'no_score': 0, 'failures': [], 'timed_out': [], 'fetch_secs': .1,
                 'buckets': {'EXTREME': 0, 'HC': 1, 'WL': 0, 'FAIL': 0}}
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'live.json'
            payload = {'ts': '2026-10-21T05:00:00Z', 'tickers': {'MU': {'price': '$100'}}}
            with patch.object(sys, 'argv', ['fetch_live.py', '--output', str(output)]), \
                 patch.object(fetch_live, 'load_data_js', return_value={'en': [{'Ticker': 'MU'}]}), \
                 patch.object(fetch_live, 'build_live_payload', return_value=(payload, stats)), \
                 patch.object(market_caps, 'fetch_market_caps', side_effect=TimeoutError('provider unavailable')), \
                 patch('index_changes.fetch_index_changes', side_effect=TimeoutError()), \
                 contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(fetch_live.main(), 0)
            saved = json.loads(output.read_text())
            self.assertEqual(saved['tickers']['MU']['price'], '$100')
            self.assertNotIn('market_caps', saved)
            self.assertNotIn('index_day', saved)


if __name__ == '__main__':
    unittest.main()
