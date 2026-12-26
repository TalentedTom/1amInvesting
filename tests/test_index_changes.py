import datetime as dt
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import index_changes as daily


class DailyMapTests(unittest.TestCase):
    now = dt.datetime(2026, 12, 26, 0, 15, tzinfo=daily.TORONTO)
    last = dt.datetime(2026, 12, 24, 13, 0, 1, tzinfo=daily.TORONTO)

    def quote(self, symbol, **changes):
        q = dict(symbol=symbol, currency='USD', exchange='BTS' if symbol=='CBOE' else 'NMS',
                 quoteType='EQUITY', regularMarketTime=self.last.timestamp(),
                 regularMarketPrice=105, regularMarketPreviousClose=100,
                 postMarketPrice=999, regularMarketChangePercent=-99)
        return {**q, **changes}

    def test_regular_session_and_weekend(self):
        self.assertEqual(daily.trading_day(self.now), self.last.date())
        self.assertEqual(daily.trading_day(self.now.replace(day=28,hour=9)), self.last.date())
        self.assertEqual(daily.trading_day(self.now.replace(day=28,hour=9,minute=30)).day, 28)
        for price, expected in [(105,5), (100,0), (99.2,-0.8)]:
            result = daily.move('AAPL', self.quote('AAPL',regularMarketPrice=price),
                                self.last.date(),self.now)
            self.assertEqual(result,expected)

    def test_missing_wrong_listing_and_stale_stay_missing(self):
        for changes in [dict(currency='JPY'),dict(exchange='NYQ'),dict(quoteType='ETF'),
                        dict(regularMarketPreviousClose=0),dict(regularMarketPreviousClose=None),
                        dict(regularMarketPrice=float('nan')),dict(regularMarketTime=None),
                        dict(regularMarketTime=self.last.timestamp()-86400)]:
            q = self.quote('CBOE',**changes)
            self.assertIsNone(daily.move('CBOE',q,self.last.date(),self.now))
        self.assertIsNone(daily.move('AAPL',self.quote('MSFT'),self.last.date(),self.now))

    def test_both_rosters_one_request_per_listing(self):
        calls = []

        def quotes(batch, timeout):
            calls.extend(batch)
            return {t:self.quote(t) for t in batch}

        with patch.object(daily, 'request_quotes', side_effect=quotes):
            result = daily.fetch_index_changes(now=self.now)
        roster = {**daily.index_universe(), **daily.nasdaq_universe()}
        self.assertCountEqual(calls, set(roster.values()))
        self.assertIn('BRK-B',calls)
        self.assertEqual(set(result), {'asOf','changes'})
        self.assertEqual(result['asOf'],'2026-12-24')
        self.assertEqual(result['changes'], {t:5 for t in roster})
        self.assertIn('BRK.B',result['changes'])

    def test_weights_share_quote_validation_and_include_other_share_classes(self):
        def quotes(batch, timeout):
            return {s:self.quote(s, sharesOutstanding=5, impliedSharesOutstanding=10,
                                 currency='CAD' if s == 'AAPL' else 'USD') for s in batch}
        with patch.object(daily, 'request_quotes', side_effect=quotes):
            result = daily.fetch_index_changes(now=self.now)
        self.assertEqual(result['caps']['BRK.B'], 1050)
        self.assertNotIn('AAPL', result['caps'])
        self.assertEqual(set(result['caps']), set(result['changes']))

    def test_partial_failure_preserves_other_batches(self):
        def quotes(batch, timeout):
            if 'AAPL' in batch:
                raise TimeoutError()
            return {t:self.quote(t) for t in batch}

        with patch.object(daily, 'request_quotes', side_effect=quotes):
            changes = daily.fetch_index_changes(now=self.now)['changes']
        self.assertNotIn('AAPL',changes)
        self.assertIn('XOM',changes)
        with patch.object(daily, 'request_quotes', side_effect=TimeoutError()):
            with self.assertRaises(ValueError):
                daily.fetch_index_changes(now=self.now)
