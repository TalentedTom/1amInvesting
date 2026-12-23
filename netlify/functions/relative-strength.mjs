// Accept only a precomputed, public USD price-relative dataset from site configuration.
// No request parameters, upstream headers or unvalidated fields are forwarded.
import { isIP } from 'node:net';

const dailySource = 'https://raw.githubusercontent.com/TalentedTom/1amInvesting/refs/heads/live-strength/strength.json';
const maxBytes = 2 * 1024 * 1024;
const dayMs = 86400000;
const calendar = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23'
});

function check(ok) {
    if (!ok) throw new Error('Invalid strength feed');
}

function sourceUrl(value) {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, '');
    check(url.protocol === 'https:' && !url.username && !url.password && !url.hash);
    check(host.includes('.') && !isIP(host) && !host.includes(':') &&
        !/(^|\.)(localhost|local|internal)$/.test(host) &&
        !/(^|\.)(yahoo|yimg|yahooapis|tradingview|tradingview-data|tradingview-widget)\./.test(host));
    return url;
}

async function readFeed(url) {
    // The fetch signal remains active through body consumption, including slow chunks.
    const response = await fetch(url, {
        headers: {Accept: 'application/json'}, credentials: 'omit', redirect: 'error',
        cache: 'no-store', signal: AbortSignal.timeout(6000)
    });
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    // GitHub serves this JSON as plain text. Keep custom sources JSON-only.
    check(response.status === 200 && !response.redirected && response.body &&
        (type === 'application/json' || (url.href === dailySource && type === 'text/plain')));
    check(Number(response.headers.get('content-length')) <= maxBytes);
    const decoder = new TextDecoder('utf-8', {fatal: true});
    let text = '', bytes = 0;
    for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        check(bytes <= maxBytes);
        text += decoder.decode(chunk, {stream: true});
    }
    return JSON.parse(text + decoder.decode());
}

function sessionDay(value) {
    check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value));
    const date = new Date(value + 'T00:00:00Z');
    check(date.toISOString().slice(0, 10) === value && date.getUTCDay() % 6 !== 0);
    return date.getTime() / dayMs;
}

function checkDates({asOf, weekStart, monthStart}) {
    const now = Object.fromEntries(calendar.formatToParts(Date.now()).map(p => [p.type, p.value]));
    const today = Date.UTC(+now.year, +now.month - 1, +now.day) / dayMs;
    const end = sessionDay(asOf);
    check(end <= today && today - end <= 4 && (end < today || +now.hour >= 19));
    // The producer resolves QQQ exchange holidays. Bound plausible weekday spans here.
    for (const [date, sessions] of [[weekStart, 5], [monthStart, 21]]) {
        const start = sessionDay(date);
        check(start < end && end - start <= 36);
        let weekdays = 0;
        for (let d = start + 1; d <= end; d++) {
            if (new Date(d * dayMs).getUTCDay() % 6 !== 0) weekdays++;
        }
        check(weekdays >= sessions && weekdays <= (sessions === 5 ? 7 : 25));
    }
}

function fields(obj, names) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
        Object.keys(obj).length === names.length && names.every(key => Object.hasOwn(obj, key)));
}

const score = n => n === null || (Number.isFinite(n) && n > -100);

function sanitize(feed) {
    fields(feed, ['version', 'benchmark', 'currency', 'asOf', 'weekStart', 'monthStart', 'rows']);
    const {version, benchmark, currency, asOf, weekStart, monthStart} = feed;
    check(version === 1 && benchmark === 'QQQ' && currency === 'USD');
    checkDates(feed);
    check(Array.isArray(feed.rows) && feed.rows.length > 0 && feed.rows.length <= 20000);
    const tickers = new Set();
    const rows = feed.rows.map(row => {
        fields(row, ['ticker', 'week', 'month']);
        const {ticker, week, month} = row;
        check(typeof ticker === 'string' && /^[A-Z0-9][A-Z0-9.-]{0,23}$/.test(ticker) && !tickers.has(ticker));
        check(score(week) && score(month) && (week !== null || month !== null));
        tickers.add(ticker);
        return {ticker, week, month};
    });
    return {version, benchmark, currency, asOf, weekStart, monthStart, rows};
}

const empty = status => new Response(null, {status, headers: {'Cache-Control': 'no-store'}});

export default async function relativeStrength(request) {
    if (request.method !== 'GET') return empty(405);
    if (new URL(request.url).search) return empty(400);
    const source = process.env.RS_PUBLIC_FEED_URL?.trim() || dailySource;
    if (source === 'disabled') return empty(204);
    try {
        const data = sanitize(await readFeed(sourceUrl(source)));
        return Response.json(data, {headers: {
            'Cache-Control': 'no-cache', 'Netlify-CDN-Cache-Control': 'public, max-age=60',
            'X-Content-Type-Options': 'nosniff'
        }});
    } catch {
        return empty(502);
    }
}
