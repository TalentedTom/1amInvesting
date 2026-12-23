// Only the daily score endpoint supplies returns. TradingView hosts the chart separately.
(function (root) {
    'use strict';

    // Exchange bindings never define membership. The live company list controls the filter.
    const verified = Object.assign(Object.create(null), {
        "000636.SZ": "SZSE:000636", "000660.KS": "KRX:000660", "000725.SZ": "SZSE:000725", "000938.SZ": "SZSE:000938",
        "002353.SZ": "SZSE:002353", "002371.SZ": "SZSE:002371", "002384.SZ": "SZSE:002384", "002409.SZ": "SZSE:002409",
        "002428.SZ": "SZSE:002428", "002484.SZ": "SZSE:002484", "002938.SZ": "SZSE:002938", "005930.KS": "KRX:005930",
        "009150.KS": "KRX:009150", "0700.HK": "HKEX:700", "1888.HK": "HKEX:1888", "2337.TW": "TWSE:2337",
        "2344.TW": "TWSE:2344", "2408.TW": "TWSE:2408", "2409.TW": "TWSE:2409", "2454.TW": "TWSE:2454",
        "2492.TW": "TWSE:2492", "285A.T": "TSE:285A", "300007.SZ": "SZSE:300007", "300136.SZ": "SZSE:300136",
        "300223.SZ": "SZSE:300223", "300285.SZ": "SZSE:300285", "300308.SZ": "SZSE:300308", "300394.SZ": "SZSE:300394",
        "300408.SZ": "SZSE:300408", "300502.SZ": "SZSE:300502", "3006.TW": "TWSE:3006", "300666.SZ": "SZSE:300666",
        "301308.SZ": "SZSE:301308", "301666.SZ": "SZSE:301666", "3017.TW": "TWSE:3017", "3037.TW": "TWSE:3037",
        "3105.TW": "TPEX:3105", "3189.TW": "TWSE:3189", "3264.TWO": "TPEX:3264", "3363.TWO": "TPEX:3363",
        "3374.TW": "TPEX:3374", "3563.TW": "TWSE:3563", "3711.TW": "TWSE:3711", "3896.HK": "HKEX:3896",
        "3986.HK": "HKEX:3986", "4977.TW": "TWSE:4977", "600330.SH": "SSE:600330", "600363.SH": "SSE:600363",
        "600584.SH": "SSE:600584", "603186.SH": "SSE:603186", "603986.SH": "SSE:603986", "6166.HK": "HKEX:6166",
        "6257.TW": "TWSE:6257", "6451.TW": "TWSE:6451", "6510.TWO": "TPEX:6510", "6515.TW": "TWSE:6515",
        "6789.TW": "TWSE:6789", "6805.TW": "TWSE:6805", "6830.TWO": "TWSE:6830", "6869.HK": "HKEX:6869",
        "688008.SH": "SSE:688008", "688010.SH": "SSE:688010", "688012.SH": "SSE:688012", "688072.SH": "SSE:688072",
        "688120.SH": "SSE:688120", "688409.SH": "SSE:688409", "688498.SSE": "SSE:688498", "688596.SH": "SSE:688596",
        "688825.SH": "SSE:688825", "8046.TW": "TWSE:8046", "8147.TWO": "TPEX:8147", "AAOI": "NASDAQ:AAOI",
        "AAON": "NASDAQ:AAON", "AAPL": "NASDAQ:AAPL", "ABBN": "SIX:ABBN", "ACMR": "NASDAQ:ACMR",
        "AEHR": "NASDAQ:AEHR", "AEVA": "NASDAQ:AEVA", "AIXA.DE": "XETR:AIXA", "AKAM": "NASDAQ:AKAM",
        "ALAB": "NASDAQ:ALAB", "ALRIB": "EURONEXT:ALRIB", "AMAT": "NASDAQ:AMAT", "AMD": "NASDAQ:AMD",
        "AMKR": "NASDAQ:AMKR", "AMPX": "NYSE:AMPX", "AMZN": "NASDAQ:AMZN", "ANET": "NYSE:ANET",
        "ANT": "NASDAQ:ANT", "APH": "NYSE:APH", "APLD": "NASDAQ:APLD", "ARM": "NASDAQ:ARM",
        "ASML": "NASDAQ:ASML", "ASTS": "NASDAQ:ASTS", "ATS.VI": "VIE:ATS", "AVEX": "NYSE:AVEX",
        "AVGO": "NASDAQ:AVGO", "AXTI": "NASDAQ:AXTI", "BABA": "NYSE:BABA", "BE": "NYSE:BE",
        "BESI.AS": "EURONEXT:BESI", "BRUN": "NASDAQ:BRUN", "BTI": "NYSE:BTI", "CART": "NASDAQ:CART",
        "CAT": "NYSE:CAT", "CBRS": "NASDAQ:CBRS", "CGNX": "NASDAQ:CGNX", "CIEN": "NYSE:CIEN",
        "CLS": "NYSE:CLS", "COHR": "NYSE:COHR", "COST": "NASDAQ:COST", "CRDO": "NASDAQ:CRDO",
        "CRWV": "NASDAQ:CRWV", "CSCO": "NASDAQ:CSCO", "DDOG": "NASDAQ:DDOG", "DELL": "NYSE:DELL",
        "ENS": "NYSE:ENS", "EOS.AX": "ASX:EOS", "EROC": "NYSE:EROC", "ETN": "NYSE:ETN",
        "EXPE": "NASDAQ:EXPE", "FCEL": "NASDAQ:FCEL", "FIVN": "NASDAQ:FIVN", "FLNC": "NASDAQ:FLNC",
        "FN": "NYSE:FN", "FORM": "NASDAQ:FORM", "FSLR": "NASDAQ:FSLR", "FTC.L": "LSE:FTC",
        "GFS": "NASDAQ:GFS", "GLW": "NYSE:GLW", "GOOGL": "NASDAQ:GOOGL", "HPE": "NYSE:HPE",
        "HPS-A.TO": "TSX:HPS.A", "INTC": "NASDAQ:INTC", "IQE.L": "LSE:IQE", "IREN": "NASDAQ:IREN",
        "JBL": "NYSE:JBL", "KLAC": "NASDAQ:KLAC", "KO": "NYSE:KO", "LITE": "NASDAQ:LITE",
        "LPK.DE": "XETR:LPK", "LRCX": "NASDAQ:LRCX", "LWLG": "NASDAQ:LWLG", "M7U.DE": "XETR:M7U",
        "META": "NASDAQ:META", "MITK": "NASDAQ:MITK", "MO": "NYSE:MO", "MRVL": "NASDAQ:MRVL",
        "MSFT": "NASDAQ:MSFT", "MTSI": "NASDAQ:MTSI", "MU": "NASDAQ:MU", "NBIS": "NASDAQ:NBIS",
        "NOK": "NYSE:NOK", "NRG": "NYSE:NRG", "NRGV": "NYSE:NRGV", "NVDA": "NASDAQ:NVDA",
        "NVTS": "NASDAQ:NVTS", "ON": "NASDAQ:ON", "ORCL": "NYSE:ORCL", "OSS": "NASDAQ:OSS",
        "OUST": "NASDAQ:OUST", "P": "NYSE:P", "PENG": "NASDAQ:PENG", "PL": "NYSE:PL",
        "PLTR": "NASDAQ:PLTR", "PM": "NYSE:PM", "PNG.V": "TSXV:PNG", "POET": "NASDAQ:POET",
        "QCOM": "NASDAQ:QCOM", "RDDT": "NYSE:RDDT", "RKLB": "NASDAQ:RKLB", "RRX": "NYSE:RRX",
        "SE": "NYSE:SE", "SHAZ": "NASDAQ:SHAZ", "SHLS": "NASDAQ:SHLS", "SHMD": "NASDAQ:SHMD",
        "SHOP": "NASDAQ:SHOP", "SIVE.ST": "OMXSTO:SIVE", "SKHY": "NASDAQ:SKHY", "SMTC": "NASDAQ:SMTC",
        "SNDK": "NASDAQ:SNDK", "SNPS": "NASDAQ:SNPS", "SOI.PA": "EURONEXT:SOI", "SPCX": "NASDAQ:SPCX",
        "STM": "NYSE:STM", "STX": "NASDAQ:STX", "SYNA": "NASDAQ:SYNA", "TER": "NASDAQ:TER",
        "TSEM": "NASDAQ:TSEM", "TSM": "NYSE:TSM", "TWST": "NASDAQ:TWST", "TXN": "NASDAQ:TXN",
        "VIAV": "NASDAQ:VIAV", "VICR": "NASDAQ:VICR", "VRT": "NYSE:VRT", "WDC": "NASDAQ:WDC",
        "WMT": "NASDAQ:WMT", "WOLF": "NYSE:WOLF", "XFAB": "EURONEXT:XFAB"
    });
    function rank(companies, scores, period) {
        const rows = [];
        for (const company of companies) {
            const values = scores.get(company.ticker);
            if (Number.isFinite(values?.[period])) rows.push({...company, ...values});
        }
        rows.sort((a, b) => b[period] - a[period] || a.ticker.localeCompare(b.ticker, 'en'));
        for (let i = 0, n = rows.length; i < n;) {
            let j = i + 1;
            while (j < n && rows[j][period] === rows[i][period]) j++;
            const percentile = n === 1 ? null : 100 * (1 - (i + j - 1) / (2 * (n - 1)));
            for (; i < j; i++) rows[i].score = percentile;
        }
        return rows;
    }

    function create(host, site) {
        const el = (tag, cls, text) => {
            const item = document.createElement(tag);
            if (cls) item.className = cls;
            if (text != null) item.textContent = text;
            return item;
        };
        const button = (cls, text, label, action) => {
            const b = el('button', cls, text);
            b.type = 'button';
            b.title = label;
            b.setAttribute('aria-label', label);
            b.addEventListener('click', action);
            return b;
        };
        const pref = 'qqqWindow_v1';
        let period = 'month';
        try { if (localStorage.getItem(pref) === 'week') period = 'week'; } catch (_) {}
        let zh = false, dark = !document.body.classList.contains('light-mode');
        let selected = site.ticker?.toUpperCase() || 'NVDA', companies = [], options;
        let feed, busy = false, retryAt = 0, signature, chartKey, timer;
        const t = (en, cn) => zh ? cn : en;
        const title = el('div', 'rs-title');
        const summary = el('p', 'rs-summary');
        summary.setAttribute('role', 'status');
        const groups = el('div', 'rs-groups');
        const compare = el('section', 'rs-compare');
        const controls = el('div', 'rs-controls');
        const picker = el('select', 'rs-picker');
        const actions = el('div', 'rs-actions');
        const chart = el('div', 'rs-chart');
        const hint = el('p', 'rs-hint');
        controls.append(picker, actions);
        compare.append(controls, chart, hint);
        host.append(title, summary, groups, compare);

        function star(ticker) {
            const saved = options.starred.has(ticker);
            const b = button('rs-star', saved ? '★' : '☆', site.starAction(ticker) + ' · ' + ticker,
                () => site.toggleWatchlist(ticker));
            b.classList.toggle('holding', options.portfolioStars.has(ticker));
            b.setAttribute('aria-pressed', String(saved));
            return b;
        }

        // No extra polling. Recheck on opening, returning to this tab and existing site refreshes.
        async function refreshScores() {
            if (host.hidden || busy || Date.now() < retryAt) return;
            busy = true;
            try {
                const res = await fetch('/.netlify/functions/relative-strength', {
                    cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(9500)
                });
                if (!res.ok) throw new Error('Feed unavailable');
                const data = res.status === 204 ? null : await res.json();
                if (data && (data.version !== 1 || data.benchmark !== 'QQQ' || data.currency !== 'USD' ||
                    !Array.isArray(data.rows))) throw new Error('Invalid scores');
                feed = data && {...data, scores: new Map(data.rows.map(r => [r.ticker, r]))};
                retryAt = Date.now() + 15 * 60 * 1000;
            } catch (_) {
                feed = false;
                retryAt = Date.now() + 60000;
            } finally {
                busy = false;
                if (!host.hidden) renderRanks();
                else signature = null;
            }
        }
        window.addEventListener('pageshow', refreshScores);

        const percent = value => (value > 0 ? '+' : '') + value.toFixed(2) + '%';
        function group(rows, label, side) {
            const block = el('section', 'rs-block ' + side);
            const caption = el('div', 'rs-caption');
            caption.append(el('h3', '', label), el('span', '', t('Score', '评分')), el('span', '', t('vs QQQ', '相对 QQQ')));
            block.append(caption);
            rows.forEach((r, i) => {
                const line = el('div', 'rs-line');
                const pick = button('rs-pick', '', t('Compare ', '对比 ') + r.ticker + ' / QQQ', () => open(r.ticker));
                pick.append(el('span', 'rs-number', i + 1));
                if (r.logo) {
                    const logo = el('img', 'rs-logo');
                    logo.alt = '';
                    logo.src = r.logo;
                    logo.addEventListener('error', () => logo.remove());
                    pick.append(logo);
                }
                pick.append(el('strong', '', r.ticker), el('span', 'rs-name', r.name));
                line.append(pick, star(r.ticker),
                    el('span', 'rs-score', r.score == null ? '—' : r.score.toFixed(1)),
                    el('strong', r[period] > 0 ? 'rs-up' : r[period] < 0 ? 'rs-down' : '', percent(r[period])));
                block.append(line);
            });
            return block;
        }

        function renderRanks() {
            const toggle = el('div', 'rs-toggle');
            toggle.setAttribute('role', 'group');
            toggle.setAttribute('aria-label', t('Comparison window', '比较区间'));
            for (const [key, text] of [['week', t('Weekly', '周度')], ['month', t('Monthly', '月度')]]) {
                const b = button('', text, text, () => {
                    if (period === key) return;
                    period = key;
                    try { localStorage.setItem(pref, key); } catch (_) {}
                    renderRanks();
                    title.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
                    renderChart();
                });
                b.setAttribute('aria-pressed', String(key === period));
                toggle.append(b);
            }
            title.replaceChildren(el('h2', '', t('Relative strength vs QQQ', '相对 QQQ 的强度')), toggle);
            groups.replaceChildren();
            const count = companies.length;
            if (!count) {
                summary.textContent = t('No listings match your filters.', '没有符合筛选条件的股票。');
                return;
            }
            if (!feed) {
                summary.textContent = count + t(count === 1 ? ' listing' : ' listings', ' 只股票') + '  ·  ' +
                    (feed === undefined ? t('Checking for rankings…', '正在查询排名…') :
                     feed === false ? t('Rankings unavailable. Try the chart below.', '排名暂时不可用，可查看下方图表。') :
                     t('Choose a stock to compare its return with QQQ over the visible period.', '选择股票，比较图表所示区间内该股票与 QQQ 的涨跌幅。'));
                return;
            }
            const rows = rank(companies, feed.scores, period);
            const n = rows.length;
            const days = period === 'week' ? 5 : 21;
            const from = period === 'week' ? feed.weekStart : feed.monthStart;
            summary.textContent = from + ' – ' + feed.asOf + '  ·  ' + days + t(' sessions', ' 个交易日') +
                '  ·  ' + n + '/' + count + t(' ranked', ' 只入选') + '  ·  ' +
                rows.filter(r => r[period] > 0).length + t(' ahead of QQQ', ' 只跑赢 QQQ');
            if (n >= 40) {
                groups.append(group(rows.slice(0, 20), t('Top 20', '前 20 名'), 'leaders'),
                    group(rows.slice(-20).reverse(), t('Bottom 20', '后 20 名'), 'laggards'));
            } else if (n) {
                groups.append(group(rows, t('Strongest to weakest', '由强到弱'), 'all'));
            } else {
                groups.append(el('p', 'rs-note', t('No matching listings have both closing prices for this period.',
                    '本期没有同时具备起止收盘价的股票。')));
            }
            if (n) groups.append(el('p', 'rs-note', t(
                'The percentage tracks the change in the stock-to-QQQ price ratio using USD closes. Scores show percentile rank within your filters. Ties share the same score.',
                '百分比为股票与 QQQ 的美元收盘价比值变化率。评分为筛选范围内的百分位排名，表现相同的股票得分相同。')));
        }

        function renderChart() {
            if (host.hidden || !companies.length) return;
            const symbol = verified[selected] || site.toTradingViewSymbol(selected);
            hint.textContent = t('TradingView compares local price changes over the visible range. Quotes may be delayed.',
                'TradingView 按图表可见区间比较本币价格涨跌幅，行情可能有所延迟。');
            if (symbol) {
                const tv = el('a', '', t('Open ', '打开 ') + selected + ' ↗');
                tv.href = 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(symbol);
                tv.target = '_blank';
                tv.rel = 'noopener nofollow';
                hint.append('  ', tv);
            }
            const key = JSON.stringify([symbol, period, dark, zh]);
            if (chartKey === key) return;
            clearTimeout(timer);
            chartKey = key;
            chart.replaceChildren();
            if (!symbol) {
                chart.replaceChildren(el('p', 'rs-note', t('Chart unavailable for this listing.', '暂无该股票的图表。')));
                return;
            }
            // Only mount the selected comparison. Keep the provider's attribution intact.
            timer = setTimeout(() => {
                const wrapper = el('div', 'tradingview-widget-container');
                const frame = el('div', 'tradingview-widget-container__widget');
                const credit = el('div', 'tradingview-widget-copyright');
                const link = el('a', '', t('Track all markets on TradingView', '在 TradingView 上追踪所有市场'));
                link.href = 'https://www.tradingview.com/';
                link.target = '_blank';
                link.rel = 'noopener nofollow';
                credit.append(link);
                const script = el('script');
                script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
                script.async = true;
                script.textContent = JSON.stringify({
                    autosize: true, symbol, interval: period === 'week' ? '15' : '30',
                    range: period === 'week' ? '5D' : '1M', theme: dark ? 'dark' : 'light',
                    style: '1', locale: zh ? 'zh_CN' : 'en', timezone: 'America/New_York',
                    hide_side_toolbar: true, hide_volume: true, allow_symbol_change: false,
                    compareSymbols: [{symbol: 'NASDAQ:QQQ', position: 'SameScale'}]
                });
                script.onerror = () => {
                    if (chartKey !== key) return;
                    frame.replaceChildren(el('p', 'rs-note', t('The TradingView chart could not load.', '无法加载 TradingView 图表。')));
                    chartKey = null;
                };
                wrapper.append(frame, credit, script);
                chart.replaceChildren(wrapper);
            }, 180);
        }

        function controlsForSelection() {
            compare.hidden = !companies.length;
            if (compare.hidden) { hide(); return; }
            let index = companies.findIndex(r => r.ticker === selected);
            if (index < 0) index = 0;
            selected = companies[index].ticker;
            picker.selectedIndex = index;
            const focusedAction = [...actions.children].indexOf(document.activeElement);
            const step = (delta, label) => {
                const b = button('rs-step', delta < 0 ? '‹' : '›', label,
                    () => open(companies[(index + delta + companies.length) % companies.length].ticker, false));
                b.disabled = companies.length === 1;
                return b;
            };
            const details = button('rs-details', t('Company', '公司概览'), t('Company overview', '公司概览'),
                () => site.overview(selected, details));
            actions.replaceChildren(step(-1, t('Previous stock', '上一只')), step(1, t('Next stock', '下一只')),
                star(selected), details);
            if (focusedAction >= 0) actions.children[focusedAction].focus({preventScroll: true});
            renderChart();
        }
        function open(ticker, scroll = true) {
            if (!companies.some(r => r.ticker === ticker)) return false;
            selected = ticker;
            controlsForSelection();
            if (scroll) {
                picker.focus({preventScroll: true});
                compare.scrollIntoView({block: 'nearest'});
            }
            return true;
        }
        picker.addEventListener('change', () => open(picker.value, false));
        function hide() {
            clearTimeout(timer);
            chartKey = null;
            chart.replaceChildren();
        }
        function refresh(next) {
            options = next;
            const key = JSON.stringify([next.language, [...next.starred], [...next.portfolioStars],
                next.companies.map(r => [r.ticker, r.name, r.logo])]);
            if (signature !== key) {
                signature = key;
                zh = next.language === 'zh-CN';
                companies = [...next.companies].sort((a, b) => a.ticker.localeCompare(b.ticker, 'en'));
                picker.setAttribute('aria-label', t('Stock to compare with QQQ', '选择与 QQQ 对比的股票'));
                const fragment = document.createDocumentFragment();
                for (const row of companies) fragment.append(new Option(row.ticker + '  ·  ' + row.name, row.ticker));
                picker.replaceChildren(fragment);
                renderRanks();
                controlsForSelection();
            } else if (!chartKey) renderChart();
            refreshScores();
        }
        function setDark(value) { dark = value; renderChart(); }
        return {refresh, refreshScores, hide, open, setDark};
    }
    root.RelativeStrength = {create, rank};
})(typeof window === 'undefined' ? module.exports : window);
