"""Compute session-aligned QQQ price relatives for the live publisher."""
import argparse
import datetime as dt
import json
import logging
import math
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from zoneinfo import ZoneInfo

from dateutil.easter import easter

from fetch_live import load_data_js
from market_caps import listing_candidates

TORONTO = ZoneInfo('America/Toronto')
DAY = dt.timedelta(days=1)
# Verify the listing before comparing prices. London pence cancel in the return ratio.
LISTINGS = {
    'SS': ('SHH', 'CNY'), 'SZ': ('SHZ', 'CNY'), 'TW': ('TAI', 'TWD'),
    'TWO': ('TWO', 'TWD'), 'KS': ('KSC', 'KRW'), 'HK': ('HKG', 'HKD'),
    'PA': ('PAR', 'EUR'), 'AS': ('AMS', 'EUR'), 'ST': ('STO', 'SEK'),
    'VI': ('VIE', 'EUR'), 'SW': ('EBS', 'CHF'), 'TO': ('TOR', 'CAD'),
    'V': ('VAN', 'CAD'), 'DE': ('GER', 'EUR'), 'T': ('JPX', 'JPY'),
    'NS': ('NSI', 'INR'), 'MI': ('MIL', 'EUR'), 'MC': ('MCE', 'EUR'),
    'SI': ('SES', 'SGD'), 'MX': ('MEX', 'MXN'), 'BR': ('BRU', 'EUR'),
    'SA': ('SAO', 'BRL'), 'CO': ('CPH', 'DKK'), 'OL': ('OSL', 'NOK'),
    'ME': ('MCX', 'RUB'), 'BK': ('SET', 'THB'), 'VN': ('VSE', 'VND'),
    'BO': ('BSE', 'INR'), 'HE': ('HEL', 'EUR'),
    'SR': ('SAU', 'SAR'), 'AX': ('ASX', 'AUD'), 'L': ('LSE', 'GBX'),
}
ALIASES = {'3105.TW': '3105.TWO', '3374.TW': '3374.TWO', '6830.TWO': '6830.TW'}
# Exact matches for exchange-specific symbols and shared country suffixes.
GLOBAL_ALIASES = {'544937.BO': 'NSE.BO'}
EXACT_LISTINGS = {'EMIRATESNBD.AE': ('DFM', 'AED'), 'ET': ('TEX', 'USD'),
                  'CPG.L': ('LSE', 'USD')}
US = ('NMS NGM NCM NYQ ASE PCX', 'USD')


def universe():
    names = {}
    for row in load_data_js()['en']:
        ticker = row.get('Ticker')
        if not ticker or row.get('_synthetic'):
            continue
        if not re.fullmatch(r'[A-Z0-9][A-Z0-9.-]{0,23}', ticker) or ticker in names:
            raise ValueError('Invalid or duplicate listing')
        names[ticker] = ALIASES.get(ticker) or listing_candidates(ticker)[0]
    return names


def index_universe(path=Path(__file__).resolve().parents[1] / 'sp500-data.js'):
    """Use the display listing for each index issuer. Keep class dots in public tickers."""
    prefix, sep, payload = path.read_text(encoding='utf-8').partition('=')
    if not sep or prefix.strip() != 'window.SP500_DATA':
        raise ValueError('Invalid S&P 500 roster')
    names = {}
    for symbols, *_ in json.loads(payload.strip().removesuffix(';'))['companies']:
        ticker = symbols[0]
        if not re.fullmatch(r'[A-Z]{1,6}(?:\.[AB])?', ticker) or ticker in names:
            raise ValueError('Unexpected S&P 500 listing')
        names[ticker] = ticker.replace('.', '-')
    if len(names) != 500:
        raise ValueError('Incomplete S&P 500 roster')
    return names


def nasdaq_universe(path=Path(__file__).resolve().parents[1] / 'nasdaq100-data.js'):
    """Use one public listing per Nasdaq-100 issuer, including shared S&P 500 names."""
    prefix, sep, payload = path.read_text(encoding='utf-8').partition('=')
    if not sep or prefix.strip() != 'window.NASDAQ100_DATA':
        raise ValueError('Invalid Nasdaq-100 roster')
    tickers = json.loads(payload.strip().removesuffix(';'))['caps']
    if len(tickers) != 100 or not all(re.fullmatch(r'[A-Z]{1,6}', t) for t in tickers):
        raise ValueError('Incomplete Nasdaq-100 roster')
    return {t: t for t in tickers}


def global_universe(path=Path(__file__).resolve().parents[1] / 'global-data.js'):
    """Use the same published listings as cards, with exchange and currency checks."""
    prefix, _, raw = path.read_text(encoding='utf-8').partition('=')
    if prefix.strip() != 'window.GLOBAL_DATA':
        raise ValueError('Invalid global roster')
    names = {}
    for ticker, row in json.loads(raw.strip().removesuffix(';'))['results'].items():
        if not re.fullmatch(r'[A-Z0-9][A-Z0-9.-]{0,23}', ticker):
            raise ValueError('Invalid global symbol')
        candidates = listing_candidates(ticker)
        symbol = GLOBAL_ALIASES.get(ticker) or (candidates[0] if candidates else '')
        # Never default an unfamiliar overseas suffix to a US listing.
        if not symbol or ('.' in symbol and symbol not in EXACT_LISTINGS
                          and symbol.rsplit('.', 1)[1] not in LISTINGS):
            print('Unsupported exchange for', ticker)
            continue
        # LSEG's model is in pounds. Returns use two LSE closes quoted in pence.
        expected = 'GBX' if ticker == 'LSEG.L' and row['currency'] == 'GBP' else row['currency']
        if listing(symbol)[1] == expected:
            names[ticker] = symbol
        else:
            print('Unmapped quote currency for', ticker)
    return names


def session(day):
    """Regular US exchange holidays. An early close is a trading day."""
    if day.weekday() > 4:
        return False

    def observed(month, n):
        holiday = dt.date(day.year, month, n)
        if holiday.weekday() == 5 and month != 1:
            return holiday - DAY
        return holiday + DAY if holiday.weekday() == 6 else holiday

    if day in (observed(1, 1), easter(day.year) - 2 * DAY, observed(6, 19),
               observed(7, 4), observed(12, 25)):
        return False
    if day.weekday() == 0 and ((day.month in (1, 2) and 15 <= day.day <= 21)
                               or (day.month == 5 and day.day >= 25)
                               or (day.month == 9 and day.day <= 7)):
        return False
    return not (day.month == 11 and day.weekday() == 3 and 22 <= day.day <= 28)


def sessions_before(today):
    dates = []
    while len(dates) < 22:
        today -= DAY
        if session(today):
            dates.append(today.isoformat())
    return dates[::-1]


def positive(x):
    return isinstance(x, (float, int)) and math.isfinite(x) and x > 0


def history(symbol, end):
    # Share the live publisher's Yahoo client. A single daily request returns
    # the exchange identity, dated unadjusted closes and any split events.
    from yfinance.data import YfData
    params = dict(range='3mo', interval='1d', includePrePost='false', events='splits')
    result = YfData().get_raw_json('https://query1.finance.yahoo.com/v8/finance/chart/' + symbol,
                                  params=params, timeout=10)['chart']['result'][0]
    meta = result['meta']
    actual = meta['symbol'].upper()
    # The provider sometimes abbreviates USDGBP=X to GBP=X, etc.
    alias = (symbol.startswith('USD') and symbol.endswith('=X') and actual == symbol[3:]
             and meta['exchangeName'] == 'CCY' and meta['currency'] == symbol[3:6]
             and meta.get('shortName') == 'USD/' + symbol[3:6])
    if actual != symbol.upper() and not alias:
        return {}
    zone = ZoneInfo(meta['exchangeTimezoneName'])

    def day(timestamp):
        return dt.datetime.fromtimestamp(timestamp, zone).date().isoformat()

    closes = result['indicators']['quote'][0]['close']
    bars = {day(t): p for t, p in zip(result['timestamp'], closes, strict=True)
            if day(t) <= end and positive(p)}
    splits = [day(event['date']) for event in result.get('events', {}).get('splits', {}).values()]
    # Some daily histories omit the last regular close. Require the exact session date.
    if (end not in bars and meta['exchangeName'] != 'CCY'
            and positive(meta.get('regularMarketPrice')) and day(meta['regularMarketTime']) == end):
        bars[end] = meta['regularMarketPrice']
    unit = meta['currency']
    return dict(bars=bars, splits=splits, venue=meta['exchangeName'],
                unit='GBX' if unit == 'GBp' else unit)


def listing(symbol):
    if symbol in EXACT_LISTINGS:
        return EXACT_LISTINGS[symbol]
    if symbol == 'CBOE':
        return 'BTS', 'USD'
    return LISTINGS.get(symbol.rpartition('.')[2], US) if '.' in symbol else US


def fx_for(symbol):
    unit = listing(symbol)[1]
    if unit != 'USD':
        return 'USD' + ('GBP' if unit == 'GBX' else unit) + '=X'


def collect(names, end):
    logging.getLogger('yfinance').disabled = True
    try:
        series = {'QQQ': history('QQQ', end)}
    except Exception:
        raise ValueError('Benchmark retrieval failed') from None
    if end not in series['QQQ'].get('bars', {}):
        raise ValueError('Benchmark close unavailable')

    def get(symbol):
        try:
            return history(symbol, end)
        except Exception:
            # Never log provider errors, which may contain query strings or prices.
            return {}

    symbols = set(names.values()) | {fx_for(s) for s in names.values()}
    symbols -= {None, 'QQQ'}
    with ThreadPoolExecutor(max_workers=5) as pool:
        for attempt in range(3):
            batch = sorted(symbols)
            series.update(zip(batch, pool.map(get, batch)))
            symbols = {s for s in batch if not series[s] or end not in series[s]['bars']}
            if not symbols or len(symbols) > len(names) / 3:
                break
    return series


def pair(data, binding, start, end):
    venues, unit = binding
    if data.get('unit') != unit or data.get('venue') not in venues.split():
        return None
    if any(start < d <= end for d in data['splits']):
        return None
    values = data['bars'].get(start), data['bars'].get(end)
    return values if all(map(positive, values)) else None


def relative(symbol, series, start, end, benchmark):
    stock = pair(series.get(symbol, {}), listing(symbol), start, end)
    fx = fx_for(symbol)
    rates = pair(series.get(fx, {}), ('CCY', fx[3:6]), start, end) if fx else (1, 1)
    if not stock or not rates:
        return None
    gross = (stock[1] / rates[1]) / (stock[0] / rates[0])
    score = round(100 * (gross / (benchmark[1] / benchmark[0]) - 1), 8)
    return score if math.isfinite(score) and score > -100 else None


def build(names, series, dates):
    end = dates[-1]
    qqq = series['QQQ']
    actual = sorted(d for d, p in qqq['bars'].items() if d <= end and positive(p))
    binding = ('NMS NGM NCM', 'USD')
    if actual[-22:] != dates or not pair(qqq, binding, dates[0], end):
        raise ValueError('Incomplete or unexpected QQQ sessions')
    windows = {'week': dates[-6], 'month': dates[0]}
    factors = {k: pair(qqq, binding, start, end) for k, start in windows.items()}
    rows = []
    for ticker, symbol in sorted(names.items()):
        scores = {k: relative(symbol, series, start, end, factors[k]) for k, start in windows.items()}
        if any(value is not None for value in scores.values()):
            rows.append(dict(ticker=ticker, **scores))
    for key in windows:
        valid = sum(r[key] is not None for r in rows)
        if valid < max(40, math.ceil(0.7 * len(names))):
            raise ValueError(f'Insufficient {key} coverage ({valid}/{len(names)})')
    # Only these fields may leave the runner. Do not copy provider records into this object.
    return dict(version=1, benchmark='QQQ', currency='USD', asOf=end,
                weekStart=dates[-6], monthStart=dates[0], rows=rows)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--previous', type=Path)
    args = parser.parse_args()
    today = dt.datetime.now(TORONTO).date()
    if not session(today):
        print('US market closed today.')
        return
    dates = sessions_before(today)
    if args.previous and json.loads(args.previous.read_bytes())['asOf'] >= dates[-1]:
        print('The last completed session is already published.')
        return
    portfolio = universe()
    index = index_universe()
    names = {**global_universe(), **nasdaq_universe(), **index, **portfolio}
    series = collect(names, dates[-1])
    # Check the original universe independently so broad index coverage cannot mask gaps.
    build(portfolio, series, dates)
    build(index, series, dates)
    data = build(names, series, dates)
    encoded = json.dumps(data, allow_nan=False, separators=(',', ':'))
    if len(encoded) > 2 * 1024 * 1024 or len(data['rows']) > 20000:
        raise ValueError('Score feed exceeds website limit')
    with args.output.open('x', encoding='utf-8') as out:
        out.write(encoded + '\n')
    print(f"Relative strength through {dates[-1]} for {len(data['rows'])}/{len(names)} listings.")


if __name__ == '__main__':
    main()
