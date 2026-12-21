import copy
import json
import re
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from synthetic_portfolios import refresh_synthetic_rows, add_synthetic_rows
import fetch_live
import score


def fixture():
    sources = [dict(Ticker=t, Base=100, **{'Current Price': 100, 'Q3 2027': target / 2, 'Q4 2027': target})
               for t, target in [('A', 200), ('B', 180), ('C', 100), ('D', 100)]]
    return sources + [dict(Ticker='DRAM', Base=100, **{
        'Current Price': 50,
        '_synthetic': {'base': 100, 'holdings': [
            {'ticker': t, 'weight': .25} for t in 'ABCD']}})]


class SyntheticTests(unittest.TestCase):
    def setUp(self):
        # These fixed-quarter arithmetic fixtures are independent of the active
        # site horizon; test_target_horizon covers the selected quarter.
        target = patch.object(score, 'TARGET_COLS', ('Q4 2027', 'FY2028', '1y EV', 'Ceiling Target'))
        target.start()
        self.addCleanup(target.stop)

    def test_fixed_base_overrides_components_in_regen_and_live_scoring(self):
        rows = fixture()
        rows[-1]['_synthetic'].update(base_method='fixed', base=100)
        for row in rows[:-1]:
            row['Base'] = 50
        refresh_synthetic_rows(rows)
        self.assertEqual(rows[-1]['Base'], 100)
        self.assertEqual(rows[-1]['EV Upside'], 45)
        quotes = {r['Ticker']: (r['Current Price'], 'USD', 0) for r in rows}
        with patch.object(fetch_live, 'fetch_all', return_value=(quotes, [], [])):
            payload, _ = fetch_live.build_live_payload({'en': rows})
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], 45)

    def test_weighted_base_keeps_fractional_precision(self):
        rows = fixture()
        for row, base in zip(rows, [99, 80, 62, 70]):
            row['Base'] = base
        refresh_synthetic_rows(rows)
        self.assertEqual(rows[-1]['Base'], 77.75)
        self.assertEqual(rows[-1]['EV Upside'], 13)
        quotes = {r['Ticker']: (r['Current Price'], 'USD', 0) for r in rows}
        with patch.object(fetch_live, 'fetch_all', return_value=(quotes, [], [])):
            payload, _ = fetch_live.build_live_payload({'en': rows})
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], 13)

    def test_percent_units_and_base(self):
        rows = fixture()
        before = copy.deepcopy(rows[:-1])
        refresh_synthetic_rows(rows)
        self.assertAlmostEqual(rows[-1]['Q3 2027'], 36.25)
        self.assertAlmostEqual(rows[-1]['Q4 2027'], 72.5)  # 45% weighted return
        self.assertEqual(rows[-1]['EV Upside'], 45)
        self.assertEqual(rows[-1]['Base'], 100)
        self.assertEqual(rows[:-1], before)

    def test_weighted_ev_is_independent_from_weighted_base_times_target(self):
        rows = fixture()
        rows[-1]['_synthetic'].update(base_method='weighted', ev_method='weighted')
        for row, base in zip(rows[:-1], [99, 80, 62, 70]):
            row['Base'] = base
            row['EV Upside'] = 999
        refresh_synthetic_rows(rows)
        etf = rows[-1]
        self.assertEqual(etf['Base'], 77.75)
        self.assertEqual(etf['Q4 2027'], 72.5)
        self.assertEqual(etf['EV Upside'], 18.5)
        lookup = {r['Ticker']: r for r in rows}
        etf['EV Upside'] = 999
        score.score_row(etf, lookup)
        self.assertEqual(etf['EV Upside'], 18.5)
        self.assertNotEqual(etf['EV Upside'], score.ev_upside(etf['Base'], etf['Q4 2027'], etf['Current Price']))
        data = {'en': rows, 'zh-CN': copy.deepcopy(rows)}
        with patch.object(score, 'load_data_js', return_value=('window.PORTFOLIO_DATA = ', data)), \
                patch.object(score, 'save_data_js'):
            score.main()
        self.assertEqual(data['en'][-1]['EV Upside'], 18.5)
        self.assertEqual(data['zh-CN'][-1]['EV Upside'], 18.5)

    def test_weighted_ev_live_fresh_quotes_and_failed_quote_fallback(self):
        rows = fixture()
        rows[-1]['_synthetic'].update(base_method='weighted', ev_method='weighted')
        for row, base in zip(rows[:-1], [99, 80, 62, 70]): row['Base'] = base
        original = copy.deepcopy(rows)
        quotes = {r['Ticker']: (200 if r['Ticker'] == 'A' else r['Current Price'], 'USD', 0) for r in rows}
        with patch.object(fetch_live, 'fetch_all', return_value=(quotes, [], [])):
            payload, _ = fetch_live.build_live_payload({'en': rows})
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], -6.25)
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], sum(.25 * payload['tickers'][t]['ev_upside'] for t in 'ABCD'))
        quotes['A'] = (100.055, 'USD', 0)
        with patch.object(fetch_live, 'fetch_all', return_value=(quotes, [], [])):
            payload, _ = fetch_live.build_live_payload({'en': rows})
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], sum(.25 * payload['tickers'][t]['ev_upside'] for t in 'ABCD'))
        del quotes['A']
        with patch.object(fetch_live, 'fetch_all', return_value=(quotes, ['A'], [])):
            payload, _ = fetch_live.build_live_payload({'en': rows})
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], 18.5)
        self.assertEqual(rows, original)

    def test_weighted_ev_missing_inputs_and_roll_forward(self):
        for missing in ('Base', 'Current Price', 'Q4 2027'):
            rows = fixture(); rows[-1]['_synthetic']['ev_method'] = 'weighted'
            del rows[0][missing]; refresh_synthetic_rows(rows)
            self.assertEqual(rows[-1]['EV Upside'], '')
        rows = fixture(); rows[-1]['_synthetic']['ev_method'] = 'weighted'
        for row, base in zip(rows[:-1], [99, 80, 62, 70]):
            row['Base'] = base; row['Q1 2028'] = 200
        with patch.object(score, 'TARGET_COLS', ('Q1 2028',)):
            refresh_synthetic_rows(rows)
        self.assertEqual(rows[-1]['EV Upside'], 55.5)

    def test_live_constituent_price_and_no_compounding(self):
        rows = fixture()
        rows[0]['Current Price'] = 200
        refresh_synthetic_rows(rows)
        self.assertAlmostEqual(rows[-1]['Q4 2027'], 60)
        refresh_synthetic_rows(rows)
        self.assertAlmostEqual(rows[-1]['Q4 2027'], 60)
        rows[-1]['Current Price'] = 100
        refresh_synthetic_rows(rows)
        self.assertAlmostEqual(rows[-1]['Q4 2027'], 120)
        self.assertEqual(rows[-1]['EV Upside'], 20)

    def test_missing_data_never_renormalized(self):
        rows = fixture()
        del rows[0]['Q4 2027']
        refresh_synthetic_rows(rows)
        self.assertEqual(rows[-1]['Q4 2027'], '')
        self.assertEqual(rows[-1]['Upside'], '')

    def test_losses_and_currency_strings(self):
        rows = fixture()
        for r in rows[:-1]:
            r['Current Price'] = 'KRW 1,000'
            r['Q4 2027'] = 500
        refresh_synthetic_rows(rows)
        self.assertEqual(rows[-1]['Q4 2027'], 25)
        self.assertEqual(rows[-1]['EV Upside'], -50)

    def test_invalid_weights(self):
        rows = fixture()
        rows[-1]['_synthetic']['holdings'][0]['weight'] = .3
        with self.assertRaises(ValueError):
            refresh_synthetic_rows(rows)

    def test_real_data_and_regen_persistence(self):
        raw = (ROOT / 'data.js').read_text(encoding='utf-8')
        rows = json.loads(raw[raw.index('{'):raw.rindex('}') + 1])['en']
        add_synthetic_rows(rows, ROOT / 'data.js')
        add_synthetic_rows(rows, ROOT / 'data.js')
        self.assertEqual(sum(r['Ticker'] == 'DRAM' for r in rows), 1)
        etf = next(r for r in rows if r['Ticker'] == 'DRAM')
        lookup = {r['Ticker']: r for r in rows}
        self.assertEqual(etf['_synthetic']['base_method'], 'weighted')
        self.assertEqual(etf['_synthetic']['ev_method'], 'weighted')
        expected_ev = sum(h['weight'] * score.ev_for_row(lookup[h['ticker']])
                          for h in etf['_synthetic']['holdings'])
        self.assertAlmostEqual(etf['EV Upside'], expected_ev)
        expected_base = sum(h['weight'] * lookup[h['ticker']]['Base']
                            for h in etf['_synthetic']['holdings'])
        self.assertAlmostEqual(etf['Base'], expected_base)
        changed_holding = etf['_synthetic']['holdings'][0]
        lookup[changed_holding['ticker']]['Base'] += 1
        refresh_synthetic_rows(rows)
        self.assertAlmostEqual(etf['Base'], expected_base + changed_holding['weight'])
        quarters = [k for k in etf if re.fullmatch(r'Q[1-4] 20\d{2}', k)]
        # Preserve every original forecast and check any extra workbook columns.
        original = {f'Q{n % 4 + 1} {n // 4}' for n in range(2026 * 4 + 2, 2030 * 4 + 1)}
        source_quarters = {k for r in rows if not r.get('_synthetic')
                           for k in r if re.fullmatch(r'Q[1-4] 20\d{2}', k)}
        self.assertTrue(original.issubset(source_quarters))
        self.assertCountEqual(quarters, source_quarters)
        for q in quarters:
            if any(lookup[h['ticker']].get(q) in (None, '') for h in etf['_synthetic']['holdings']):
                self.assertNotIn(q, original)
                self.assertEqual(etf[q], '')
                continue
            expected = sum(h['weight'] * (lookup[h['ticker']][q]
                           / lookup[h['ticker']]['Current Price'] - 1)
                           for h in etf['_synthetic']['holdings'])
            self.assertAlmostEqual(etf[q] / etf['Current Price'] - 1, expected)

    def test_live_payload_uses_all_fresh_quotes_without_mutating_input(self):
        rows = fixture()
        original = copy.deepcopy(rows)
        quotes = {r['Ticker']: (200 if r['Ticker'] == 'A' else r['Current Price'], 'USD', 0)
                  for r in rows}
        with patch.object(fetch_live, 'fetch_all', return_value=(quotes, [], [])):
            payload, _ = fetch_live.build_live_payload({'en': rows})
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], 20)
        self.assertEqual(payload['tickers']['DRAM']['upside'], '1.2x')
        self.assertEqual(rows, original)


if __name__ == '__main__':
    unittest.main()
