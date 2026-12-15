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
    def snapshot(self, quotes, *symbols):
        rows = [{'Ticker': t, '_synthetic': t == 'DRAM'} for t in symbols]
        scan = {'data': [{'s': k, 'd': v} for k, v in quotes.items()]}
        return market_caps.build_snapshot(rows, market_caps.load_identities(), scan,
                                          retrieved_at='2026-12-15T05:00:00Z')['tickers']

    def test_units_and_gbx_pence(self):
        rows = self.snapshot({
            'NASDAQ:MU': ['Micron', 'USD', 100, 1e9, None, 'stock'],
            'LSE:FTC': ['Filtronic', 'GBX', 200, 3e8, None, 'stock'],
            'FX_IDC:USDGBP': ['USD / GBP', 'GBP', .75, None, None, 'forex'],
        }, 'MU', 'FTC.L', 'DRAM')
        self.assertEqual(rows['MU']['market_cap_usd'], 1e11)
        self.assertEqual(rows['FTC.L']['market_cap_usd'], 8e8)
        self.assertEqual(rows['FTC.L']['market_cap_listing_units'], 6e10)
        self.assertIsNone(rows['DRAM']['market_cap_usd'])
        self.assertIn('ETF', rows['DRAM']['reason'])

    def test_skhynix_own_quotes_same_share_base_and_once_only_conversion(self):
        quotes = {
            'NASDAQ:SKHY': ['SK hynix ADS', 'USD', 120, 7e9, 5e9, 'dr'],
            'KRX:000660': ['SK hynix', 'KRW', 1200000, 7e8, 710e6, 'stock'],
            'FX_IDC:USDKRW': ['USD / KRW', 'KRW', 1400, None, None, 'forex'],
        }
        rows = self.snapshot(quotes, 'SKHY', '000660.KS')
        self.assertEqual(rows['SKHY']['source_symbol'], 'NASDAQ:SKHY')
        self.assertEqual(rows['SKHY']['market_cap_usd'], 840e9)
        self.assertEqual(rows['000660.KS']['market_cap_usd'], 600e9)
        quotes['NASDAQ:SKHY'][2] = 80
        self.assertEqual(self.snapshot(quotes, 'SKHY')['SKHY']['market_cap_usd'], 560e9)
        quotes['NASDAQ:SKHY'][3] = 7e8
        self.assertIsNone(self.snapshot(quotes, 'SKHY')['SKHY']['market_cap_usd'])
        del quotes['NASDAQ:SKHY']
        self.assertIsNone(self.snapshot(quotes, 'SKHY')['SKHY']['market_cap_usd'])

    def test_receipts_with_multiple_ordinary_shares_per_unit(self):
        rows = self.snapshot({
            'NYSE:TSM': ['TSMC', 'USD', 300, 5e9, None, 'dr'],
            'TWSE:2330': ['TSMC', 'TWD', 2000, 25e9, None, 'stock'],
            'NYSE:BABA': ['Alibaba', 'USD', 80, 2.5e9, None, 'dr'],
            'HKEX:9988': ['Alibaba', 'HKD', 82, 20e9, None, 'stock'],
        }, 'TSM', 'BABA')
        self.assertEqual(rows['TSM']['market_cap_usd'], 1.5e12)
        self.assertEqual(rows['BABA']['market_cap_usd'], 2e11)

    def test_multiple_classes_use_company_equivalent_shares(self):
        quotes = {
            'SSE:603986': ['GigaDevice Class A', 'CNY', 210, 670e6, None, 'stock'],
            'HKEX:3986': ['GigaDevice Class H', 'HKD', 200, 30e6, None, 'stock'],
            'FX_IDC:USDCNY': ['USD / CNY', 'CNY', 7, None, None, 'forex'],
            'FX_IDC:USDHKD': ['USD / HKD', 'HKD', 8, None, None, 'forex'],
            'NYSE:DELL': ['Dell Class C', 'USD', 100, 3e8, 6e8, 'stock'],
        }
        rows = self.snapshot(quotes, '603986.SH', '3986.HK', 'DELL')
        self.assertEqual(rows['603986.SH']['market_cap_usd'], 21e9)
        self.assertEqual(rows['3986.HK']['market_cap_usd'], 17.5e9)
        self.assertEqual(rows['DELL']['market_cap_usd'], 6e10)
        del quotes['SSE:603986']
        self.assertIsNone(self.snapshot(quotes, '3986.HK')['3986.HK']['market_cap_usd'])

    def test_missing_or_invalid_inputs_are_unavailable(self):
        quotes = {'KRX:000660': ['SK hynix', 'KRW', 1e6, 7e8, None, 'stock']}
        for fx in [None, float('nan'), -1, 0, '1.35']:
            quotes['FX_IDC:USDKRW'] = ['USD / KRW', 'KRW', fx, None, None, 'forex']
            self.assertIsNone(self.snapshot(quotes, '000660.KS')['000660.KS']['market_cap_usd'])
        for i in (2, 3):
            item = ['Micron', 'USD', 100, 1e9, None, 'stock']
            item[i] = float('nan')
            self.assertIsNone(self.snapshot({'NASDAQ:MU': item}, 'MU')['MU']['market_cap_usd'])

    def test_unmapped_identity_must_match_company(self):
        row = {'Ticker': 'ABC', 'Name': 'Alpha Devices'}
        self.assertFalse(market_caps.identity_matches(row, {'s': 'NASDAQ:ABC', 'd': ['Different Business']}, {}))
        self.assertTrue(market_caps.identity_matches(row, {'s': 'NASDAQ:ABC', 'd': ['Alpha Devices Inc.']}, {}))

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
                 contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(fetch_live.main(), 0)
            saved = json.loads(output.read_text())
            self.assertEqual(saved['tickers']['MU']['price'], '$100')
            self.assertNotIn('market_caps', saved)


if __name__ == '__main__':
    unittest.main()
