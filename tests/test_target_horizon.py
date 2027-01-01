"""Target rollover stays consistent across regeneration, frontend and live quotes."""
import copy
import re
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import score
import fetch_live


def fixture():
    return {'Ticker': 'TEST', 'Base': 90, 'Current Price': 100,
            'Q4 2027': 200, 'Q1 2028': 400, 'FY2028': 999,
            'Upside': '2.0x', 'EV Upside': 80}


class TargetHorizonTests(unittest.TestCase):
    def test_q1_replaces_stale_derived_values_without_changing_inputs(self):
        for stale_ev in (80, 0):
            row = fixture()
            row['EV Upside'] = stale_ev
            before = copy.deepcopy(row)
            score.score_row(row)
            self.assertEqual(row['Upside'], '4.0x')
            self.assertEqual(row['EV Upside'], 260)
            for key in ('Base', 'Current Price', 'Q4 2027', 'Q1 2028', 'FY2028'):
                self.assertEqual(row[key], before[key])
            again = copy.deepcopy(row)
            score.score_row(row)
            self.assertEqual(row, again)

    def test_live_price_denominator_with_q1_numerator(self):
        row = fixture()
        before = copy.deepcopy(row)
        with patch.object(fetch_live, 'fetch_all', return_value=({'TEST': (200, 'USD', 0)}, [], [])):
            payload, _ = fetch_live.build_live_payload({'en': [row]})
        self.assertEqual(payload['tickers']['TEST']['upside'], '2.0x')
        self.assertEqual(payload['tickers']['TEST']['ev_upside'], 80)
        self.assertEqual(row, before)

    def test_no_silent_q4_fallback(self):
        self.assertEqual(score.target_cell({'Q4 2027': 200}), '')
        self.assertIsNone(score.score_row({'Base': 90, 'Current Price': 100, 'Q4 2027': 200}))

    def test_numeric_quarter_target_keeps_negative_sign_and_zero(self):
        for target, upside, ev in [(-50, '-0.5x', -145), (0, '0.0x', -100)]:
            row = fixture()
            row['Q1 2028'] = target
            score.score_row(row)
            self.assertEqual(row['Upside'], upside)
            self.assertEqual(row['EV Upside'], ev)
            with patch.object(fetch_live, 'fetch_all', return_value=({'TEST': (100, 'USD', 0)}, [], [])):
                payload, _ = fetch_live.build_live_payload({'en': [row]})
            self.assertEqual(payload['tickers']['TEST']['upside'], upside)
            self.assertEqual(payload['tickers']['TEST']['ev_upside'], ev)

    def test_frontend_and_backend_use_same_active_quarter(self):
        script = (ROOT / 'script.js').read_text(encoding='utf-8')
        target = re.search(r'const TARGET_QUARTER = "([^"]+)"', script).group(1)
        self.assertEqual(target, 'Q1 2028')
        self.assertEqual(target, score.TARGET_COLS[0])
        self.assertNotIn('RS_UPSIDE_QUARTER', script)
        from research_explore import FOCUS, DISPLAY_QUARTERS, FOCUS_ZH, FOCUS_LONG_ZH
        self.assertEqual(FOCUS, target)
        window = re.search(r'const QUARTER_COLS = \[([^\]]+)\]', script).group(1)
        js_quarters = tuple(re.findall(r'"(Q[1-4] \d{4})"', window))
        self.assertEqual(js_quarters, ('Q1 2027', 'Q2 2027', 'Q3 2027', 'Q4 2027', target, 'Q2 2028'))
        self.assertEqual(DISPLAY_QUARTERS, js_quarters)
        self.assertEqual(score.display_quarters('Q2 2028'), js_quarters[1:] + ('Q3 2028',))
        self.assertIn('parseLooseNumber(row[QUARTER_COLS[0]])', script)
        self.assertEqual(FOCUS_ZH, '2028年Q1')
        self.assertEqual(FOCUS_LONG_ZH, '2028年第一季度')
        self.assertIn('SyntheticPortfolios.refresh(data, QUARTER_COLS, parseLooseNumber, TARGET_QUARTER)', script)

    def test_roll_creates_one_baseline_and_preserves_subsequent_revisions(self):
        from model_snapshots import record
        row = fixture()
        q4 = record({}, [row], {}, 'Q4 2027', 'start')
        q1 = record(q4, [row], {}, 'Q1 2028', 'roll')
        self.assertEqual(q1['TEST'][:-1], q4['TEST'])
        self.assertTrue(q1['TEST'][-1]['quarterBaseline'])
        # January moved both ends of the display window after the early target roll.
        row.update({'Q1 2027': 150, 'Q2 2028': 650})
        self.assertEqual(record(q1, [row], {}, 'Q1 2028', 'repeat'), q1)
        row['Q1 2028'] = 450
        revised = record(q1, [row], {}, 'Q1 2028', 'rescore')
        self.assertEqual(len(revised['TEST']), 3)
        self.assertNotIn('quarterBaseline', revised['TEST'][-1])
        row['Base'] = 80
        changed = record(q4, [row], {}, 'Q1 2028', 'roll-with-base-change')
        self.assertNotIn('quarterBaseline', changed['TEST'][-1])

    def test_research_graphic_highlights_focus_even_with_a_missing_quarter(self):
        from research_pages import company_chart
        for zh in (False, True):
            with patch('research_graphics.render', return_value='preview') as render:
                company_chart(ROOT, 'TEST', zh, 'Test', '', 'USD',
                              [('Q1 2027', -1), ('Q1 2028', 100), ('Q2 2028', 200)], '', None)
                series = render.call_args.args[-1]
                self.assertEqual([n for _, n, _, active in series if active], [100])
                self.assertEqual(series[-1][0], '2028年Q2' if zh else 'Q2 2028')

    def test_dram_uses_holdings_q1_scores_in_regeneration_and_live(self):
        from synthetic_portfolios import refresh_synthetic_rows
        rows = [
            {'Ticker': 'A', 'Base': 80, 'Current Price': 100, 'Q4 2027': 200, 'Q1 2028': 500},
            {'Ticker': 'B', 'Base': 90, 'Current Price': 100, 'Q4 2027': 300, 'Q1 2028': 600},
            {'Ticker': 'DRAM', 'Current Price': 50, '_synthetic': {
                'base_method': 'weighted', 'ev_method': 'weighted',
                'holdings': [{'ticker': 'A', 'weight': .5}, {'ticker': 'B', 'weight': .5}]}}
        ]
        refresh_synthetic_rows(rows)
        self.assertEqual(rows[-1]['Base'], 85)
        self.assertEqual(rows[-1]['Q4 2027'], 125)
        self.assertEqual(rows[-1]['Q1 2028'], 275)
        self.assertEqual(rows[-1]['EV Upside'], 370)
        quotes = {'A': (200, 'USD', 0), 'B': (100, 'USD', 0), 'DRAM': (50, 'USD', 0)}
        with patch.object(fetch_live, 'fetch_all', return_value=(quotes, [], [])):
            payload, _ = fetch_live.build_live_payload({'en': rows})
        self.assertEqual(payload['tickers']['DRAM']['ev_upside'], 270)


if __name__ == '__main__':
    unittest.main()
