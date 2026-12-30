"""Offline checks for the public, percentages-only morning snapshot."""
import datetime as dt
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import relative_strength as rs


class RelativeStrengthTests(unittest.TestCase):
    def setUp(self):
        self.dates = rs.sessions_before(dt.date(2026, 12, 23))
        self.start, self.week, self.end = self.dates[0], self.dates[-6], self.dates[-1]
        self.names = {f'S{i}': 'US' for i in range(50)}
        self.names['TEST.TW'] = 'TEST.TW'
        self.series = {
            'QQQ': self.quote('NMS', 'USD', 100, 105, 110),
            'US': self.quote('NYQ', 'USD', 100, 100, 132),
            'TEST.TW': self.quote('TAI', 'TWD', 50, 60, 66),
            'USDTWD=X': self.quote('CCY', 'TWD', 30, 33, 36),
        }

    def quote(self, venue, unit, first, middle, last):
        bars = dict.fromkeys(self.dates, first)
        bars.update({self.week: middle, self.end: last})
        return dict(venue=venue, unit=unit, bars=bars, splits=[], private='omit')

    def build(self):
        return rs.build(self.names, self.series, self.dates)

    def test_global_listings_validate_venue_currency_and_fx(self):
        bindings = {
            'RELIANCE.NS': ('NSI','INR'), 'ENEL.MI': ('MIL','EUR'),
            'ITX.MC': ('MCE','EUR'), 'D05.SI': ('SES','SGD'),
            'AMXB.MX': ('MEX','MXN'), 'ABI.BR': ('BRU','EUR'),
            'ITUB4.SA': ('SAO','BRL'), 'NOVO-B.CO': ('CPH','DKK'),
            'NSE.BO': ('BSE','INR'), 'DELTA.BK': ('SET','THB'),
            'VIC.VN': ('VSE','VND'), 'EMIRATESNBD.AE': ('DFM','AED'),
            'EQNR.OL': ('OSL','NOK'), 'SBER.ME': ('MCX','RUB'),
        }
        for ticker, (venue, unit) in bindings.items():
            with self.subTest(ticker=ticker):
                self.assertEqual(rs.listing(ticker), (venue, unit))
                fx = 'USD' + unit + '=X'
                self.assertEqual(rs.fx_for(ticker), fx)
                series = {ticker: self.quote(venue, unit, 100, 110, 132),
                          fx: self.quote('CCY', unit, 10, 11, 12)}
                def score():
                    return rs.relative(ticker, series, self.week, self.end, (100, 110))
                self.assertAlmostEqual(score(), 0)
                series[ticker]['unit'] = 'USD'
                self.assertIsNone(score())
                series[ticker]['unit'] = unit
                series[ticker]['venue'] = 'NYQ'
                self.assertIsNone(score())
                series[ticker]['venue'] = venue
                del series[fx]['bars'][self.end]
                self.assertIsNone(score())

    def test_global_symbol_and_venue_exceptions(self):
        from unittest.mock import Mock
        model = Mock()
        model.read_text.return_value = ('window.GLOBAL_DATA = {"results":{'
            '"544937.BO":{"currency":"INR"},"ET":{"currency":"USD"},'
            '"EMIRATESNBD.AE":{"currency":"AED"},"UNKNOWN.AE":{"currency":"AED"}}};')
        self.assertEqual(rs.global_universe(model), {
            '544937.BO': 'NSE.BO', 'EMIRATESNBD.AE': 'EMIRATESNBD.AE', 'ET': 'ET'})
        self.assertEqual(rs.listing('ET'), ('TEX', 'USD'))
        self.assertIsNone(rs.fx_for('ET'))
        self.assertIsNone(rs.relative('ET', {'ET': self.quote('NYQ','USD',100,110,132)},
                                      self.week, self.end, (100,110)))

    def test_global_london_and_helsinki_quote_units(self):
        from unittest.mock import Mock
        model = Mock()
        model.read_text.return_value = ('window.GLOBAL_DATA = {"results":{'
            '"CPG.L":{"currency":"USD"},"LSEG.L":{"currency":"GBP"},'
            '"NDA-FI.HE":{"currency":"EUR"},"MIX.L":{"currency":"USD"}}};')
        self.assertEqual(rs.global_universe(model), {t: t for t in ('CPG.L', 'LSEG.L', 'NDA-FI.HE')})
        self.assertEqual(rs.listing('NDA-FI.HE'), ('HEL', 'EUR'))
        self.assertEqual(rs.listing('CPG.L'), ('LSE', 'USD'))
        self.assertIsNone(rs.fx_for('CPG.L'))
        self.assertEqual(rs.listing('LSEG.L'), ('LSE', 'GBX'))
        self.assertEqual(rs.fx_for('LSEG.L'), 'USDGBP=X')

    def test_global_unsupported_or_mismatched_listing_is_skipped(self):
        from unittest.mock import Mock
        model = Mock()
        model.read_text.return_value = ('window.GLOBAL_DATA = {"results":{'
            '"BAD.UNKNOWN":{"currency":"USD"},"MIX.MI":{"currency":"GBP"},'
            '"IHC.AE":{"currency":"AED"},"ITX.MC":{"currency":"EUR"}}};')
        self.assertEqual(rs.global_universe(model), {'ITX.MC': 'ITX.MC'})

    def test_index_uses_display_class_and_keeps_public_symbols(self):
        names = rs.index_universe()
        self.assertEqual(len(names), 500)
        self.assertEqual(names['BRK.B'], 'BRK-B')
        self.assertEqual(names['BF.B'], 'BF-B')
        self.assertEqual(names['JPM'], 'JPM')
        self.assertEqual(rs.listing('CBOE'), ('BTS', 'USD'))
        self.assertIn('GOOGL', names)
        self.assertNotIn('GOOG', names)

    def test_nasdaq_roster(self):
        tickers = rs.nasdaq_universe()
        self.assertEqual(len(tickers), 100)
        self.assertIn('GOOGL', tickers)
        self.assertNotIn('GOOG', tickers)
        self.assertEqual(tickers['MELI'], 'MELI')
        self.assertEqual(tickers['AAPL'], 'AAPL')

    def test_sessions(self):
        self.assertEqual((self.start, self.week, self.end),
                         ('2026-11-20', '2026-12-15', '2026-12-22'))
        self.assertNotIn('2026-11-26', self.dates)
        self.assertIn('2026-11-27', self.dates)
        self.assertEqual(rs.sessions_before(dt.date(2026, 12, 28))[-1], '2026-12-24')
        self.assertFalse(rs.session(dt.date(2026, 4, 3)))

    def test_fx_and_public_fields(self):
        data = self.build()
        self.assertEqual(set(data), {'version', 'benchmark', 'currency', 'asOf',
                                     'weekStart', 'monthStart', 'rows'})
        self.assertTrue(all(set(r) == {'ticker', 'week', 'month'} for r in data['rows']))
        self.assertAlmostEqual(data['rows'][0]['month'], 20)
        foreign = data['rows'][-1]
        self.assertAlmostEqual(foreign['month'], ((66 / 36) / (50 / 30) / 1.1 - 1) * 100)
        self.assertAlmostEqual(foreign['week'], ((66 / 36) / (60 / 33) / (110 / 105) - 1) * 100)

    def test_periods_are_independent(self):
        self.series['TEST.TW']['splits'] = [self.week]
        row = self.build()['rows'][-1]
        self.assertIsNone(row['month'])
        self.assertIsNotNone(row['week'])
        self.series['TEST.TW']['splits'] = []
        del self.series['USDTWD=X']['bars'][self.week]
        row = self.build()['rows'][-1]
        self.assertIsNone(row['week'])
        self.assertIsNotNone(row['month'])

    def test_no_mismatched_or_stale_quotes(self):
        self.series['TEST.TW']['venue'] = 'TWO'
        self.assertEqual(len(self.build()['rows']), 50)
        self.series['TEST.TW']['venue'] = 'TAI'
        del self.series['TEST.TW']['bars'][self.end]
        self.assertEqual(len(self.build()['rows']), 50)

    def test_missing_benchmark_or_poor_coverage_blocks_release(self):
        self.series['QQQ']['bars'][self.dates[2]] = 0
        with self.assertRaisesRegex(ValueError, 'QQQ'):
            self.build()
        self.series['QQQ']['bars'][self.dates[2]] = 100
        del self.series['US']['bars'][self.start]
        with self.assertRaisesRegex(ValueError, 'month coverage'):
            self.build()

    def test_roster_ignores_synthetics_and_includes_new_listings(self):
        rows = [{'Ticker': '3105.TW'}, {'Ticker': 'NEW'}, {'Ticker': 'BASKET', '_synthetic': True}]
        with patch.object(rs, 'load_data_js', return_value={'en': rows}):
            self.assertEqual(rs.universe(), {'3105.TW': '3105.TWO', 'NEW': 'NEW'})


if __name__ == '__main__':
    unittest.main()
