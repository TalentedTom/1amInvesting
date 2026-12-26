"""Session-dated regular-market percentage changes for the two heat maps."""
import datetime as dt
import math
from concurrent.futures import ThreadPoolExecutor, wait

from market_caps import BATCH_SIZE, listing_shares, positive, request_quotes
from relative_strength import TORONTO, index_universe, nasdaq_universe, listing, session


def trading_day(now):
    local = now.astimezone(TORONTO)
    day = local.date()
    if local.time() < dt.time(9, 30):
        day -= dt.timedelta(days=1)
    while not session(day):
        day -= dt.timedelta(days=1)
    return day


def move(symbol, quote, day, now):
    """Use the same US listing and regular hours for both sides of the comparison."""
    venue, currency = listing(symbol)
    price = quote.get('regularMarketPrice')
    previous = quote.get('regularMarketPreviousClose')
    stamp = quote.get('regularMarketTime')
    if (quote.get('symbol') != symbol or quote.get('quoteType') != 'EQUITY'
            or quote.get('currency') != currency or quote.get('exchange') not in venue.split()
            or not positive(price) or not positive(previous) or not positive(stamp)
            or stamp > now.timestamp() + 60):
        return None
    local = dt.datetime.fromtimestamp(stamp, TORONTO)
    if local.date() != day or local.time() < dt.time(9, 30):
        return None
    pct = (price / previous - 1) * 100
    return round(pct, 2) if math.isfinite(pct) else None


def fetch_index_changes(*, timeout=4, deadline=10, now=None):
    """Share the roster and aliases with RS. A failed batch cannot discard other batches."""
    names = {**index_universe(), **nasdaq_universe()}
    symbols = sorted(set(names.values()))
    pool = ThreadPoolExecutor(max_workers=2)
    try:
        jobs = [pool.submit(request_quotes, symbols[i:i+BATCH_SIZE], timeout)
                for i in range(0, len(symbols), BATCH_SIZE)]
        done, _ = wait(jobs, timeout=deadline)
        quotes = {}
        for job in done:
            if job.exception() is None:
                quotes.update(job.result())
    finally:
        pool.shutdown(wait=False, cancel_futures=True)

    now = now or dt.datetime.now(dt.timezone.utc)
    day = trading_day(now)
    changes, caps = {}, {}
    for ticker, symbol in names.items():
        pct = move(symbol, quotes.get(symbol, {}), day, now)
        if pct is not None:
            changes[ticker] = pct
            # Same regular-session listing, same share basis as the portfolio.
            shares, _ = listing_shares(symbol, quotes)
            if positive(shares):
                cap = shares * quotes[symbol]['regularMarketPrice']
                if positive(cap):
                    caps[ticker] = round(cap)
    if not changes:
        raise ValueError("No valid US daily changes")
    result = {'asOf': day.isoformat(), 'changes': changes}
    if caps:
        result['caps'] = caps
    return result
