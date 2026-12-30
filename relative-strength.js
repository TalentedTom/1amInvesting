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

    // A local score file is read into this view only. Never copy arbitrary file fields into links.
    function scoreSet(data) {
        const date = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
            new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
        const valid = n => n === null || (Number.isFinite(n) && n > -100);
        if (data?.version !== 1 || data.benchmark !== 'QQQ' || data.currency !== 'USD' ||
            !date(data.asOf) || !date(data.weekStart) || !date(data.monthStart) ||
            data.weekStart >= data.asOf || data.monthStart >= data.weekStart ||
            !Array.isArray(data.rows) || !data.rows.length || data.rows.length > 20000) throw Error('Invalid scores');
        if (data.asOf > new Date().toISOString().slice(0, 10)) throw Error('Future scores');
        const day = iso => Date.parse(iso + 'T00:00:00Z') / 86400000;
        const weekend = n => new Date(n * 86400000).getUTCDay() % 6 === 0;
        const end = day(data.asOf);
        for (const [start, days] of [[day(data.weekStart), 5], [day(data.monthStart), 21]]) {
            if (end - start > 36 || weekend(start) || weekend(end)) throw Error('Invalid dates');
            let count = 0;
            for (let d = start + 1; d <= end; d++) if (!weekend(d)) count++;
            if (count < days || count > (days === 5 ? 7 : 25)) throw Error('Unexpected window');
        }
        const scores = new Map();
        for (const {ticker, week, month} of data.rows) {
            if (typeof ticker !== 'string' || !/^[A-Z0-9][A-Z0-9.-]{0,23}$/.test(ticker) ||
                scores.has(ticker) || !valid(week) || !valid(month) || (week === null && month === null)) {
                throw Error('Invalid row');
            }
            scores.set(ticker, {week, month});
        }
        return {scores, weekStart:data.weekStart, monthStart:data.monthStart, asOf:data.asOf};
    }

    function formatMove(move) {
        if (!Number.isFinite(move)) return '—';
        const rounded = Math.abs(move).toFixed(1);
        const sign = rounded === '0.0' ? '' : move < 0 ? '−' : '+';
        return sign + rounded + '%';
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
        let period = 'month', showAll = false;
        try { if (localStorage.getItem(pref) === 'week') period = 'week'; } catch (_) {}
        let zh = false, dark = !document.body.classList.contains('light-mode');
        let selected = site.ticker?.toUpperCase() || 'NVDA', companies = [], options;
        let local = site.snapshot ? scoreSet(site.snapshot) : null;
        let published, busy = false, retryAt = 0, signature, chartKey, timer;
        const t = (en, cn) => zh ? cn : en;
        const title = el('div', 'rs-title');
        const summary = el('p', 'rs-summary');
        summary.setAttribute('role', 'status');
        const groups = el('div', 'rs-groups');
        const compare = el('details', 'rs-compare');
        const compareLabel = el('summary', 'rs-compare-label');
        const controls = el('div', 'rs-controls');
        const partner = site.snapshot ? null : site.tvPartner;
        const compareNotice = el('p', 'rs-note tv-partner-note');
        const picker = el('button', 'rs-picker');
        picker.type = 'button';
        picker.addEventListener('click', () => {
            const search = document.querySelector('#sc-search input');
            search?.focus();
            search?.select();
        });
        const actions = el('div', 'rs-actions');
        const chart = el('div', 'rs-chart');
        const hint = el('p', 'rs-hint');
        const localTools = el('div', 'rs-local');
        const localStatus = el('span', 'rs-note');
        localStatus.setAttribute('role', 'status');
        const input = el('input');
        input.type = 'file';
        input.accept = '.json,.html,application/json,text/html';
        input.hidden = true;
        const loadFile = button('rs-file', '', '', () => {
            if (!local) return input.click();
            local = null;
            if (Date.now() >= retryAt) published = undefined;
            renderRanks();
            refreshScores();
        });
        input.addEventListener('change', async () => {
            const file = input.files[0];
            if (!file) return;
            input.value = '';
            try {
                if (file.size > 2097152) throw Error('Oversized file');
                const content = await file.text();
                // Treat reports as text. Only read the dedicated JSON block.
                const block = content.match(/<script type="application\/json" id="rs-scores">([^<]+)<\/script>/);
                local = scoreSet(JSON.parse(block ? block[1] : content));
                compare.open = false;
                expand.open = false;
                hide();
                renderRanks();
                if (!host.hidden) title.scrollIntoView({block: 'nearest'});
            } catch (_) {
                localStatus.textContent = t('Choose a valid Top 20 report or QQQ scores file.', '请选择有效的前 20 名报告或 QQQ 评分文件。');
            }
        });
        localTools.append(input, loadFile, localStatus);
        const expand = el('details', 'rs-expand');
        const expandTitle = el('summary', 'rs-chart-label');
        expand.append(expandTitle, chart, hint);
        expand.addEventListener('toggle', () => expand.open ? renderChart() : hide());
        controls.append(picker, actions);
        compare.append(compareLabel, controls, compareNotice, expand);
        compare.addEventListener('toggle', () => {
            if (!compare.open) {
                expand.open = false;
                hide();
            }
        });
        host.append(title, summary, groups);
        if (!site.snapshot) host.append(localTools, compare);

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
            if (busy || Date.now() < retryAt || ((local || host.hidden) && !site.indexVisible?.())) return;
            busy = true;
            try {
                const res = await fetch('/.netlify/functions/relative-strength', {
                    cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(9500)
                });
                if (!res.ok) throw new Error('Feed unavailable');
                const data = res.status === 204 ? null : await res.json();
                const next = data === null ? null : scoreSet(data);
                if (next && published && next.asOf < published.asOf) throw Error('Older snapshot');
                published = next;
                retryAt = Date.now() + (next ? 5 : 1) * 60000;
            } catch (_) {
                // Keep the dated table on a short outage, within the server's four-day limit.
                const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Toronto'}).format(Date.now());
                if (!published || Date.parse(today) - Date.parse(published.asOf) > 4 * 86400000) published = false;
                retryAt = Date.now() + 60000;
            } finally {
                busy = false;
                // Uploaded comparisons stay in this tab. Only the validated public feed goes to the index.
                site.onPublicScores?.(published);
                if (!host.hidden) renderRanks();
                else signature = null;
            }
        }
        window.addEventListener('pageshow', refreshScores);

        function tvLink(ticker, name, label) {
            const symbol = site.snapshot ? site.toTradingViewSymbol(ticker) : verified[ticker] || site.toTradingViewSymbol(ticker);
            if (!symbol) return el('span', 'rs-symbol', ticker);
            const link = el('a', 'rs-symbol', label || ticker);
            link.href = 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(symbol);
            link.target = '_blank';
            link.rel = 'noopener noreferrer nofollow';
            if (!local) partner?.tag(link, label ? 'StrengthCompare' : 'StrengthRanks');
            link.title = (name || ticker) + ' · ' + symbol;
            link.setAttribute('aria-label', ticker + t(' · Open in TradingView in a new tab', ' · 在新标签页中用 TradingView 打开'));
            return link;
        }

        function periodButton(key, text, label = text, side = null) {
            const b = button('', text, label, () => {
                if (period === key) return;
                period = key;
                try { localStorage.setItem(pref, key); } catch (_) {}
                renderRanks();
                // The selected column moves first. Keep keyboard focus on the same side.
                const header = side === null ? null : groups.querySelectorAll('.rs-head .rs-primary button')[side];
                (header || title.querySelector('[aria-pressed="true"]')).focus({preventScroll:true});
                renderChart();
            });
            b.setAttribute('aria-pressed', String(key === period));
            return b;
        }

        function showUpside(cell, row) {
            const value = row?.upside;
            const valid = Number.isFinite(value);
            const amount = row?.target && row.target !== '—' ? (row.unit === 'USD' ? '$' : '') + row.target : '';
            const quarter = zh ? window.Mandarin.quarter(options.horizon) : options.horizon;
            const reference = row?.referenceDate ? t('Research reference price', '研究参考价') + ' · ' + row.referenceDate : '';
            cell.title = [amount && quarter + t(' target ', '目标价 ') + amount +
                (row.unit && row.unit !== 'USD' ? ' ' + row.unit : ''), reference].filter(Boolean).join(' · ');
            cell.classList.toggle('rs-up', valid && value > 0);
            cell.classList.toggle('rs-down', valid && value < 0);
            const text = valid ? root.ResearchRoster.upsideText(value) + (reference ? '†' : '') : '—';
            if (cell.firstChild?.nodeValue === text && (cell.firstElementChild?.textContent || '') === amount) return;
            cell.textContent = text;
            if (amount) cell.append(el('small', 'rs-target', amount));
        }

        function rankedTable(rows) {
            const dual = !showAll && (!rows.length || rows.length > 20);
            const pairs = dual ? Math.min(20, Math.ceil(rows.length / 2)) : rows.length;
            const maxMove = Math.max(0.01, Math.abs(rows[0]?.[period] || 0), Math.abs(rows.at(-1)?.[period] || 0));
            const table = el('div', 'rs-board' + (dual ? '' : ' rs-single'));
            table.setAttribute('role', 'table');
            table.setAttribute('aria-label', t('Relative strength vs QQQ', '相对 QQQ 的强度'));
            const head = el('div', 'rs-row rs-head');
            head.setAttribute('role', 'row');
            function cell(line, role, cls, text) {
                const node = el('div', cls, text);
                node.setAttribute('role', role);
                line.append(node);
                return node;
            }
            const reference = period === 'week' ? 'month' : 'week';
            const names = {week: t('1W RS', '1周 RS'), month: t('1M RS', '1月 RS')};
            const feed = local || published;
            function header(label, side) {
                cell(head, 'columnheader', 'rs-side', label);
                for (const key of [period, reference]) {
                    const primary = key === period;
                    const col = cell(head, 'columnheader', primary ? 'rs-value rs-primary' : 'rs-value rs-reference');
                    const start = key === 'week' ? feed?.weekStart : feed?.monthStart;
                    const action = t('Rank by ' + names[key], '按' + names[key] + '排名');
                    const hint = action + ' · ' + label + (start ? ' · ' + start + ' – ' + feed.asOf : '');
                    col.append(periodButton(key, names[key], hint, side));
                }
                const upside = cell(head, 'columnheader', 'rs-value rs-upside', t('Upside', '上涨空间'));
                if (options.horizon) {
                    const quarter = zh ? window.Mandarin.quarter(options.horizon) : options.horizon;
                    upside.title = quarter + t(' target vs current or research reference price', '目标价与股价或研究参考价对比');
                    upside.append(el('small', '', zh ? options.horizon.replace(/Q(\d) (\d+)/, '$2Q$1') : options.horizon));
                }
            }
            cell(head, 'columnheader', 'rs-number', t('Rank', '排名'));
            header(dual ? t('Strongest', '最强') : t('Stock', '股票'), 0);
            if (dual) header(t('Weakest', '最弱'), 1);
            table.append(head);

            function percentage(line, row, key) {
                const primary = key === period;
                const cls = primary ? 'rs-value rs-primary' : 'rs-value rs-reference';
                const move = row?.[key];
                if (!Number.isFinite(move)) {
                    cell(line, 'cell', cls, '—');
                    return;
                }
                const text = formatMove(move);
                const color = text.startsWith('+') ? ' rs-up' : text.startsWith('−') ? ' rs-down' : '';
                const value = cell(line, 'cell', cls + color, text);
                if (primary) value.style.setProperty('--rs-magnitude', (Math.abs(move) / maxMove).toFixed(5));
                value.title = names[key] + ' · ' + move.toFixed(3) + '%';
            }
            function pair(line, row) {
                const stock = cell(line, 'cell', 'rs-side');
                if (row) {
                    stock.append(tvLink(row.ticker, row.name));
                    if (site.toggleWatchlist) stock.append(star(row.ticker));
                } else stock.textContent = '—';
                percentage(line, row, period);
                percentage(line, row, reference);
                const upside = cell(line, 'cell', 'rs-value rs-upside');
                if (row) upside.dataset.ticker = row.ticker;
                showUpside(upside, row);
            }
            for (let i = 0; i < pairs; i++) {
                const line = el('div', 'rs-row');
                line.setAttribute('role', 'row');
                cell(line, 'rowheader', 'rs-number', rows[i]?.pending ? '—' : i + 1);
                pair(line, rows[i]);
                if (dual) {
                    const opposite = rows.length - i - 1;
                    pair(line, opposite > i ? rows[opposite] : null);
                }
                table.append(line);
            }
            if (partner && !local && rows.length) {
                const result = document.createDocumentFragment();
                result.append(el('p', 'rs-note tv-partner-note', partner.disclosure()), table);
                return result;
            }
            return table;
        }

        function renderRanks() {
            const toggle = el('div', 'rs-toggle');
            toggle.setAttribute('role', 'group');
            toggle.setAttribute('aria-label', t('Comparison window', '比较区间'));
            for (const [key, text] of [['week', t('Weekly', '周度')], ['month', t('Monthly', '月度')]]) {
                toggle.append(periodButton(key, text));
            }
            const action = showAll ? t('Top 20', '前后 20 名') : t('All stocks', '全部股票');
            const scope = button('rs-scope', action, action, () => {
                showAll = !showAll;
                renderRanks();
                title.querySelector('.rs-scope').focus({preventScroll:true});
            });
            const heading = showAll ? t('Relative strength vs QQQ', '相对 QQQ 的强度')
                : t('Top 20 · Relative strength vs QQQ', '前后 20 名 · 相对 QQQ 的强度');
            const actions = el('div', 'rs-actions');
            actions.append(toggle, scope);
            title.replaceChildren(el('h2', '', heading), actions);
            compareLabel.textContent = t('Compare one stock with QQQ', '单只股票与 QQQ 对比');
            groups.replaceChildren();
            compareNotice.hidden = !partner || !!local || !companies.length;
            compareNotice.textContent = compareNotice.hidden ? '' : partner.disclosure();
            const count = companies.length;
            const feed = local || published;
            const fileText = local ? t('Close private table', '关闭私人表格') : t('Open Top 20 file', '打开前 20 名文件');
            loadFile.textContent = fileText;
            loadFile.title = fileText;
            loadFile.setAttribute('aria-label', fileText);
            localTools.hidden = (!!published || published === undefined) && !local;
            localTools.classList.toggle('rs-load', !feed);
            expand.hidden = !!local;
            localStatus.textContent = local ? t('Local file · Cleared on reload', '本地文件 · 刷新后清除') :
                t('Choose a Top 20 HTML report or QQQ scores JSON. Your file stays in this tab.', '选择前 20 名 HTML 报告或 QQQ 评分 JSON。文件仅在本标签页中读取。');
            if (!count) {
                summary.textContent = t('No listings match your filters.', '没有符合筛选条件的股票。');
                return;
            }
            if (!feed) {
                summary.textContent = count + t(count === 1 ? ' listing' : ' listings', ' 只股票') + '  ·  ' +
                    (feed === undefined ? t('Checking for rankings…', '正在查询排名…') :
                     feed === false ? t('Rankings unavailable. Open a saved table below.', '排名暂时不可用。可在下方打开保存的表格。') :
                     t('Public rankings are unavailable. Open a saved table below.', '公开排名暂不可用。可在下方打开保存的表格。'));
                if (showAll || count <= 20) groups.append(rankedTable(companies.map(c => ({...c, pending:true}))));
                else if (feed !== undefined) groups.append(rankedTable([]));
                return;
            }
            const rows = rank(companies, feed.scores, period);
            const n = rows.length;
            const days = period === 'week' ? 5 : 21;
            const from = period === 'week' ? feed.weekStart : feed.monthStart;
            summary.textContent = (local ? t('Private snapshot · ', '私人快照 · ') : '') + from + ' – ' + feed.asOf + '  ·  ' + days + t(' QQQ sessions', ' 个 QQQ 交易日') +
                '  ·  ' + n + '/' + count + t(' ranked', ' 只入选') + '  ·  ' +
                rows.filter(r => r[period] > 0).length + t(' ahead of QQQ', ' 只跑赢 QQQ');
            // Include unscored listings in the full list and small filtered lists.
            // Count and order only the stocks that actually have a score.
            if ((showAll || count <= 20) && n < count) {
                for (const company of companies) {
                    const values = feed.scores.get(company.ticker);
                    if (!Number.isFinite(values?.[period])) rows.push({...company, ...values, pending:true});
                }
            }
            if (rows.length) {
                groups.append(rankedTable(rows), el('p', 'rs-note', t(
                    'Select 1W RS or 1M RS to rank by that period. Both periods use the change in the stock-to-QQQ price ratio in USD. Upside uses the current price or the research reference price (†). A dash means data is unavailable. Select a ticker to open TradingView.',
                    '点击「1周 RS」或「1月 RS」即可按对应周期排名。两个周期的 RS 均为股票与 QQQ 的美元收盘价比值变化率。上涨空间按股价或研究参考价（†）计算。横线表示暂无数据。点击股票代码可打开 TradingView。')));
            } else {
                groups.append(el('p', 'rs-note', t('No matching listings have both closing prices for this period.',
                    '本期没有同时具备起止收盘价的股票。')));
            }
        }

        function renderChart() {
            if (local || !compare.open || !expand.open || host.hidden || !companies.length) return;
            const symbol = verified[selected] || site.toTradingViewSymbol(selected);
            hint.textContent = t('TradingView compares local price changes over the visible range. Quotes may be delayed.',
                'TradingView 按图表可见区间比较本币价格涨跌幅，行情可能有所延迟。');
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
            if (site.snapshot) return;
            compare.hidden = !companies.length;
            if (compare.hidden) { hide(); return; }
            let index = companies.findIndex(r => r.ticker === selected);
            if (index < 0) index = 0;
            selected = companies[index].ticker;
            picker.textContent = selected + ' · ' + companies[index].name;
            picker.title = t('Search for another stock', '搜索其他股票');
            picker.setAttribute('aria-label', picker.textContent + ' · ' + picker.title);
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
                star(selected), details, tvLink(selected, companies[index].name, 'TradingView'));
            expandTitle.textContent = t('Compare ', '对比 ') + selected + t(' with QQQ', ' 与 QQQ');
            if (focusedAction >= 0) actions.children[focusedAction].focus({preventScroll: true});
            renderChart();
        }
        function open(ticker, scroll = true) {
            if (!companies.some(r => r.ticker === ticker)) return false;
            selected = ticker;
            controlsForSelection();
            if (scroll && !site.snapshot) {
                compare.open = true;
                picker.focus({preventScroll: true});
                compare.scrollIntoView({block: 'nearest'});
            }
            return true;
        }
        function hide() {
            clearTimeout(timer);
            chartKey = null;
            chart.replaceChildren();
        }
        function refresh(next) {
            options = next;
            const key = JSON.stringify([next.language, next.horizon, [...next.starred], [...next.portfolioStars],
                next.companies.map(r => [r.ticker, r.name, r.logo])]);
            if (signature !== key) {
                signature = key;
                zh = next.language === 'zh-CN';
                companies = [...next.companies].sort((a, b) => a.ticker.localeCompare(b.ticker, 'en'));
                renderRanks();
                controlsForSelection();
            } else {
                // Price and scenario changes preserve the table order, focus and comparison chart.
                const byTicker = new Map(next.companies.map(r => [r.ticker, r]));
                companies = companies.map(row => byTicker.get(row.ticker));
                for (const cell of groups.querySelectorAll('.rs-upside[data-ticker]')) {
                    showUpside(cell, byTicker.get(cell.dataset.ticker));
                }
                if (!chartKey) renderChart();
            }
            refreshScores();
        }
        function setDark(value) { dark = value; renderChart(); }
        return {refresh, refreshScores, hide, open, setDark};
    }
    root.RelativeStrength = {create, rank, formatMove, scoreSet};
})(typeof window === 'undefined' ? module.exports : window);
