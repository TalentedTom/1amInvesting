// Daily prices, signals and weighted targets share one scan. The model-only view uses public forecasts.
window.MarketOpportunities = (() => {
    'use strict';
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
    const base = local ? '/opportunities/' :
        'https://raw.githubusercontent.com/TalentedTom/1amInvesting/refs/heads/market-opportunities/';
    const focus = ['Oversold', 'Early exit', 'Rebound', 'Rich extension', 'Short review'];
    const groups = ['Current quarter', 'Active horizon', 'One per issuer', 'US listings', 'Mega caps'];
    const venue = /^[A-Z0-9.-]+:[A-Z0-9.-]+$/;
    const session = /^\d{4}-\d\d-\d\d$/;
    const quarterPattern = /^Q[1-4] \d{4}$/;
    const number = Number.isFinite;

    function valid(d) {
        if (!d || d.version !== 1 || (d.preview && !local) || !session.test(d.date) || !session.test(d.usClose) ||
            !quarterPattern.test(d.active) || !quarterPattern.test(d.near) || !number(Date.parse(d.run)) ||
            d.usClose > d.date || !d.market?.enough || !d.stocks?.length || !d.mega?.length || !d.thresholds)
        return false;
        const {
            market: m
        } = d;
        const current = m.groups?.[groups[0]];
        if (!current || !m.possible || current.n < .85 * m.possible || d.mega.length !== m.mega_n || m.etfs !== 3)
            return false;
        return groups.every(key => ['n', 'long', 'short', 'bounce', 'roll'].every(k => Number.isInteger(m.groups[key]
                ?.[k]))) && [m.up, m.above, d.thresholds.near, d.thresholds.short, d.thresholds.long].every(number) &&
            [...d.mega, 'SPY', 'QQQ', 'IWM'].every(k => /^[A-Z]{1,8}$/.test(k) && number(d.indices?.[k]?.[0]) &&
                typeof d.indices[k][1] === 'boolean') &&
            d.stocks.every(x => /^[A-Z0-9.-]+$/.test(x.ticker) && venue.test(x.tv) && /^[A-Z]{3}$/.test(x.unit) &&
                session.test(x.date) && x.date <= d.date && x.close > 0 && [x.close, x.ema, x.fast, x.signed, x.depth]
                .every(number) &&
                (!x.touch || (session.test(x.touch.date) && Number.isInteger(x.touch.age) && number(x.touch.price) &&
                    number(x.touch.close))) &&
                (!x.moveDate || session.test(x.moveDate)));
    }
    const chartFeed = '/.netlify/functions/tradingview-charts';
    function snapshotLinks(feed) {
        const batch = Date.parse(feed?.date);
        if (feed?.version !== 1 || !Array.isArray(feed.charts) || !feed.charts.length ||
            feed.charts.length > 2000 || !session.test(feed.date) || !Number.isFinite(batch) ||
            batch > Date.now() || Date.now() - batch > 8 * 86400000) throw Error('Invalid chart batch');
        const links = new Map();
        const calendar = new Intl.DateTimeFormat('en-CA', {
            timeZone:'America/Toronto', year:'numeric', month:'2-digit', day:'2-digit'
        });
        for (const {ticker, at, hash} of feed.charts) {
            if (typeof ticker !== 'string' || !/^[A-Z0-9.-]{1,24}$/.test(ticker) || links.has(ticker) ||
                typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash) ||
                !Number.isSafeInteger(at) || calendar.format(at) !== feed.date) throw Error('Invalid chart');
            links.set(ticker, {at, image:chartFeed + '?image=' + hash});
        }
        return links;
    }

    async function read(path, origin = base) {
        const r = await fetch(origin + path, {
            cache: 'no-store',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            signal: AbortSignal.timeout(14000)
        });
        if (!r.ok) throw Error('Unavailable');
        return r.json();
    }

    function create(host, site) {
        const root = host.attachShadow({
            mode: 'open'
        });
        root.innerHTML =
            '<link rel="stylesheet" href="market-opportunities.css"><div id="app"></div><dialog id="modal" aria-labelledby="dialogTitle"></dialog>';
        const $ = id => root.getElementById(id),
            all = sel => Array.from(root.querySelectorAll(sel));
        let selected, data, options, sections = [], stocks = [],
            saved, zh = false,
            dark = false,
            period = 3,
            scenario = 0;
        let wanted = site.ticker,
            filter = 'focus',
            expanded = false,
            sortBy = '',
            ascending = false,
            pending = false,
            failed = false;
        let chartList = [],
            lastRefresh = 0,
            signature = '',
            active = false,
            dialogType = '';
        const chartsByTicker = new Map(),
            inFlight = new Set(),
            failedCharts = new Set();
        if (!wanted && site.ticker !== '' && !new URL(location.href).searchParams.has('side')) try {
            wanted = localStorage.getItem('marketSelection_v1')
        } catch {}
        const layers = {
                price: true,
                fair: true,
                ema: true,
                cold: true,
                hot: true
            },
            factors = [1, 1.25, 1.5];
        const paths = {
            peers: 'M3 4h7v7H3zM14 4h7v7h-7zM6.5 11v5h11v-5M12 16v5',
            bars: 'M4 19V9m5 10V4m6 15v-7m5 7V7',
            date: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18',
            down: 'm6 9 6 6 6-6',
            right: 'm9 6 6 6-6 6',
            arrow: 'M4 12h16m-6-6 6 6-6 6',
            star: 'm12 2 3.1 6.45 7.04 1.04-5.1 4.97 1.2 7-6.24-3.32-6.25 3.32 1.19-7-5.06-4.97L8.9 8.45Z',
            trend: 'm3 17 6-6 4 4 8-9m-6 0h6v6',
            rise: 'M5 18 18 5M7 5h11v11',
            fall: 'M5 5l13 13M7 18h11V7',
            close: 'M6 6l12 12M6 18 18 6',
            expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
            target: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-4 4V3m0 4h4',
            sort: 'M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4',
            mark: 'M3 17h4l4-8 3 5 3-5h4',
            rebound: 'm3 8 6 10L21 5m-7 0h7v7',
            back: 'm8 5-5 7 5 7m-5-7h18',
            info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4'
        };
        const icon = k => '<svg aria-hidden="true" viewBox="0 0 24 24" class="ii"><path d="' + paths[k] + '"/></svg>';
        const t = (a, b) => zh ? b : a;
        const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;');
        const tag = (act, key, txt, cls = '', attr = '') => '<button type="button" data-act="' + act +
            '" data-key="' + esc(key) + '" class="' + cls + '" ' + attr + '>' + txt + '</button>';
        const pressed = v => 'aria-pressed="' + Boolean(v) + '"';
        const label = s => 'title="' + esc(s) + '" aria-label="' + esc(s) + '"';
        const sb = (act, key, svg, title, cls = '', att = '') => tag(act, key, icon(svg), 'sq ' + cls, label(title) +
            ' ' + att);
        const usd = {
            USD: '$',
            CAD: 'C$',
            AUD: 'A$',
            HKD: 'HK$',
            CNY: '¥',
            TWD: 'NT$',
            JPY: '¥',
            KRW: '₩',
            EUR: '€',
            GBX: '',
            CHF: 'CHF ',
            SEK: ''
        };
        const money = (v, x = selected) => !(v > 0) ? '—' : (usd[x.unit] ?? '') + fmt(v, x) + (x.unit === 'GBX' ?
            'p' : x.unit === 'SEK' ? ' kr' : '');

        function fmt(v, x = selected) {
            if (!Number.isFinite(v)) return '—';
            let n = ['KRW', 'JPY'].includes(x.unit) && v > 100 ? 0 : v < 1 ? 3 : 2;
            return v.toLocaleString('en-US', {
                minimumFractionDigits: n,
                maximumFractionDigits: n
            })
        }
        const pct = (v, n = 1) => !Number.isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(
            n) + '%';
        const tone = v => v > 0 ? 'positive' : v < 0 ? 'negative' : '';
        const metric = (v, d = 1) => '<b class="' + tone(v) + '">' + pct(v, d) + '</b>';
        const date = (s, year = false) => zh ? ((year ? s.slice(0, 4) + '年' : '') + (+s.slice(5, 7)) + '月' + (+s
            .slice(-2)) + '日') : new Date(s + 'T12:00:00Z').toLocaleDateString(t('en-US', 'zh-CN'), {
            year: year ? 'numeric' : undefined,
            month: zh ? 'numeric' : 'short',
            day: 'numeric',
            timeZone: 'UTC'
        });
        const factor = () => factors[scenario],
            fv = x => x.fair > 0 ? x.fair * factor() : null,
            far = x => x.target > 0 ? x.target * factor() : null;
        const rel = (x, value = fv(x)) => value > 0 ? 100 * (value / x.close - 1) : null;

        const name = x => esc(x.name);
        const quarter = q => zh ? window.Mandarin.quarter(q) : q;
        const fairTitle = () => quarter(data.near) + t(' fair value', '公允价值');
        const targetTitle = () => quarter(data.active) + t(' target', '目标价');
        const multiple = n => (n < 0 ? '−' : '') + Math.abs(n).toFixed(2) + '×';
        const logo = (x, sm = false) => '<span aria-hidden="true" class="logo' + (sm ? ' sm' : '') + '">' + (x.pic ?
            '<img alt=""' + (sm ? ' loading="lazy" decoding="async" fetchpriority="low"' : '') +
            ' src="' + esc(x.pic) + '">' : esc(x.ticker.slice(0, 2))) + '</span>';
        const star = x => sb('save', x.ticker, 'star', site.starAction(x.ticker) + ' · ' + x.ticker,
            options.portfolioStars.has(x.ticker) ? 'star holding' : 'star', pressed(saved.has(x.ticker)));
        const ticker = x => esc(x.ticker);

        function signal(x) {
            const defs = {
                'Rebound': ['rebound', t('Oversold rebound', '超卖反弹')],
                'Blue exit': ['rise', t('Early exit', '刚脱离超卖区')],
                'Oversold': ['down', t('Oversold', '超卖')],
                'Overbought': ['trend', t('Overbought', '超买')],
                'Upper exit': ['fall', t('Upper exit', '脱离超买区')],
                'Rollover': ['fall', t('Rollover', '冲高回落')],
                'Neutral': ['mark', t('Neutral', '中性')]
            };
            const [ic, word] = defs[x.state] || defs.Neutral;
            return '<span class="sign ' + (x.state === 'Neutral' ? 'neutral' : ['Overbought', 'Upper exit',
                'Rollover'].includes(x.state) ? 'hot' : '') + '">' + icon(ic) + word + '</span>'
        }
        const marketText = {
            'Mixed breadth': '市场分化',
            'Coverage incomplete': '数据覆盖不足',
            'Broad oversold value': '市场普遍超卖且估值偏低',
            'Broad overbought premium': '市场普遍超买且估值偏高',
            'Mega caps oversold': '超大盘股超卖',
            'Mega caps overbought': '超大盘股超买',
            'Broad tech rollover': '科技股普遍冲高回落',
            'Broad tech recovery': '科技股普遍反弹',
            'Mixed trend': '市场趋势分化',
            'Hold directional rankings for data review': '数据待核实，暂缓方向性排名',
            'Stretched and weakening. Flag all longs for review': '涨幅过大且趋势转弱，所有做多信号均需复核',
            'Weak tape. Treat longs as watch-only': '市场偏弱，做多信号仅供观察',
            'Stretched upside. Review long exposure and wait for weakness': '涨幅过大，请复核多头敞口并等待转弱信号',
            'Firm tape. Treat shorts as watch-only': '市场偏强，做空信号仅供观察',
            'Stretched downside. Look for recovery confirmation': '跌幅过大，等待反弹确认'
        };

        function meta() {
            const fmt = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', {
                timeZone: 'America/Toronto',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23'
            });
            const old = failed || Date.now() - Date.parse(data.run) > 3 * 86400000;
            return '<div class="row meta" data-scan="' + esc(data.run) + '" data-close="' + data.usClose + '">' +
                icon('date') + '<time>' + t('US close · ', '美股收盘 · ') + date(data.usClose, true) +
                '</time><i class="sep"></i>' + data.stocks.length + t(' listings', ' 只股票') +
                (data.preview ? '<span class="preview">' + t('Local preview', '本地预览') + '</span>' : '') +
                '<span class="scantime">' + t('Scanned ', '扫描时间 ') + fmt.format(new Date(data.run)) + t(' Toronto',
                    '（多伦多）') + '</span>' +
                (old ? '<span class="risk">' + t('Showing the last available scan', '显示上次可用的扫描结果') + '</span>' : '') +
                (failed ? tag('retry', '', t('Retry', '重试'), 'retry') : '') + '</div>'
        }

        function breadth() {
            const m = data.market,
                current = m.groups[groups[0]];
            const {
                n,
                long: cold,
                short: hot
            } = current, mega = m.up;
            const b = (cap, count, total, c = '') => '<span><small>' + cap + '</small><b class="' + c + '">' + count +
                ' / ' + total + '</b></span>';
            const items = '<span><i class="tagicon">' + icon('bars') + '</i>' + esc(t(m.label, marketText[m.label] ||
                '市场概况')) + '</span>' + b(t('Oversold & below fair value', '超卖且低于公允价值'), cold, n, 'blue') + b(t(
                'Overbought & above fair value', '超买且高于公允价值'), hot, n, 'warm') + b(t('Mega caps above EMA 9',
                '站上9日均线的科技巨头'), mega, m.mega_n) + icon('down');
            const symbols = ['SPY', 'QQQ', 'IWM', ...data.mega];

            const labels = [quarter(data.near), quarter(data.active), t('One per issuer', '每家公司一次'), t('US listings',
                '美国上市'), t('Mega caps', '超大盘股')];
            const heads = [t('Base scenario', '基准情景'), t('Eligible', '符合条件'), t('Oversold + below fair', '超卖且低估'), t(
                'Overbought + above fair', '超买且高估'), t('Rebounds', '反弹'), t('Rollovers', '冲高回落')];
            const table = '<div class="scroller"><table><thead><tr>' + heads.map(h => '<th scope="col">' + h +
                '</th>').join('') + '</tr></thead><tbody>' + groups.map((key, i) => {
                const g = m.groups[key];
                return '<tr><td>' + labels[i] + '</td><td>' + g.n + '</td>' + ['long', 'short', 'bounce',
                    'roll'
                ].map(k => '<td>' + g[k] + '<span>' + (g.n ? (100 * g[k] / g.n).toFixed(1) + '%' : '—') +
                    '</span></td>').join('') + '</tr>';
            }).join('') + '</tbody></table></div>';
            const notes = t(mega + ' of ' + m.mega_n + ' mega caps and ' + m.above + ' of ' + m.etfs +
                ' ETFs closed above their 9-day EMA. ' + n + ' of ' + m.possible +
                ' listings have a current fair value.', m.mega_n + ' 只超大盘股中有 ' + mega + ' 只、' + m.etfs +
                ' 只 ETF 中有 ' + m.above + ' 只收于9日指数均线上方。' + m.possible + ' 只股票中有 ' + n + ' 只具备当季公允价值。');
            const trend = symbols.map(k => {
                const [change, up] = data.indices[k];
                return '<span><b>' + esc(k) + '</b>' + metric(change, 2) + '<small class="trend">' + (up ? t(
                    'Above', '高于') : t('At/below', '不高于')) + ' EMA9</small></span>'
            }).join('');
            return '<section class="panel market">' + tag('breadth', '', items, 'marketline', 'aria-expanded="' +
                    expanded + '" aria-controls="breadth"') + '<div class="breadth" id="breadth" ' + (expanded ? '' :
                    'hidden') + '><p>' + notes + ' <b>' + esc(t(m.guard, marketText[m.guard] || '')) + '</b></p>' +
                table + '<div class="quotes">' + trend + '</div></div></section>';
        }

        function company(x) {
            return logo(x) + '<div class="grow"><div class="row" style="gap:5px"><h2 class="titleName" title="' +
                name(x) + '">' + name(x) + '</h2>' + star(x) + '</div><div class="symbol">' + ticker(x) + ' · ' + esc(
                    x.tv.split(':')[0]) + '</div></div>' + ('<div class="quote"><strong>' + money(x.close, x) +
                    '</strong> <small>' + x.unit + '</small>' + metric(x.change, 2) + '</div>')
        }

        function modes() {
            return '<div class="picker scenario" role="group" aria-label="' + t('Valuation scenario', '估值情景') + '">' +
                [t('Base', '基准'), t('Bull', '乐观'), t('Bull+', '更乐观')].map((v, i) => tag('scenario', i, v, '', pressed(
                    i === scenario) + ' ' + label(t('Target multiplier ', '目标价系数 ') + factors[i] + '×'))).join('') +
                '</div>'
        }

        function explanation(x) {
            const a = x.touch,
                day = date(x.date);
            const ema = (price, k) => t((x.close > price ? 'above' : x.close === price ? 'at' : 'below') + ' the ' +
                k + '-day EMA', (x.close > price ? '高于' : x.close === price ? '等于' : '低于') + k + '日指数均线');
            const how = t('The ' + day + ' close was ' + ema(x.fast, 9) + ' and ' + ema(x.ema, 50) + '.', day +
                '收盘价' + ema(x.fast, 9) + '，' + ema(x.ema, 50) + '。');
            if (!a) return how;
            const side = a.side === 'high',
                at = '<b>' + money(a.price, x) + '</b>',
                close = money(a.close, x);
            const first = t('On ' + date(a.date) + ', ' + ticker(x) + ' touched the ' + (side ? 'overbought' :
                'oversold') + ' band at ' + at + ' and closed at ' + close + '.', date(a.date) + (side ?
                '最高价' : '最低价') + at + '触及' + (side ? '超买' : '超卖') + '区，当日收于' + close + '。');
            if (!a.age) return first + t(' ', '') + how;
            const age = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][a.age] ||
                String(a.age);
            return first + t(' ' + age[0].toUpperCase() + age.slice(1) + (a.age === 1 ? ' session' : ' sessions') +
                ' later, on ' + day + ', it closed ' + ema(x.fast, 9) + ' and ' + ema(x.ema, 50) + '.', a.age +
                ' 个交易日后，' + how)
        }

        function movement(x) {
            if (x.move == null || !x.moveDate) return row(t('9-day EMA', '9日指数均线'), money(x.fast, x));
            const d = date(x.moveDate);
            return row(x.touch.side === 'low' ? t('Rebound from ' + d + ' low', '自' + d + '低点反弹') : t('Change from ' +
                d + ' high', '自' + d + '高点变化'), metric(x.move));
        }

        function row(key, val) {
            return '<div class="spread"><span class="dim">' + key + '</span><b>' + val + '</b></div>'
        }

        function insight(x) {
            const gap = rel(x),
                end = far(x),
                s = gap != null ? '<span class="chip ' + tone(gap) + '">' + icon(gap >= 0 ? 'rise' : 'fall') + pct(
                    gap) + '</span>' : '';
            return '<aside class="panel insight"><h2>' + icon('target') + t('ASTRA valuation', 'ASTRA 估值') + '</h2>' +
                modes() + '<div><div class="dim">' + fairTitle() + '</div><div class="bigval"><strong>' + money(fv(x),
                    x) + '</strong>' + s + '</div><div class="spread subval"><span class="dim">' + targetTitle() +
                '</span><div class="row"><b>' + money(end, x) + '</b><em class="' + tone(rel(x, end)) + '">' + pct(
                    rel(x, end)) + '</em></div></div></div><div class="signal">' + signal(x) + '<p>' + explanation(
                x) + '</p><div class="metrics">' + movement(x) + row(t('50-day EMA', '50日指数均线'), money(x.ema, x)) +
                row('<span ' + label(t('Average daily range over the last 14 sessions', '近14个交易日的平均日内振幅')) + '>' + t(
                    'ADR multiple', 'ADR 倍数') + '</span>', multiple(x.signed)) + row(t('Mirrored depth', '镜像深度'),
                    multiple(x.depth)) + '</div></div>' + tag('notes', '', t('How to read this setup', '如何解读当前信号') +
                    icon('arrow'), 'footbtn') + '</aside>'
        }

        function keys() {
            return [
                ['price', t('Close', '收盘价')],
                ['fair', t('Fair value', '公允价值')],
                ['ema', t('50-day EMA', '50日均线')],
                ['cold', t('Oversold', '超卖区')],
                ['hot', t('Overbought', '超买区')]
            ]
        }

        function chartBody(x, large = false) {
            const periods = [1, 3, 6, 12].map(n => tag('period', n, zh ? (n === 12 ? '近1年' : n === 6 ? '近半年' : '近' +
                n + '月') : (n === 12 ? '1Y' : n + 'M'), 'mini', pressed(n === period))).join('');

            const link = document.createElement('a');
            link.className = 'tv';
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.href = 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(x.tv);
            link.innerHTML = icon('rise') + 'TradingView';
            site.tvPartner?.tag(link, 'DailyTradeIdeas');
            const tv = link.outerHTML;
            const notice = site.tvPartner
                ? '<div class="tv-partner-note">' + esc(site.tvPartner.disclosure()) + '</div>' : '';
            return '<div class="chartTools spread"><div class="row ranges">' + periods +
                '</div><div class="row right">' + tv + (!large ? '<i class="sep"></i>' + sb('expand', '', 'expand', t(
                    'Expand chart', '放大图表')) : '') +
                '</div></div>' + notice + '<div class="frame"><div class="plot" role="img" aria-label="' + ticker(x) + ' ' + t(
                    'Daily closing prices and ADR bands. Use the left and right arrow keys to explore.',
                    '每日收盘价与 ADR 区间。使用左右方向键查看历史数据。') +
                '" tabindex="0"></div><div class="pop" aria-live="polite"></div></div><div class="row legends">' +
                keys().map(([k, v]) => tag('layer', k, '<i class="key ' + k + '"></i>' + v, '', pressed(layers[k]) + (
                    k === 'fair' && !fv(x) ? ' disabled' : ''))).join('') + '</div>'
        }

        function spotlight(x) {
            return '<section class="focus" id="spotlight"><div class="panel chartPanel">' +
                stockNav() + '<div class="row charthead">' +
                company(x) + '</div>' + similarButton(x) + '<div class="closeline"><span>' + esc(x.description) + '</span><time>' + t(
                    'Close · ', '收盘 · ') + date(x.date, true) + '</time></div><div class="spread phoneSignal">' +
                signal(x) + '<div class="row"><span class="dim">' + t('Fair value', '公允价值') + '</span><b>' + money(fv(
                    x), x) + '</b>' + metric(rel(x)) + '</div></div>' + withSnapshot(x, chartBody(x), t('Price & ADR','股价与 ADR')) + '</div>' + insight(x) +
                '</section>'
        }

        // Only request a series after the listing becomes the active chart. Pin the
        // date and final price to the summary so a partial cache refresh cannot mix scans.
        async function loadChart(x) {
            const key = x.ticker,
                source = data;
            if (inFlight.has(key) || failedCharts.has(key) || chartsByTicker.has(key)) return;
            inFlight.add(key);
            try {
                const bars = await read('charts/' + source.date + '/' + encodeURIComponent(key) + '.json');
                const last = bars.at(-1);
                if (bars.length < 2 || bars.length > 254 || last[0] !== x.date || Math.abs(last[3] - x.close) >
                    1e-5 ||
                    !bars.every((a, i) => a.length === 7 && session.test(a[0]) && (!i || bars[i - 1][0] < a[0]) &&
                        a.slice(3).every(number) && a[3] > 0 && a[4] > 0 && a[5] >= 0)) throw Error(
                    'Inconsistent chart');
                if (source === data) chartsByTicker.set(key, bars);
            } catch {
                if (source === data) failedCharts.add(key)
            } finally {
                if (source === data) {
                    inFlight.delete(key);
                    if (active && selected?.ticker === key) charts();
                }
            }
        }
        // The chart geometry follows the scanner's mirrored cloud. State, touch,
        // EMA, daily ranges and valuation inputs are supplied by the morning scan.
        function paint(el) {
            const x = selected,
                w = Math.round(el.clientWidth),
                h = Math.round(el.clientHeight);
            if (!active || !x || !w || !h || !el.isConnected) return;
            const series = chartsByTicker.get(x.ticker);
            el.nextElementSibling.classList.remove('on');
            if (!series) {
                const problem = failedCharts.has(x.ticker);
                el.className = 'plot ' + (problem ? 'failed' : 'loading');
                el.innerHTML = problem ? t('Chart unavailable for this close.', '本次收盘暂无图表。') + tag('reload', '', t(
                    'Retry chart', '重新加载图表')) : t('Loading chart…', '正在加载图表…');
                loadChart(x);
                return;
            }
            el.className = 'plot';
            el._size = w + 'x' + h;
            const small = w < 500,
                right = w - (small ? 53 : 70),
                top = 18,
                bot = h - 30,
                left = 7,
                span = right - left,
                hh = bot - top;
            const d0 = new Date(x.date + 'T00:00:00Z');
            d0.setUTCMonth(d0.getUTCMonth() - period);
            const cutoff = d0.toISOString().slice(0, 10),
                b = series.slice(Math.max(0, Math.min(series.length - 2, series.findIndex(r => r[0] >= cutoff)))),
                n = b.length;
            const cx = i => left + span * i / (n - 1),
                range = (a, i, side) => {
                    let m = a[4],
                        u = (m + Math.sqrt(m * m + 4 * i * m * a[5])) / 2,
                        down = 2 * m - u;
                    return side === 'hot' ? u : down > 0 && down >= a[6] ? down : null
                };
            let lo = Infinity,
                hi = -Infinity;

            function accept(v) {
                if (v > 0) {
                    lo = Math.min(lo, v);
                    hi = Math.max(hi, v)
                }
            }
            b.forEach(a => {
                accept(a[3]);
                accept(a[2]);
                accept(a[1]);
                if (layers.ema) accept(a[4]);
                for (let side of ['cold', 'hot'])
                    if (layers[side])
                        for (let k = 7; k <= 13; k++) accept(range(a, k, side))
            });
            if (x.touch) accept(x.touch.price);
            const fair = layers.fair && fv(x);
            if (fair) accept(fair);
            const pad = Math.max((hi - lo) * .07, hi * .006);
            lo = Math.max(0, lo - pad);
            hi += pad;
            const cy = p => bot - (p - lo) / (hi - lo) * hh;
            const pos = (x, y) => x.toFixed(2) + ',' + y.toFixed(2);
            const path = (d, stroke, sw, fill = "none", more = '') => '<path d="' + d + '" fill="' + fill +
                '" stroke="' + stroke + '" stroke-width="' + sw +
                '" stroke-linecap="round" stroke-linejoin="round" ' + more + '/>';
            const line = (x1, y1, x2, y2, c, sw = 1, dash = '') => path('M' + pos(x1, y1) + 'L' + pos(x2, y2), c, sw,
                'none', dash ? 'stroke-dasharray="' + dash + '"' : '');
            const text = (x, y, v, c = 'var(--faint)', sz = 11, anchor = 'start', wt = dark ? 450 : 560) =>
                '<text x="' + x + '" y="' + y + '" font-size="' + sz + '" font-weight="' + wt + '" fill="' + c +
                '" text-anchor="' + anchor + '">' + esc(v) + '</text>';
            const circle = (a, p, r, c, s = 'none', sw = 0) => '<circle cx="' + a + '" cy="' + p + '" r="' + r +
                '" fill="' + c + '" stroke="' + s + '" stroke-width="' + sw + '"/>';
            const rect = (x, y, w, h, c, r) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
                '" fill="' + c + '" rx="' + r + '"/>';
            let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">';
            const fvY = fair ? cy(fair) : -1000,
                closeY = cy(x.close);
            let amount = (hi - lo) / (hh / 54),
                base = 10 ** Math.floor(Math.log10(amount)),
                step = base * ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(a => a >= amount / base) || 10);
            const axv = v => (v > 9999 ? (v / 1000).toFixed(1) + 'k' : Number(v.toFixed(step >= 1 ? 1 : step >= .1 ?
                2 : 3)).toLocaleString('en-US', {
                maximumFractionDigits: 3
            }));
            for (let p = Math.ceil(lo / step) * step; p < hi; p += step) {
                let y = cy(p);
                svg += line(left, y, right, y, 'var(--grid)', 1, '3 4');
                if ((!layers.price || Math.abs(y - closeY) > 19) && (!fair || Math.abs(y - fvY) > 18)) svg += text(
                    right + 10, y + 4, axv(p), 'var(--muted)', small ? 10.3 : 11.7);
            }
            const tickgap = small ? 72 : 99,
                count = Math.max(2, Math.floor(span / tickgap) + 1);
            for (let j = 0; j < count; j++) {
                let i = Math.round((n - 1) * j / (count - 1)),
                    a = cx(i);
                if (j && j !== count - 1) svg += line(a, top, a, bot, 'var(--grid)', .8, '3 5');
                svg += text(a, h - 7, date(b[i][0]), 'var(--muted)', small ? 10.3 : 11.7, j === 0 ? 'start' :
                    'middle');
            }

            function stroke(get, c, sw, extras = '') {
                let p = '',
                    lift = true;
                b.forEach((bar, i) => {
                    let v = get(bar);
                    if (v == null) {
                        lift = true;
                        return
                    }
                    p += (lift ? 'M' : 'L') + pos(cx(i), cy(v));
                    lift = false
                });
                if (p) svg += path(p, c, sw, 'none', extras);
            }
            for (let side of ['hot', 'cold']) {
                if (!layers[side]) continue;
                let hot = side === 'hot';
                let colors = hot ? ['#ffbb62', '#ffa252', '#fa8651', '#fa7151', '#ef5954', '#e54451'] : ['#75cdfc',
                    '#50b5ff', '#409afe', '#307ff6', '#3e67ed', '#4855dc'
                ];
                if (!dark) colors = hot ? ['#ffb11a', '#ff8b17', '#ff671a', '#ff4524', '#f42b32', '#e0163d'] : [
                    '#41c4ff', '#18aaff', '#158bff', '#116bff', '#2148f2', '#392ad8'
                ];
                const contours = hot ? ['#a84d00', '#c65d00', '#c04405', '#be310c', '#b72018', '#b71727', '#a80b2b'] :
                    ['#0068a0', '#006cc9', '#0058cc', '#0048c2', '#193ac9', '#2926b7', '#2616a7'];
                for (let k = 7; k < 13; k++) {
                    let up = [],
                        dn = [];

                    function shade() {
                        if (up.length > 1) svg += path('M' + up.concat(dn.reverse()).join('L') + 'Z', 'none', 0,
                            colors[k - 7], 'opacity="' + (dark ? .28 : .54) + '"');
                        up = [];
                        dn = []
                    }
                    b.forEach((bar, i) => {
                        let v = range(bar, k, side),
                            v2 = range(bar, k + 1, side);
                        if (v == null || v2 == null) {
                            shade();
                            return
                        }
                        up.push(pos(cx(i), cy(v)));
                        dn.push(pos(cx(i), cy(v2)))
                    });
                    shade()
                }
                for (let k = 7; k <= 13; k++) {
                    let edge = k === 7 || k === 13;
                    if (!dark) stroke(bar => range(bar, k, side), contours[k - 7], edge ? 2.05 : .95, edge ? '' :
                        'stroke-dasharray="4 4" opacity=".84"');
                    else stroke(bar => range(bar, k, side), k === 7 ? (hot ? '#ee8929' : '#269ef3') : colors[k - 8],
                        edge ? 1.55 : .7, edge ? 'opacity=".93"' : 'stroke-dasharray="3 4" opacity=".7"')
                }
            }
            if (layers.ema) stroke(a => a[4], 'var(--ema)', dark ? 1.6 : 2.2, dark ? 'opacity=".92"' : '');
            if (fair) {
                if (!dark) svg += line(left, fvY, right, fvY, 'white', 4.2, '7 5');
                svg += line(left, fvY, right, fvY, 'var(--fv)', dark ? 1.65 : 2.35, dark ? '6 5' : '7 5')
            }
            if (layers.price) {
                stroke(a => a[3], 'var(--card)', dark ? 4.6 : 5.7, dark ? 'opacity=".73"' : '');
                stroke(a => a[3], 'var(--price)', dark ? 2.65 : 3.1);
                svg += circle(right, closeY, 4.6, 'var(--price)', 'var(--card)', 1.6)
            }

            function axisTag(v, y, c) {
                let value = fmt(v, x),
                    sz = small ? 10.5 : 11.6;
                if (value.length > (small ? 6 : 9)) sz = 9;
                if (value.length > 9) value = axv(v);
                return rect(right + 5, y - 10.8, w - right - 6, 21.6, c, 5) + text((w + right + 4) / 2, y + 4, value,
                    'white', sz, 'middle', 650)
            }
            if (layers.price) svg += axisTag(x.close, closeY, dark ? '#193b64' : '#0b1a30');
            if (fair) {
                let tagY = fvY;
                if (layers.price && Math.abs(tagY - closeY) < 24) tagY = closeY + (fvY < closeY ? -24 : 24);
                tagY = Math.min(bot, Math.max(12, tagY));
                if (tagY !== fvY) svg += line(right, fvY, right + 6, tagY, 'var(--fv)', 1.25);
                svg += axisTag(fair, tagY, dark ? '#087e75' : '#00634d');
                let cap = t('Fair value', '公允价值'),
                    cw = dark ? (zh ? 57 : 65) : (zh ? 61 : 72);
                let ly = fvY - 6;
                if (ly < 19) ly = fvY + 16;
                svg += rect(left, ly - 13, cw, 17, 'var(--card)', 4) + text(left + 4, ly, cap, 'var(--fv)', dark ?
                    11 : 12, 'start', 650)
            }
            const touch = x.touch,
                upper = touch?.side === 'high';
            const a = touch ? b.findIndex(p => p[0] === touch.date) : -1;
            if (a >= 0 && layers[upper ? 'hot' : 'cold']) {
                const px = cx(a),
                    py = cy(touch.price),
                    cap = (upper ? t('Upper touch', '触及超买区') : t('Cloud touch', '触及超卖区')) + ' · ' + money(touch.price,
                        x);
                const len = Math.min(right - left - 12, (zh ? 78 : 85) + money(touch.price, x).length * 6.5);
                const color = upper ? 'var(--red)' : 'var(--blue)';
                let y = py + (upper ? -27 : 27);
                if (Math.abs(y - fvY) < 15) y = py + (upper ? 27 : -27);
                y = Math.max(top, Math.min(bot - 4, y));
                const end = Math.max(len + left, Math.min(px - 17, right - 10));
                svg += line(px, cy(b[a][3]), px, py, color, 1.2, '3 3') + circle(px, py, 4, color, 'var(--card)',
                1.6);
                svg += path('M' + pos(px, py) + 'L' + pos(end, y), color, dark ? 1.15 : 1.7);
                svg += rect(end - len, y - 11, len, 22, upper ? (dark ? '#632610' : '#a5340b') : (dark ? '#17365e' :
                    '#143f96'), 5) + text(end - len / 2, y + 3.8, cap, dark ? color : 'white', dark ? 10.8 : 11.2,
                    'middle', dark ? 630 : 650)
            }
            svg += '<g class="cursor" style="display:none"><path d="M0 ' + top + ' V' + bot +
                '" stroke="var(--muted)" stroke-dasharray="4 3"/><circle r="4" fill="var(--ink)" stroke="var(--card)" stroke-width="2"/></g></svg>';
            el.innerHTML = svg;
            let idx = n - 1,
                cursor = el.querySelector('.cursor'),
                pop = el.nextElementSibling;

            function show(i) {
                idx = Math.max(0, Math.min(i, n - 1));
                let a = b[idx],
                    xpos = cx(idx);
                cursor.style.display = '';
                cursor.setAttribute('transform', 'translate(' + xpos + ' 0)');
                cursor.querySelector('circle').setAttribute('cy', cy(a[3]));
                pop.classList.add('on');
                pop.innerHTML = '<b>' + date(a[0], true) + '</b>' + [
                    [t('Close', '收盘价'), a[3]],
                    [t('High', '最高价'), a[1]],
                    [t('Low', '最低价'), a[2]],
                    [t('EMA 50', '50日均线'), a[4]],
                    [t('Blue edge', '超卖区上沿'), range(a, 7, 'cold')],
                    [t('Upper edge', '超买区下沿'), range(a, 7, 'hot')]
                ].filter(([, v]) => number(v)).map(([label, val]) => '<div>' + label + '<b>' + money(val, x) +
                    '</b></div>').join('');
                let width = pop.offsetWidth;
                pop.style.left = Math.max(0, Math.min(w - width, xpos + width + 16 > w ? xpos - width - 12 : xpos +
                    12)) + 'px';
                pop.style.top = '8px'
            }

            function clear() {
                cursor.style.display = 'none';
                pop.classList.remove('on')
            }
            el.inspectPrice = clientX => show(Math.round((clientX - el.getBoundingClientRect().left -
                left) / span * (n - 1)));
            el.onpointermove = el.onpointerdown = e => {
                if (e.pointerType !== 'touch') el.inspectPrice(e.clientX);
            };
            el.onpointerleave = e => {
                if (e.pointerType !== 'touch') clear()
            };
            el.onblur = clear;
            el.onkeydown = e => {
                if (e.key === 'Escape' && pop.classList.contains('on')) {
                    e.preventDefault();
                    clear()
                } else if (e.key === 'Home' || e.key === 'End') {
                    e.preventDefault();
                    show(e.key === 'Home' ? 0 : n - 1)
                } else if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                    e.preventDefault();
                    show(idx + (e.key === 'ArrowLeft' ? -1 : 1))
                }
            }
        }
        const resize = new ResizeObserver(items => items.forEach(({
            target
        }) => {
            if (target._size !== target.clientWidth + 'x' + target.clientHeight) paint(target)
        }));

        function charts() {
            resize.disconnect();
            chartList = all('.plot');
            for (let el of chartList) {
                paint(el);
                resize.observe(el)
            }
        }

        function entries(key) {
            const xs = stocks.filter(x => {
                if (key === 'focus') return focus.includes(x.group);
                if (key === 'saved') return saved.has(x.ticker);
                if (key === 'over') return x.warm;
                if (key === 'roll') return x.fading;
                if (key === 'watch') return ['Blue watch', 'Upper watch'].includes(x.group);
                return key === 'all' || key === x.group;
            });
            if (sortBy) {
                let value = x => ({
                    nm: x.ticker,
                    state: x.state,
                    p: x.close,
                    c: x.change,
                    f: fv(x),
                    r: rel(x),
                    a: far(x)
                } [sortBy]);
                xs.sort((a, b) => {
                    let p = value(a),
                        q = value(b);
                    return p == null ? (q == null ? 0 : 1) : q == null ? -1 : (typeof p === 'string' ? p
                        .localeCompare(q) : p - q) * (ascending ? 1 : -1)
                })
            }

            return xs;
        }

        function stockSections() {
            return [
                ['focus', t('Focus', '重点')],
                ['Oversold', t('Oversold', '超卖')],
                ['Early exit', t('Early exits', '刚脱离超卖区')],
                ['Rebound', t('Rebounds', '反弹')],
                ['over', t('Overbought', '超买')],
                ['roll', t('Rollovers', '冲高回落')],
                ['watch', t('Watch signals', '观察信号')],
                ['saved', t('Watchlist', '自选股')],
                ['all', t('All', '全部')]
            ].map(([key, name]) => ({key, name, rows: entries(key)}));
        }

        // All navigation follows the same rows and tab order as the stock screen.
        // A listing can belong to several groups. Keep its position within each one.
        function neighbor(direction) {
            const current = signalScreen() ? sections.findIndex(s => s.key === filter) : 0;
            const rows = sections[current].rows;
            const next = rows[rows.indexOf(selected) + direction];
            if (next) return {section: sections[current], stock: next};
            for (let offset = 1; offset <= sections.length; offset++) {
                const index = (current + direction * offset + sections.length) % sections.length;
                const section = sections[index];
                if (section.rows.length) {
                    return {section, stock: direction > 0 ? section.rows[0] : section.rows.at(-1)};
                }
            }
        }

        function stockNav() {
            if (stocks.length < 2) return '';
            const {name, rows} = signalScreen() ? sections.find(s => s.key === filter) : sections[0];
            const button = direction => {
                const {section, stock} = neighbor(direction);
                const next = direction > 0;
                const text = (next ? t('Next stock', '下一只') : t('Previous stock', '上一只')) +
                    ' · ' + stock.ticker + ' · ' + section.name;
                return tag('step', direction, icon('right') + '<span>' + ticker(stock) + '</span>',
                    next ? 'next' : 'prev', label(text + (next ? ' (→ / ↓)' : ' (← / ↑)')) +
                    ' aria-keyshortcuts="' + (next ? 'ArrowRight ArrowDown' : 'ArrowLeft ArrowUp') + '"');
            };
            const position = selected ? (rows.indexOf(selected) + 1) + ' / ' + rows.length : '0';
            return '<nav class="stock-nav" aria-label="' + t('Browse stocks', '切换股票') + '">' +
                button(-1) + '<span class="stock-position" aria-live="polite" aria-atomic="true">' +
                (selected ? '<span class="sr-only">' + ticker(selected) + ' · </span>' : '') +
                name + ' <b>' + position + '</b></span>' + button(1) + '</nav>';
        }

        function step(direction, fromList = false) {
            if (!active || stocks.length < 2) return;
            const {section, stock} = neighbor(direction);
            if (comparison) return selectPeer(stock.ticker);
            if (signalScreen()) filter = section.key;
            open(stock.ticker, fromList);
        }

        function filters() {
            return '<nav class="filters" aria-label="' + t('Filter stocks', '筛选股票') + '">' +
                sections.map(({key, name, rows}) =>
                    tag('filter', key, name + ' <b>' + rows.length + '</b>', '', pressed(filter === key))
                ).join('') + '</nav>';
        }

        function grid(xs) {
            const heads = [
                ['nm', t('Company', '公司')],
                ['state', t('Signal', '信号')],
                ['p', t('Close', '收盘价')],
                ['f', fairTitle()],
                ['r', t('To fair value', '至公允价值')],
                ['a', targetTitle()],
                ['c', t('Day change', '当日涨跌幅')]
            ];
            const sort = t('Sort by', '排序方式');
            const mobile = '<div class="mobileSort"><label for="sort">' + sort +
                '</label><select id="sort"><option value="">' + t('Scan order', '扫描顺序') + '</option>' + heads.map(([k,
                    h
                ]) => '<option value="' + k + '" ' + (k === sortBy ? 'selected' : '') + '>' + h + '</option>').join(
                    '') + '</select>' + tag('reverse', '', ascending ? '↑' : '↓', '', label(t('Reverse order',
                    '反向排序')) + (sortBy ? '' : ' disabled')) + '</div>';
            const hdr = '<div class="spread filterbar"><h2>' + t('Stock screen', '个股筛选') + '</h2>' + filters() +
                mobile + '</div>';
            let inside;
            if (!xs.length) inside = '<p role="status" class="empty">' + (filter === 'saved' ? t(
                'Star a stock to see it here.', '添加自选股后即可在这里查看。') : t(
                'No matching signals. Try All or adjust the filters.', '没有匹配信号，请查看全部股票或调整筛选条件。')) + '</p>';
            else {
                let th = heads.map(([k, title]) => '<th scope="col" aria-sort="' + (sortBy === k ? (ascending ?
                    'ascending' : 'descending') : 'none') + '">' + tag('sort', k, title + (sortBy === k ?
                    ascending ? ' ↑' : ' ↓' : icon('sort'))) + '</th>').join('');
                inside = '<div class="scroller"><table><thead><tr>' + th + '<th></th></tr></thead><tbody>' + xs.map(
                        x => '<tr data-act="stock" data-key="' + ticker(x) + '" aria-current="' + (x === selected) +
                        '"><td>' + tag('stock', x.ticker, logo(x, true) + '<b>' + ticker(x) + '<small>' + date(x
                            .date) + '</small></b><span>' + name(x) + '</span>', 'stockopen', label(t(
                                'Show chart for ', '查看图表 ') + x.ticker)) + '</td><td>' + signal(x) + '</td><td>' +
                        money(x.close, x) + '</td><td data-label="' + t('Fair value', '公允价值') + '">' + money(fv(x),
                        x) + '</td><td data-label="' + t('Gap', '空间') + '">' + metric(rel(x)) + '</td><td>' + money(
                            far(x), x) + '</td><td>' + metric(x.change, 2) + '</td><td>' + star(x) + '</td></tr>')
                    .join('') + '</tbody></table></div>';
            }

            return '<section class="screen panel">' + hdr + (xs.length ? '' : stockNav()) + inside + '</section>';
        }

        function notes() {
            const x = selected,
                a = data.thresholds;
            const txt = [
                [ticker(x) + ' · ' + name(x), esc(x.description)],
                [t('How the targets work', '目标价的计算方式'), t(
                    'ASTRA has already weighted both targets by the company’s Base score. Bull and Bull+ multiply them by 1.25 and 1.5. Each gap uses the ' +
                    date(x.date, true) + ' close in ' + x.unit + '. The dashed line shows the latest ' +
                    quarter(data.near) + ' fair value across the chart.',
                    'ASTRA 已按公司基准评分加权两个季度的目标价。乐观和更乐观情景分别按 1.25 和 1.5 倍计算。各项空间均以' + date(x.date, true) +
                    '的收盘价（' + x.unit + '）为基准。水平虚线是最新的' + quarter(data.near) + '公允价值。')],
                [t('What the clouds measure', '超买区与超卖区'), t(
                    'The bands track 7× to 13× the 14-day average daily range (ADR) as a percentage of price. The lower band mirrors the upper band around the 50-day EMA. A low can touch the blue cloud even when the stock closes above it. The displayed ADR multiple uses the closing price.',
                    '云带根据14日平均日内振幅（ADR）占股价的比例，绘出 7 至 13 倍的延伸区间。下方蓝色云带以50日指数移动平均线为中轴，与上方云带对称。即使收盘价高于蓝色云带，盘中低点也可能触及该区域。页面显示的 ADR 倍数按收盘价计算。'
                    )],
                [t('Reading ' + ticker(x), ticker(x) + ' 的信号依据'), explanation(x) + ' ' + t(
                    'At the last close, the oversold edge was ' + money(x.lower, x) +
                    ' and the overbought edge was ' + money(x.upper, x) + '.', '最近一个交易日的超卖区上沿为 ' + money(x
                        .lower, x) + '，超买区下沿为 ' + money(x.upper, x) + '。')],

                [t('Screening criteria', '筛选规则'), t(
                    'Breadth counts closes in or beyond a band and on the corresponding side of fair value. The focus list requires at least ' +
                    a.near + '% to fair value and ' + a.long + '% to the ' + quarter(data.active) +
                    ' target on the lower side. Upper setups require ' + pct(-a.near, 0) + ' and ' + pct(a
                        .short, 0) + ' or lower. Groups always use Base.',
                    '市场广度统计收于云带内或越过云带，同时低于或高于公允价值的股票。下方重点信号要求距公允价值至少 ' + a.near + '%，距' + quarter(data
                    .active) + '目标价至少 ' + a.long + '%。上方重点信号的两项空间须分别为 ' + pct(-a.near, 0) + ' 和 ' + pct(a
                        .short, 0) + ' 或更低。分组始终使用基准情景。')],
                [t('Daily signals', '日线信号'), t(
                    'A rebound follows a lower touch within ten sessions, with the close above EMA9 and closes below EMA50 since the touch. A rollover follows an upper touch and a retreat below EMA9 while still above EMA50. The mirrored depth measures the lower cloud. Personal Base edits and live prices stay separate.',
                    '近十个交易日内触及下轨，随后收盘站上9日均线且触及后收盘始终低于50日均线，属于超卖反弹。触及上轨后回落至9日均线下方且仍高于50日均线，属于冲高回落。镜像深度用于衡量下方云带。日线信号独立于自定义基准评分和实时股价。'
                    )]
            ];
            return '<div class="notes">' + txt.map(([a, b]) => '<h3>' + a + '</h3><p>' + b + '</p>').join('') +
                '</div>'
        }

        function openDialog(type) {
            const box = $('modal');
            dialogType = type;
            const title = type === 'expand' ? ticker(selected) + ' · ' + t('Daily chart', '日线图') : t(
                'Reading the screen', '如何解读筛选结果');
            const content = type === 'expand' ? stockNav() + chartBody(selected, true) : notes();
            box.className = type === 'expand' ? 'large' : '';
            box.innerHTML = '<div class="spread dialoghead"><h2 id="dialogTitle">' + title + '</h2>' + sb('close', '',
                'close', t('Close', '关闭'), 'close') + '</div>' + content;
            host.toggleAttribute('data-modal', true);
            if (!box.open) box.showModal();
            box.querySelector('.close').focus();
            charts()
        }

        function setDark(value) {
            dark = value;
            host.classList.toggle('dark', dark);
            if (active && selected && data) charts()
        }

        function choose(xs) {
            selected = xs.find(x => x.ticker === wanted) || xs.find(x => x.ticker === selected?.ticker) || xs[0];
            if (selected && !layers.price && !layers.ema && !layers.hot && (!layers.cold || !selected.lower) && (!
                    layers.fair || !fv(selected))) layers.price = true;
        }

        let snapshots = new Map(), snapshotDate = '', checkedAt = 0, checking = false;
        let viewSnapshot = new URL(location.href).searchParams.get('daily') !== '0';
        // The index determines both the default stock and whether it has a daily chart.
        let firstChartCheck = true;
        const waitingForDaily = () => firstChartCheck && viewSnapshot;
        async function refreshSnapshots(retry = false) {
            if (checking || Date.now() - checkedAt < 300000) return;
            checking = true;
            let redraw = firstChartCheck;
            try {
                const feed = await read(retry ? chartFeed + '?verify=1' : chartFeed, '');
                if (feed.date && (feed.date > snapshotDate ||
                    (feed.date === snapshotDate && feed.charts?.length > snapshots.size))) {
                    snapshots = snapshotLinks(feed);
                    snapshotDate = feed.date;
                    acceptIndicators(feed);
                    redraw = true;
                } else if (feed.date && feed.date === snapshotDate && !indicatorDate &&
                        feed.charts?.length === snapshots.size && feed.charts.some(r => Number.isSafeInteger(r.adr100))) {
                    // Rankings can follow the original images without a new date or count.
                    const links = snapshotLinks(feed);
                    if (feed.charts.every(({ticker}) => links.get(ticker).at === snapshots.get(ticker)?.at &&
                            links.get(ticker).image === snapshots.get(ticker)?.image)) {
                        acceptIndicators(feed);
                        redraw = true;
                    }
                }
            } catch {
                // Keep the existing view if the image service is unavailable.
            } finally {
                checkedAt = Date.now();
                checking = false;
                firstChartCheck = false;
                if (redraw) render();
            }
        }

        function withSnapshot(x, ordinary, heading) {
            const snap = snapshots.get(x.ticker);
            if (!snap) return (viewSnapshot && !firstChartCheck ? '<div class="adr-hint">' +
                t('Daily chart unavailable for this listing.', '该证券暂无日线快照。') + '</div>' : '') + ordinary;
            const picker = '<div class="snapshot-picker picker" role="group" aria-label="' +
                t('Chart view', '图表视图') + '">' +
                tag('chart-view', 'original', heading, '', pressed(!viewSnapshot)) +
                tag('chart-view', 'snapshot', icon('rise') + t('Daily chart','日线快照'), '', pressed(viewSnapshot)) + '</div>';
            if (!viewSnapshot) return picker + ordinary;
            const title = t('Open full-size chart', '查看原图');
            const time = new Date(snap.at);
            const stamp = time.toLocaleString(t('en-US','zh-CN'), {timeZone:'America/Toronto',
                month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
            const beta = snapshotDate === '2026-12-22' ?
                '<span class="snapshot-beta">' + t('Public beta · Dec 22','公开测试 · 12月22日') + '</span>' : '';
            return picker + '<figure class="snapshot">' + beta +
                tag('chart-full', x.ticker, '<img fetchpriority="high" draggable="false" alt="' +
                    esc(x.ticker + t(' daily chart · ', ' 日线图 · ') + stamp) + '" src="' +
                    snap.image + '">', 'snapshot-image', label(title)) +
                '<figcaption class="spread"><a href="https://www.tradingview.com/" target="_blank" ' +
                'rel="noopener noreferrer">TradingView ' + icon('rise') +
                '</a><time datetime="' + time.toISOString() + '">' + esc(stamp) +
                t(' ET',' 美东时间') + '</time>' + sb('chart-full', x.ticker, 'expand', title) +
                '</figcaption></figure>';
        }

        // Keep touch navigation in the site when a phone expands the daily image.
        // Reuse the current chart, timestamp and attribution, including the quarterly fallback.
        function showChartViewer() {
            const box = $('modal');
            const source = $('spotlight')?.querySelector('.snapshot, .forecast-bars');
            if (!source) return box.close();
            const chart = source.cloneNode(true);
            const image = chart.querySelector('img');
            if (image) {
                chart.querySelector('.snapshot-image').replaceWith(image);
                const original = document.createElement('a');
                original.href = image.src;
                original.target = '_blank';
                original.rel = 'noopener noreferrer';
                original.textContent = t('Original ↗', '原图 ↗');
                chart.querySelector('[data-act="chart-full"]').replaceWith(original);
            }
            dialogType = 'snapshot';
            box.className = 'chart-viewer';
            box.innerHTML = '<div class="spread dialoghead"><h2 id="dialogTitle">' +
                ticker(selected) + ' · ' + (image ? t('Daily chart', '日线图') : t('Quarterly targets', '季度目标价')) +
                '</h2>' + sb('close', '', 'close', t('Close','关闭'), 'close') + '</div>' + stockNav();
            box.append(chart);
            host.toggleAttribute('data-modal', true);
            if (!box.open) box.showModal();
            box.querySelector('.close').focus({preventScroll:true});
        }

        // Ignore errors from a previously selected listing after a swipe.
        root.addEventListener('error', e => {
            const image = e.target;
            if (image.matches?.('.snapshot img') && image.isConnected &&
                image.getAttribute('src') === snapshots.get(selected?.ticker)?.image) {
                snapshots.delete(selected.ticker);
                render();
            }
        }, true);

        // Until the first verified close, use the same published, unweighted
        // per-share forecasts as Table View. Never infer a signal from a forecast.
        // Readings come from the verified scan. A missing PNG has no effect on rank.
        let readings = new Map(), haveAdr = false, showSignals = false;
        let modelQuarter, modelOrder = 'portfolio', cloudSide = 'all';
        let beforeSearch;
        const adrSide = signed => signed <= -3 ? 'long' : signed >= 3 ? 'short' : 'neutral';
        const sides = ['all','long','neutral','short'];
        const initialSide = new URL(location.href).searchParams.get('side');
        // A chart can carry its own signed indicator in hundredths of one ADR.
        // Its timestamp is the capture time. No quote or EMA is needed for this path.
        let indicatorDate = '';
        function acceptIndicators(feed) {
            if (data && data.date > feed.date) return;
            const ranked = new Map();
            for (const {ticker, at, adr100} of feed.charts) {
                if (!Number.isSafeInteger(adr100) || Math.abs(adr100) > 9999) continue;
                const signed = adr100 / 100;
                ranked.set(ticker, {at, signed, side:adrSide(signed), multiple:Math.abs(signed)});
            }
            if (!ranked.size) {
                if (indicatorDate) acceptRankings(data);
                return;
            }
            const first = !haveAdr;
            indicatorDate = feed.date;
            readings = ranked;
            applyRankingOrder(first);
        }
        function acceptRankings(scan) {
            indicatorDate = '';
            const first = !haveAdr;
            readings = new Map();
            for (const {ticker, close, ema, signed, lower, upper, date, adr} of scan?.stocks ?? []) {
                // The producer discards zero ADR and exports the signed ADR% distance.
                if (![close, ema].every(v => number(v) && v > 0) || !number(signed) ||
                    (adr !== undefined && !(number(adr) && adr > 0)) || date > scan.date) continue;
                const side = adrSide(signed);
                const inCloud = (number(lower) && lower > 0 && lower < ema && close <= lower) ||
                    (number(upper) && upper > ema && close >= upper);
                readings.set(ticker, {date, side, signed, multiple:Math.abs(signed), inCloud});
            }
            applyRankingOrder(first);
        }
        function applyRankingOrder(first) {
            haveAdr = readings.size > 0;
            if (!haveAdr) {
                cloudSide = 'all';
                modelOrder = 'portfolio';
            } else if (first) {
                selected = undefined;
                modelOrder = 'adr';
                cloudSide = ['oversold','long'].includes(initialSide) ? 'long' :
                    ['overbought','short'].includes(initialSide) ? 'short' : initialSide === 'neutral' ? 'neutral' : 'all';
                if (beforeSearch) {
                    beforeSearch.cloudSide = cloudSide;
                    cloudSide = 'all';
                }
            }
        }
        function signalScreen() {
            return !comparison && !waitingForDaily() && !!data && (!haveAdr || showSignals);
        }
        function rankNavigation() {
            if (!haveAdr || !data) return '';
            return '<div class="rank-nav picker" role="group" aria-label="'+t('Screener view','筛选视图')+'">' +
                tag('rank-view','rank',t('Rankings','排行'),'',pressed(!showSignals)) +
                tag('rank-view','signals',t('Market breadth & signals','市场广度与信号'),'',pressed(showSignals)) + '</div>';
        }
        const sideName = side => side==='long' ? t('Oversold','超卖') : side==='short' ? t('Overbought','超买') :
            side==='neutral' ? t('Neutral','中性') : t('All','全部');
        function cloudControls(universe, listed) {
            const tabs = sides.map(k => {
                const unavailable = k !== 'all' && !haveAdr;
                const n = k === 'all' ? universe.length :
                    unavailable ? '—' : universe.filter(r => r.reading?.side === k).length;
                return tag('cloud-side',k,sideName(k)+' <b>'+n+'</b>',k,pressed(k === cloudSide) +
                    (unavailable ? ' disabled aria-describedby="rank-status"' : ''));
            }).join('');
            const controls = '<div class="adr-tabs" role="group" aria-label="'+
                t('Position relative to EMA50','与50日EMA的相对位置')+'">'+tabs+'</div>';
            if (!haveAdr) {
                const message = failed ? t('Daily rankings unavailable','暂无每日排行') :
                    t('Loading rankings…','正在加载排行…');
                return controls + '<div id="rank-status" class="rank-status" role="status">' + message +
                    (failed ? tag('retry','','↻ '+t('Retry','重试'),'retry') : '') + '</div>';
            }
            const description = cloudSide === 'neutral' ? t('Neutral · −3× < ADR multiple < +3×','中性 · −3× < ADR 倍数 < +3×') :
                cloudSide === 'long' ? t('Oversold · ADR multiple ≤ −3×','超卖 · ADR 倍数 ≤ −3×') :
                cloudSide === 'short' ? t('Overbought · ADR multiple ≥ +3×','超买 · ADR 倍数 ≥ +3×') :
                t('Oversold ≤ −3× · Neutral in between · Overbought ≥ +3×','超卖 ≤ −3× · 两者之间为中性 · 超买 ≥ +3×');
            if (indicatorDate) {
                const count = universe.filter(r => r.reading).length;
                return controls + '<div class="adr-hint">' + date(indicatorDate) + ' · ' +
                    t(count + '/' + universe.length + ' with ADR readings', count + '/' + universe.length + ' 只证券有 ADR 读数') +
                    '<br>' + esc(description) + '</div>';
            }
            const hits = listed.filter(x=>x.reading?.inCloud).length;
            const note = t('Solid badges mark closes at or past the 7× edge','深色标签表示收盘价触及或越过7倍云带边界');
            return controls +
                '<div class="adr-hint">' + t('Morning scan','早盘扫描') + ' · ' + date(data.date) + ' · ' + esc(description) +
                '<br>' + note + ' (' + hits + ')</div>';
        }
        function byCloudRank(a,b) {
            const score = x => x.reading ? Number(x.reading.multiple.toFixed(12)) : -1;
            return score(b) - score(a) || a.ticker.localeCompare(b.ticker, 'en');
        }
        function adrBadge(x, detail=false) {
            if (!haveAdr) return '';
            if (!x.reading) return detail ? '' : '<span class="adr-value dim">—</span>';
            const {multiple,side,signed,date:asOf,inCloud} = x.reading;
            const stamp = indicatorDate ? new Date(x.reading.at).toLocaleString(t('en-US','zh-CN'), {
                timeZone:'America/Toronto', month:'short', day:'numeric', hour:'numeric', minute:'2-digit'
            }) + t(' ET',' 美东时间') : date(asOf) + t(' close','收盘');
            const neutral = side==='neutral';
            const sign = signed < 0 ? '−' : signed > 0 ? '+' : '';
            const amount = sign + (multiple > 0 && multiple < 0.005 ? '&lt;0.01' : multiple.toFixed(2)) + '×';
            const variant = neutral ? 'flat' : side==='long' ? 'below' : 'above';
            const title = sideName(side) + ' · ' + t('Signed ADR% multiple','带正负号的 ADR% 倍数') +
                ' · ' + amount.replace('&lt;', '<') +
                (inCloud ? ' · ' + (side==='long' ? t('At or below the mirrored blue 7× edge','触及或低于蓝色镜像7倍线') :
                    t('At or above the red 7× edge','触及或高于红色7倍线')) : '') + ' · ' + stamp;
            const value = '<span class="adr-value '+variant+'" title="'+esc(title)+'">' + amount + '</span>';
            const hitClass = inCloud ? ' in-cloud' : '';
            if (detail) return '<span class="adr-detail'+hitClass+'">' + value + '<small>' + sideName(side)+' · ' + stamp + '</small></span>';
            return '<span class="adr-cell'+hitClass+'">' + value + '<small>' + sideName(side) + '</small>' + '</span>';
        }
        function modelUpside(r, i) {
            const value = r.upsides?.[i];
            if (!number(value)) return '';
            const basis = r.referenceDate ? t('Research reference price','研究参考价') + ' · ' + r.referenceDate : t('Current price','当前股价');
            return '<span class="model-upside ' + tone(value) + '" title="' + esc(t('Upside','上涨空间') + ' · ' + basis) + '">' +
                window.ResearchRoster.upsideText(value) + (r.referenceDate ? '†' : '') + '</span>';
        }
        // A comparison is temporary. Leave the visitor's list, URL and saved
        // selection intact as they browse peers outside the current filters.
        let comparison = null, strengthFeed;
        function groupFor(symbol) {
            return options.peerRoster && window.SimilarStocks?.match(symbol, options.peerRoster);
        }
        function similarButton(x) {
            if (!comparison && !groupFor(x.ticker)) return '';
            const text = !comparison ? icon('peers') + t('Similar Stocks', '同业对比')
                : x.ticker === comparison.origin ? icon('close') + t('Close comparison', '收起对比')
                : icon('back') + t('Back to ', '返回 ') + esc(comparison.origin);
            return tag('similar', '', text, 'similar-button', 'aria-expanded="' + !!comparison + '"');
        }
        function toggleComparison() {
            if (comparison) {
                wanted = comparison.origin;
                comparison = null;
            } else {
                const origin = selected.ticker;
                const group = groupFor(origin);
                if (!group) return;
                comparison = {...group, origin, current:origin};
                site.requestScores();
            }
            render();
            root.querySelector('.similar-button')?.focus({preventScroll:true});
        }
        function comparePanel() {
            if (!comparison) return '';
            const horizon = options.quarters.indexOf(options.horizon);
            const fmtMove = window.RelativeStrength.formatMove;
            const score = value => '<b class="' + tone(value) + '">' + fmtMove(value) + '</b>';
            const rows = stocks.map(r => {
                const rs = strengthFeed?.scores.get(r.ticker);
                const instrument = '<span class="peer-name">' + logo(r,true) +
                    '<span><b>' + ticker(r) + '</b><small>' + name(r) + '</small></span></span>';
                return tag('peer', r.ticker, instrument +
                    (r.reading ? adrBadge(r) : '<span class="dim">—</span>') +
                    score(rs?.week) + score(rs?.month) + '<span>' + (modelUpside(r, horizon) || '—') + '</span>',
                    'peer-line', 'aria-current="' + (r === selected) + '" title="' + name(r) + '"');
            }).join('');
            const notes = [];
            const adrDate = indicatorDate || data?.date;
            if (adrDate) notes.push('ADR · ' + date(adrDate));
            notes.push(strengthFeed ? t('RS vs QQQ','相对 QQQ 强度') + ' · ' + date(strengthFeed.asOf)
                : strengthFeed === undefined ? t('Loading RS…','正在加载相对强度…') : t('RS unavailable','暂无相对强度'));
            if (!viewSnapshot || !snapshots.has(selected.ticker)) notes.push(quarter(options.horizon) + t(' upside','上涨空间'));
            if (stocks.some(r => r.referenceDate)) notes.push(t('† Research reference price', '† 研究参考价'));
            return '<section class="peer-panel" aria-labelledby="peer-title">' +
                '<div class="peer-heading"><h3 id="peer-title">' + esc(t(comparison.en, comparison.zh)) +
                '</h3><span>' + t('Select a stock to view its chart','选择股票查看图表') + '</span></div>' +
                '<div class="peer-line peer-labels"><span>' + t('Company','公司') + '</span><span>ADR ×</span>' +
                '<span>' + t('1W RS','1周 RS') + '</span><span>' + t('1M RS','1月 RS') + '</span>' +
                '<span>' + t('Upside','上涨空间') + '</span></div>' + rows +
                '<p class="peer-notes">' + notes.join('　') + '</p></section>';
        }
        function setStrength(feed) {
            strengthFeed = feed || null;
            const panel = root.querySelector('.peer-panel');
            if (active && comparison && panel) {
                const focus = root.activeElement?.dataset;
                panel.outerHTML = comparePanel();
                if (focus?.act === 'peer') {
                    all('[data-act="peer"]').find(el => el.dataset.key === focus.key)?.focus({preventScroll:true});
                }
            }
        }

        function selectPeer(symbol) {
            if (!comparison || !stocks.some(r => r.ticker === symbol)) return;
            comparison.current = symbol;
            render();
            all('[data-act="peer"]').find(el => el.dataset.key === symbol)?.focus({preventScroll:true});
        }
        function modelScreen() {
            const {quarters, horizon, matches, companies} = options;
            const active = quarters.indexOf(horizon);
            const index = modelQuarter ?? active;
            const price = (x, i) => {
                const value = x.forecasts[i];
                return number(value) && value > 0 ? value * factor() : null;
            };
            const amount = (x, i) => {
                const v = price(x, i);
                return v === null ? '—' : fmt(v, x);
            };
            const heading = t('Quarterly targets', '季度目标价');
            const universe = companies.filter(x => !matches || matches.has(x.ticker)).map(x => (
                {...x, pic:x.logo, reading:readings.get(x.ticker)}));
            stocks = cloudSide==='all' ? universe : universe.filter(r => r.reading?.side===cloudSide);
            if (modelOrder === 'adr') stocks.sort(byCloudRank);
            if (modelOrder === 'ticker') stocks.sort((a,b) => a.ticker.localeCompare(b.ticker));
            if (modelOrder === 'base') stocks.sort((a,b) => (b.base || 0) - (a.base || 0));
            site.resultCount(stocks.length);
            sections = [{key:cloudSide, name:sideName(cloudSide), rows:stocks}];
            selected = stocks.find(x => x.ticker === wanted) || stocks.find(x => x.ticker === selected?.ticker)
                || (modelOrder === 'adr' ? stocks[0] : stocks.find(x => x.forecasts.every(v => v > 0))) || stocks[0];
            const listed = stocks;
            if (comparison && !universe.some(r => r.ticker === comparison.origin)) comparison = null;
            if (comparison) {
                stocks = [comparison.origin, ...comparison.peers].filter(k => options.peerRoster.has(k)).map(k => {
                    const c = options.marketCompany(options.peerRoster.get(k));
                    return {...c, pic:c.logo, reading:readings.get(k)};
                });
                sections = [{key:'similar', name:t('Similar','同业'), rows:stocks}];
                selected = stocks.find(r => r.ticker === comparison.current) || stocks[0];
            }
            const x = selected;
            if (!universe.length) return '<p class="empty">' + t('No matching companies. Try changing the filters.', '未找到匹配的公司，请调整筛选条件。') + '</p>';
            if (waitingForDaily()) {
                selected = undefined;
                return '<section id="spotlight" class="chart-wait" role="status">' +
                    t('Loading daily chart…', '正在加载日线图…') + '</section>';
            }
            const chartPanel = () => {
            if (!x) return '<section class="panel model-panel adr-empty" role="status"><h2>' +
                sideName(cloudSide) + '</h2><p>' + t('No matching indicator readings.', '没有符合条件的指标读数。') + '</p></section>';
            const peak = Math.max(0, ...quarters.map((_,i) => price(x,i)));
            const bars = quarters.map((q,i) => {
                const v = price(x,i);
                const text = v >= 10000 ? new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US',
                    {notation:'compact',maximumFractionDigits:2}).format(v) : amount(x,i);
                const short = zh ? q.slice(-2) + '年' + q[1] + '季' : q.slice(0,2) + ' ’' + q.slice(-2);
                const col = '<span class="forecast-bar" style="--height:' + (v ? v/peak : 0) + '">' +
                    '<b>' + text + '</b></span><span>' + short + '</span>';
                return tag('quarter', i, col, '', pressed(i === index) + ' ' + label(quarter(q) + ' · ' + amount(x,i) + ' ' + x.unit));
            }).join('');
            const title = tag('overview', x.ticker, name(x) + icon('rise'), 'titleName', label(t('Open company overview','查看公司概览')));
            return '<section id="spotlight" class="panel model-panel">' + stockNav() +
                '<div class="row charthead">' + logo(x) + '<div class="grow">' + title +
                '<div class="symbol">' + ticker(x) + ' · ' + esc(x.unit) + '</div></div>' + adrBadge(x,true) + star(x) + '</div>' +
                (x.description ? '<p class="model-description">' + esc(x.description) + '</p>' : '') +
                '<div class="model-tools">' +
                (x.unavailable ? '<button type="button" class="it-explain" data-stock-info="'+esc(x.ticker)+'">'+esc(x.unavailable)+'</button>' :
                viewSnapshot && snapshots.has(x.ticker) ? '<div class="model-snapshot-target">' +
                    quarter(horizon) + t(' target','目标价') + ' <b>' + amount(x,active) + ' ' + esc(x.unit) +
                    '</b> ' + modelUpside(x,active) + '</div>' : '') +
                similarButton(x) + '</div>' + comparePanel() +
                withSnapshot(x, '<div class="spread model-quote"><div><small>' + quarter(quarters[index]) + t(' target','目标价') +
                '</small><div class="titleName" aria-live="polite">' + amount(x,index) + ' <small>' + esc(x.unit) +
                '</small> ' + modelUpside(x,index) + '</div></div>' + modes() + '</div>' +
                '<div class="forecast-bars" role="group" aria-label="' + heading + '">' + bars + '</div>', heading) +
                '<div class="spread model-foot"><span>' + (x.referenceDate
                    ? t('† Research reference price','† 研究参考价') + ' · ' + esc(x.referenceDate)
                    : viewSnapshot && snapshots.has(x.ticker)
                    ? (stocks.length > 1 && matchMedia('(pointer: coarse)').matches
                        ? t('↔ Swipe charts','↔ 左右滑动切换') : t('Daily snapshot','日线快照'))
                    : t('Unweighted model targets','未加权模型目标价')) + '</span>' +
                tag('overview',x.ticker,t('Company overview','公司概览') + icon('arrow'),'blue') + '</div></section>';
            };
            const ranked = haveAdr && modelOrder === 'adr';
            const rows = listed.map((r,i) => '<div class="model-row" aria-current="' + (x?.ticker === r.ticker) + '">' +
                tag('stock', r.ticker, logo(r,true) + '<span class="model-company"><b>' + ticker(r) +
                    '</b><small>' + name(r) + '</small></span>' + adrBadge(r) + '<span>' + (number(r.base) ? r.base : '—') +
                    '</span><b>' + amount(r,active) + '<small>' + esc(r.unit) + ' ' + modelUpside(r,active) + '</small></b>' +
                    (ranked && r.reading ? '<span class="adr-rank">'+(i+1)+'</span>' : ''), 'model-open') +
                star(r) + '</div>').join('');
            const order = [...(haveAdr ? [['adr',t('ADR% multiple ↓','ADR% 倍数 ↓')]] : []),
                ['portfolio',t('Portfolio order','组合顺序')],['ticker',t('Ticker','股票代码')],
                ['base',t('Highest Base','基础分从高到低')]].map(([k,v])=>'<option value="' + k + '"' +
                (k === modelOrder ? ' selected' : '') + '>' + v + '</option>').join('');
            const adrHead = haveAdr ? '<span class="adr-col" title="' +
                (indicatorDate ? t('Absolute ADR% multiple at capture','快照时 ADR% 倍数的绝对值') :
                    t('Absolute % from EMA50 divided by ADR%','偏离50日EMA的百分比绝对值除以ADR%')) +
                '">ADR% ×' + (modelOrder==='adr' ? ' ↓' : '') + '</span>' : '';
            return '<div class="model-layout">' + chartPanel() + '<section class="panel model-list' + (haveAdr ? ' has-adr' : '') +
                (ranked ? ' has-ranks' : '') + '"><div class="spread">' +
                '<h2>' + listed.length + t(' stocks',' 只股票') + '</h2><select id="model-order" aria-label="' +
                t('Sort stocks','股票排序') + '">' + order + '</select></div>' + cloudControls(universe, listed) + '<div class="model-cols"><span>' +
                t('Company','公司') + '</span>' + adrHead + '<span>' + t('Base','基础分') + '</span><span>' +
                (zh && haveAdr ? horizon.slice(-4)+'年Q'+horizon[1] : quarter(horizon)) + '</span></div><div class="model-rows">' + rows + '</div></section></div>';
        }

        function render() {
            if (!active) return;
            // Search spans all signal buckets, including stocks without readings.
            if (options.matches && !beforeSearch) {
                beforeSearch = {cloudSide, showSignals};
                cloudSide = 'all';
                showSignals = false;
            } else if (!options.matches && beforeSearch) {
                ({cloudSide, showSignals} = beforeSearch);
                beforeSearch = null;
            }
            const app = $('app');
            if (options.groupUnavailable) {
                comparison = null;
                stocks = [];
                sections = [];
                selected = undefined;
                site.resultCount(0);
                app.innerHTML = '<div class="empty" role="status"><p>' + t(
                    'Daily Trade Ideas has no charts for this group.', '每日交易思路暂无该分组的图表。') +
                    '</p><button type="button" class="show-groups" data-act="clear-group">' +
                    t('Show all groups', '显示全部分组') + '</button></div>';
                return;
            }
            if (!signalScreen()) {
                const y = app.querySelector('.model-rows')?.scrollTop;
                app.innerHTML = rankNavigation() + modelScreen();
                if ($('modal').open && dialogType === 'snapshot') showChartViewer();
                const list = app.querySelector('.model-rows');
                if (list && list.scrollHeight > list.clientHeight) {
                    const row = list.querySelector('[aria-current=true]');
                    list.scrollTop = y || 0;
                    if (row && !y && modelOrder !== 'adr') list.scrollTop = row.offsetTop - list.clientHeight / 2;
                }
                return;
            }
            const companies = new Map(options.companies.map(x => [x.ticker, x]));
            stocks = data.stocks.filter(x => companies.has(x.ticker) && (!options.matches || options.matches.has(x
                .ticker))).map(x => {
                const c = companies.get(x.ticker);
                return {
                    ...x,
                    name: c.name,
                    description: c.description,
                    pic: c.logo
                }
            });
            site.resultCount(stocks.length);
            sections = stockSections();
            if (filter === 'focus' && !sections[0].rows.length && stocks.length && options.watchlistOnly) filter = 'all';
            const xs = sections.find(s => s.key === filter).rows;
            choose(xs);
            app.innerHTML = rankNavigation() + meta() + breadth() + (selected ? spotlight(selected) : '') + grid(xs) +
                '<p class="bottom-note">' + t(
                    'Signals use daily closes. Breadth and focus groups use Base. Live quotes and personal Base scores are available in Card View and Table View.',
                    '信号以日线收盘价为准，市场广度和重点分组采用基准情景。可在卡片视图和表格视图中查看实时行情及个人基准评分。') + '</p>';
            if ($('modal').open && !selected) $('modal').close();
            if ($('modal').open) {
                if (dialogType === 'snapshot') showChartViewer();
                else openDialog(dialogType);
            }
            charts();
        }

        function open(ticker, scrollToChart = true) {
            if (comparison) toggleComparison();
            const found = stocks.find(x => x.ticker === ticker);
            if (!found) return false;
            wanted = ticker;
            const link = new URL(location.href);
            if (link.searchParams.has('market')) {
                link.searchParams.set('market', ticker);
                history.replaceState(history.state, '', link);
            }
            try {
                localStorage.setItem('marketSelection_v1', wanted)
            } catch {}
            if (signalScreen() && !entries(filter).includes(found)) filter = 'all';
            render();
            const list = root.querySelector('.has-adr .model-rows');
            if (list && list.scrollHeight > list.clientHeight) {
                const row = list.querySelector('[aria-current=true]');
                if (row && row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
                if (row && row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
                    list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
            }
            if (!scrollToChart) return true;
            const top = $('spotlight');
            top.tabIndex = -1;
            top.focus({
                preventScroll: true
            });
            top.scrollIntoView({
                block: 'start'
            });
            return true;
        }
        // Keep navigation in the same filtered and sorted order as buttons and swipes.
        document.addEventListener('keydown', e => {
            if (comparison && e.key === 'Escape' && !e.defaultPrevented && !$('modal').open &&
                (e.target === host || e.target === document.body) && !document.querySelector('dialog[open]')) {
                toggleComparison();
                return;
            }
            if (!active || !selected || stocks.length < 2 || e.defaultPrevented || e.isComposing ||
                e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const direction = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 :
                e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!direction) return;

            // Only the page, this view and its launcher own chart shortcuts.
            if (e.target !== host && e.target !== document.body && e.target !== document.documentElement &&
                !e.target.closest('[data-portfolio-view="market"]')) return;
            const target = e.composedPath()[0];
            if (target.isContentEditable || target.closest('input, textarea, select, .plot, [role="slider"]') ||
                $('modal').open || document.querySelector('dialog[open], #deep-dive-modal:not(.hidden)')) return;

            e.preventDefault();
            if (e.repeat) return;
            const bounds = $('spotlight').getBoundingClientRect();
            step(direction, bounds.bottom <= 0 || bounds.top >= innerHeight);
            if (e.target === host) {
                root.querySelector('#spotlight [data-act="step"][data-key="' + direction + '"]')
                    ?.focus({preventScroll: true});
            }
        });

        // A tap or a held finger inspects the chart. A deliberate sideways swipe
        // advances exactly once on release. Native scrolling and zoom take priority.
        let gesture, suppressChartClick = false;
        function cancelGesture() {
            clearTimeout(gesture?.timer);
            gesture?.image?.style.removeProperty('transform');
            gesture = null;
        }

        function startGesture(e, point) {
            cancelGesture();
            if (!active || waitingForDaily() || !stocks.length || window.visualViewport?.scale > 1.02) return;
            const area = e.target.closest('#spotlight, .screen, dialog.large, dialog.chart-viewer');
            if (!area || e.target.closest('a, select, input, textarea')) return;
            const scroll = e.target.closest('.scroller');
            if (scroll && scroll.scrollWidth > scroll.clientWidth + 1) return;
            const {clientX: x, clientY: y, identifier, pointerId} = point;
            const plot = e.target.closest('.plot');
            const chart = e.target.closest('.snapshot, .forecast-bars, .chart-viewer');
            const image = chart?.querySelector('img');
            const g = gesture = {x, y, identifier, pointerId, area, plot, chart, image, start: e.timeStamp};
            if (plot) {
                g.timer = setTimeout(() => {
                    g.inspect = true;
                    plot.inspectPrice?.(x);
                }, 280);
            }
        }

        function moveGesture(e, point) {
            const g = gesture;
            if (!g || !g.area.isConnected) return cancelGesture();
            const {clientX: x, clientY: y, identifier} = point;
            const dx = Math.abs(x - g.x), dy = Math.abs(y - g.y);
            if (identifier !== g.identifier || (!g.drag && dy > 10 && dy > dx)) return cancelGesture();
            if (dx > 10) clearTimeout(g.timer);
            if (g.chart && stocks.length > 1 && (g.drag || (dx > 10 && dx > 1.3 * dy))) {
                if (e.cancelable) e.preventDefault();
                g.drag = true;
                if (g.image && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    const offset = Math.max(-72, Math.min(72, (x - g.x) * 0.5));
                    g.image.style.transform = 'translateX(' + offset + 'px)';
                }
            }
            if (g.plot && (g.inspect || e.timeStamp - g.start > 550)) {
                g.inspect = true;
                g.plot.inspectPrice?.(x);
            }
        }

        function endGesture(e, point) {
            const g = gesture;
            cancelGesture();
            if (!g || !g.area.isConnected) return;
            const {clientX: x, clientY: y, identifier} = point;
            if (identifier !== g.identifier || g.inspect) return;
            const dx = x - g.x, dy = Math.abs(y - g.y);
            // A slow drag across an image is still a swipe. Suppress the tap
            // after a short drag too, so it cannot accidentally open a chart.
            const swipe = g.chart ? Math.abs(dx) >= 28 && Math.abs(dx) > 1.3 * dy :
                Math.abs(dx) >= 48 && Math.abs(dx) > 1.6 * dy && e.timeStamp - g.start <= 550;
            if (swipe || g.drag) {
                if (e.cancelable) e.preventDefault();
                if (g.pointerId != null) suppressChartClick = true;
            }
            if (swipe) {
                step(dx < 0 ? 1 : -1, g.area.matches('.screen'));
            } else if (g.plot && dy < 12) {
                g.plot.inspectPrice?.(x);
            }
        }

        // The inline image is a zoom button. Capture on its stationary surface so
        // a moving image or a finger leaving the chart cannot lose the release.
        root.addEventListener('pointerdown', e => {
            suppressChartClick = false;
            if (e.pointerType !== 'touch') return;
            if (!e.isPrimary) return cancelGesture();
            const button = e.target.closest('.snapshot-image');
            if (!button) return;
            startGesture(e, e);
            if (gesture && e.isTrusted && button.setPointerCapture) {
                button.setPointerCapture(e.pointerId);
            }
        });
        root.addEventListener('pointermove', e => {
            if (gesture?.pointerId === e.pointerId) moveGesture(e, e);
        });
        root.addEventListener('pointerup', e => {
            if (gesture?.pointerId === e.pointerId) endGesture(e, e);
        });
        root.addEventListener('pointercancel', e => {
            if (gesture?.pointerId === e.pointerId) cancelGesture();
        });

        // Keep the existing touch path for the viewer, quarterly charts and
        // browsers without pointer events. One gesture must only advance once.
        root.addEventListener('touchstart', e => {
            if (e.touches.length !== 1) return cancelGesture();
            if (gesture?.pointerId == null) startGesture(e, e.touches[0]);
        }, {passive: true});
        root.addEventListener('touchmove', e => {
            if (e.touches.length !== 1) return cancelGesture();
            if (gesture?.pointerId == null) moveGesture(e, e.touches[0]);
        }, {passive: false});
        root.addEventListener('touchend', e => {
            if (!e.touches.length && gesture?.pointerId == null) endGesture(e, e.changedTouches[0]);
        }, {passive: false});
        root.addEventListener('touchcancel', cancelGesture, {passive: true});

        root.addEventListener('change', e => {
            if (e.target.id === 'model-order') {
                if (comparison) toggleComparison();
                modelOrder = e.target.value;
                root.querySelector('.model-rows').scrollTop = 0;
                if (modelOrder === 'adr' && stocks.length) open(stocks.slice().sort(byCloudRank)[0].ticker, false);
                else render();
                $('model-order')?.focus({preventScroll:true});
            }
            if (e.target.id === 'sort') {
                sortBy = e.target.value;
                ascending = ['nm', 'state'].includes(sortBy);
                render();
                $('sort')?.focus({
                    preventScroll: true
                })
            }
        });
        root.addEventListener('click', e => {
            if (e.target === $('modal')) {
                const r = e.target.getBoundingClientRect();
                if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e
                    .target.close()
            }
            let el = e.target.closest('[data-act]');
            if (!el) return;
            let {
                act,
                key: k
            } = el.dataset, scope = el.closest('dialog') ? '#modal ' : '#app ';
            switch (act) {
                case 'similar':
                    toggleComparison();
                    return;
                case 'peer':
                    selectPeer(k);
                    return;
                case 'clear-group': site.clearStockGroup(); return;
                case 'rank-view': {
                    if (!haveAdr) break;
                    comparison = null;
                    showSignals = k === 'signals';
                    if (showSignals) filter = 'all';
                    render();
                    break;
                }
                case 'cloud-side': {
                    if (!haveAdr || !sides.includes(k) || (cloudSide===k && modelOrder==='adr')) break;
                    comparison = null;
                    cloudSide = k;
                    modelOrder = 'adr';
                    wanted = '';
                    selected = null;
                    const url = new URL(location.href);
                    url.searchParams.set('market','');
                    if (k==='all') url.searchParams.delete('side');
                    else url.searchParams.set('side',k==='long'?'oversold':k==='short'?'overbought':'neutral');
                    history.replaceState(history.state,'',url);
                    root.querySelector('.model-rows').scrollTop = 0;
                    render();
                    root.querySelector('.adr-tabs [aria-pressed=true]')?.focus({preventScroll:true});
                    break;
                }
                case 'overview':
                    site.overview(k, el);
                    return;
                case 'chart-full':
                    if (suppressChartClick && e.detail > 0) return;
                    if (selected?.ticker === k && snapshots.has(k)) {
                        if (matchMedia('(pointer: coarse)').matches) showChartViewer();
                        else window.open(snapshots.get(k).image, '_blank', 'noopener,noreferrer');
                    }
                    return;
                case 'chart-view':
                    viewSnapshot = k === 'snapshot';
                    render();
                    break;
                case 'quarter':
                    modelQuarter = Number(k);
                    render();
                    break;
                case 'retry':
                    checkedAt = 0;
                    refreshSnapshots(true);
                    load();
                    break;
                case 'reload':
                    failedCharts.delete(selected.ticker);
                    charts();
                    break;
                case 'breadth':
                    expanded = !expanded;
                    $('breadth').hidden = !expanded;
                    el.setAttribute('aria-expanded', expanded);
                    break;
                case 'save':
                    site.toggleWatchlist(k);
                    break;
                case 'step':
                    step(Number(k), el.closest('.screen') !== null);
                    break;
                case 'stock':
                    open(k);
                    return;
                case 'filter': {
                    const before = el.getBoundingClientRect().top;
                    filter = k;
                    render();
                    const after = root.querySelector('.filters [aria-pressed=true]');
                    if (after) window.scrollBy(0, after.getBoundingClientRect().top - before);
                    break;
                }
                case 'reverse':
                    ascending = !ascending;
                    render();
                    break;
                case 'sort':
                    ascending = sortBy === k ? !ascending : k === 'nm' || k === 'state';
                    sortBy = k;
                    render();
                    break;
                case 'scenario':
                    site.applyMultiple([20, 25, 30][+k]);
                    break;
                case 'notes':
                case 'expand':
                    openDialog(act);
                    return;
                case 'close':
                    $('modal').close();
                    return;
                case 'layer':
                    layers[k] = !layers[k];
                    if (!layers.price && !layers.ema && !layers.hot && (!layers.cold || !selected.lower) && (!
                            layers.fair || !fv(selected))) layers.price = true;
                    chartUpdate();
                    break;
                case 'period':
                    period = +k;
                    chartUpdate();
                    break;
            }
            if (el.tagName === 'BUTTON' && !el.isConnected) {
                const match = all(scope + '[data-act="' + act + '"]').find(y => y.dataset.key === k);
                if (match) match.focus({
                    preventScroll: true
                })
            }
        });

        function chartUpdate() {
            all('[data-act="period"]').forEach(button => button.setAttribute('aria-pressed', +button.dataset.key ===
                period));
            all('[data-act="layer"]').forEach(button => button.setAttribute('aria-pressed', layers[button.dataset
                .key]));
            charts()
        }
        $('modal').addEventListener('close', () => {
            host.removeAttribute('data-modal');
            $('modal').replaceChildren();
            if (dialogType === 'snapshot') {
                const current = $('spotlight')?.querySelector('.snapshot-image, .forecast-bars [aria-pressed="true"]');
                current?.focus({preventScroll:true});
            }
            dialogType = '';
            charts()
        });
        async function load() {
            if (pending) return;
            pending = true;
            try {
                const next = await read('index.json');
                if (!valid(next) || (data && Date.parse(next.run) < Date.parse(data.run))) throw Error(
                    'Ineligible snapshot');
                if (!data || JSON.stringify(next) !== JSON.stringify(data)) {
                    data = next;
                    if (!indicatorDate || next.date > indicatorDate) acceptRankings(next);
                    chartsByTicker.clear();
                    inFlight.clear();
                    failedCharts.clear();
                    if (wanted && data.stocks.some(x => x.ticker === wanted && !focus.includes(x.group))) filter =
                        'all';
                    if (!data.stocks.some(x => focus.includes(x.group))) filter = 'all';
                }
                failed = false;
            } catch {
                failed = true
            } finally {
                pending = false;
                lastRefresh = Date.now();
                // A failed optional scan adds nothing to an already ranked daily view.
                if (!waitingForDaily() && (data || !haveAdr)) render();
            }
        }

        function refresh(next) {
            const entering = !active;
            active = true;
            refreshSnapshots();
            const version = JSON.stringify([next.language, next.factor, next.horizon, next.quoteTime, next.watchlistOnly, next.groupUnavailable, [...next.starred],
                [...next.portfolioStars], next.matches && [...next.matches], next.companies.map(x => x.ticker)
            ]);
            if (comparison) site.requestScores();
            if (!entering && signature === version) {
                if (Date.now() - lastRefresh > 300000) load();
                return;
            }
            if (next.matches || (next.watchlistOnly && !options?.watchlistOnly)) filter = 'all';
            options = next;
            signature = version;
            saved = next.starred;
            scenario = factors.indexOf(next.factor);
            zh = next.language === 'zh-CN';
            host.lang = next.language;
            dark = !document.body.classList.contains('light-mode');
            host.classList.toggle('dark', dark);
            render();
            if ((!data && !failed) || Date.now() - lastRefresh > 300000) load();
        }

        function hide() {
            cancelGesture();
            active = false;
            comparison = null;
            resize.disconnect();
            if ($('modal').open) $('modal').close()
        }
        document.addEventListener('visibilitychange', () => {
            if (active && !document.hidden) {
                refreshSnapshots();
                if (Date.now() - lastRefresh > 300000) load();
            }
        });
        return {
            refresh,
            hide,
            setDark,
            open,
            comparing: () => !!comparison,
            setStrength,
            modalOpen: () => $('modal').open
        };
    }
    return {
        create
    };
})();
