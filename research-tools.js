/* Published research and visit state. Market quotes and personal settings never enter the history. */
(function (root) {
    'use strict';
    const copy = {
        en: {
            top:'Top 10 revisions', window:'48h', ranking:'Top 10 valuation changes',
            basis:'model targets · Last 48 hours', order:'Select a ticker to see what changed.',
            noMoves:'No comparable model targets changed in the past 48 hours.',
            noReason:'The published forecast changed without a separate explanation.',
            lastDriver:'Latest update',
            updates:'Updates', catchup:'Since your last visit', none:'Your starred companies have no new published revisions since your last visit.',
            first:'Your next visit will show newly published revisions for your starred companies.', noStars:'Star a company to see its new revisions here.',
            read:'Mark all as read', close:'Close', compare:'Compare', choose:'Choose a second company', history:'Model history',
            updated:'Model updated', recorded:'First recorded', forecast:'Quarterly forecast', base:'Base score', weights:'Model holdings',
            snapshot:'Website model', revision:'Research revision', full:'Read bulletin', unavailable:'No published revisions yet.',
            price:'Share price', target:'1 Year Price Target', upside:'Expected upside', driver:'Main upside driver', latest:'Latest research revision',
            native:'Targets use each listing’s currency.', custom:'Personal', derived:'Holdings adjusted', unknown:'Currency unavailable',
            historyNote:'Website snapshots show the original Base and quarterly forecast. Research bulletins use the quarter and share basis stated in each entry.',
            emptyHistory:'Dated model updates will appear here when available.', baseline:'First snapshot', date:'Posted', researchDate:'Research',
            selectLabel:'Second company', lookback:'New starred revisions', noTarget:'—'
        },
        'zh-CN': {
            top:'估值调整前十', window:'48小时', ranking:'估值调整前十',
            basis:'模型目标价 · 近48小时', order:'点选股票代码查看调整原因。',
            noMoves:'过去48小时内，暂无可比的模型目标价调整。',
            noReason:'模型目标价已调整，暂无单独发布的原因说明。',
            lastDriver:'最近一次调整',
            updates:'动态', catchup:'上次访问以来', none:'自上次访问以来，自选公司暂无新的模型调整。',
            first:'下次访问时，可在这里查看自选公司新发布的模型调整。', noStars:'给公司加星，即可在这里查看它的最新调整。',
            read:'全部标为已读', close:'关闭', compare:'对比公司', choose:'选择另一家公司', history:'模型历史',
            updated:'模型更新', recorded:'首次记录', forecast:'季度预测', base:'基础分', weights:'模型持仓',
            snapshot:'网站模型', revision:'研究调整', full:'阅读简报', unavailable:'暂无已发布的调整。',
            price:'股价', target:'一年目标价', upside:'预期上涨空间', driver:'主要上涨驱动', latest:'最近一次研究调整',
            native:'各上市证券的目标价均以其交易币种显示。', custom:'个人设定', derived:'含持仓调整', unknown:'交易币种暂无数据',
            historyNote:'网站快照展示原始基础分和季度预测。研究简报中的调整采用各条目注明的季度及股份口径。',
            emptyHistory:'有可查证日期的模型更新后，将在此显示。', baseline:'首次快照', date:'发布', researchDate:'研究',
            selectLabel:'对比公司', lookback:'自选股新调整', noTarget:'—'
        }
    };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
    const key = 'researchVisits_v1';
    function readState(storage) {
        try {
            const v = JSON.parse(storage?.getItem(key) || 'null');
            return Array.isArray(v?.ids) && v.ids.every(id => typeof id === 'string') ? v : null;
        } catch (_) { return null; }
    }
    function saveState(storage, value) {
        try { storage?.setItem(key, JSON.stringify(value)); } catch (_) {}
    }
    function visit(ids, local, session, now = Date.now()) {
        const recent = readState(session);
        const previous = readState(local);
        // A quick reload keeps the same catch-up list. A later visit starts a new one.
        const sameVisit = recent && now - recent.at >= 0 && now - recent.at < 30 * 60 * 1000;
        const state = sameVisit ? recent : {ids:previous?.ids || ids, first:!previous};
        const baseline = new Set(state.ids);
        function persist() {
            saveState(session, {ids:[...baseline], at:now, first:state.first});
            saveState(local, {ids, at:now});
        }
        persist();
        return {
            get first() { return state.first && ids.every(id => baseline.has(id)); },
            isNew:id => !baseline.has(id),
            markRead() { state.first = false; ids.forEach(id => baseline.add(id)); persist(); }
        };
    }
    const calendar = new Map();
    function date(value, locale, short = false) {
        if (!value) return '';
        const onlyDate = /^\d{4}-\d{2}-\d{2}$/.test(value);
        const stamp = new Date(onlyDate ? value + 'T12:00:00Z' : value);
        if (!Number.isFinite(+stamp)) return '';
        const code = locale + short;
        if (!calendar.has(code)) calendar.set(code, new Intl.DateTimeFormat(locale, {
            timeZone:'America/Toronto', year:short ? undefined : 'numeric', month:'short', day:'numeric'
        }));
        return calendar.get(code).format(stamp);
    }
    function move(value) {
        const tone = root.NewsHeadlines.tone(value);
        return '<strong class="quote-' + tone + '">' + esc(value) + '</strong>';
    }
    const windowMs = 48 * 60 * 60 * 1000;
    // Compare published targets across the window, using the first comparable
    // snapshot as a baseline after a listing, currency or quarter change.
    function topRevisions(history, quarter, now = Date.now()) {
        const moves = [];
        let expires = Infinity;
        for (const [ticker, list] of Object.entries(history)) {
            let start, last, changedAt, direction, count = 0;
            for (const {at, inputs} of list) {
                const time = Date.parse(at);
                if (!Number.isFinite(time) || time > now) continue;
                if (inputs.quarter !== quarter || !Number.isFinite(inputs.target) || !inputs.currency) {
                    start = last = undefined;
                    continue;
                }
                if (!last || time <= now - windowMs || last.currency !== inputs.currency) {
                    start = inputs;
                    count = 0;
                } else if (inputs.target !== last.target) {
                    changedAt = at;
                    direction = inputs.target > last.target ? 'positive' : 'negative';
                    count++;
                    expires = Math.min(expires, time + windowMs);
                }
                last = inputs;
            }
            if (!start || !count || start.target <= 0 || last.target === start.target) continue;
            const change = (last.target - start.target) / start.target * 100;
            if (Number.isFinite(change)) moves.push({ticker, change, before:start.target, after:last.target,
                currency:last.currency, at:changedAt, direction, count});
        }
        moves.sort((a,b) => Math.abs(b.change) - Math.abs(a.change) || a.ticker.localeCompare(b.ticker));
        return {rows:moves.slice(0,10), expires};
    }
    // A release writes snapshots and articles a few minutes apart. Never reuse
    // a ticker's old headline as the explanation for a later model update.
    function matchingDriver(items, {at, direction}) {
        let match, distance = 60 * 60 * 1000;
        for (const item of items) {
            const gap = Math.abs(Date.parse(item.posted) - Date.parse(at));
            if (gap < distance && item.brief && item.direction === direction) {
                match = item;
                distance = gap;
            }
        }
        return match;
    }
    function create({language, stars, roster, metrics, openArticle, quarter}) {
        const dlg = document.getElementById('research-tools');
        const title = dlg.querySelector('h2'), body = dlg.querySelector('[data-research-body]');
        const catchButton = document.getElementById('news-updates');
        const topButton = document.getElementById('valuation-top');
        const drivers = new Map();
        let expiryTimer;
        const local = type => { try { return root[type]; } catch (_) { return null; } };
        let byTicker = new Map(), updates = [], visits, view = '', ticker = '', peer = '', origin;
        const c = () => copy[language()];
        const snapshots = t => root.MODEL_SNAPSHOTS?.[t] || [];
        const latest = t => byTicker.get(t)?.[0];
        const unread = () => updates.filter(v => visits?.isNew(v.id) && v.entry.tickers.some(t => stars().has(t)));
        function setNews(stories) {
            byTicker = new Map();
            updates = [];
            if (!visits) visits = visit(stories.map(story => story.id), local('localStorage'), local('sessionStorage'));
            drivers.clear();
            function addDriver(symbol, story, brief, entryIndex, direction) {
                if (!drivers.has(symbol)) drivers.set(symbol, []);
                drivers.get(symbol).push({id:story.id, posted:story.posted, brief, entryIndex, direction});
            }
            for (const story of stories) {
                const note = root.NewsHeadlines.modelNotes?.[story.id];
                if (note) addDriver(note.ticker, story, note[language()], 0, note.direction);
            }
            for (const story of stories) for (const [entryIndex,entry] of story.entries.entries()) {
                const item = {id:story.id, posted:story.posted, research:story.research, entry, entryIndex};
                updates.push(item);
                for (const symbol of entry.tickers) {
                    if (!byTicker.has(symbol)) byTicker.set(symbol, []);
                    byTicker.get(symbol).push(item);
                    if (entry.change.includes('%')) addDriver(symbol, story, root.NewsHeadlines.shortReason(entry),
                        entryIndex, root.NewsHeadlines.tone(entry.change));
                }
            }
            updateButton();
            if (dlg.open && view === 'ranking') refreshRanking();
            else if (dlg.open) draw();
        }
        function updateButton() {
            topButton.querySelector('[data-top-label]').textContent = c().top;
            topButton.querySelector('.valuation-window').textContent = c().window;
            topButton.title = c().ranking;
            const count = unread().length;
            catchButton.innerHTML = esc(c().updates) + (count ? ' <b>' + count + '</b>' : '');
            catchButton.setAttribute('aria-label', c().catchup + ' · ' + count);
            catchButton.title = c().catchup;
        }
        function stamp(t) {
            const list = snapshots(t), r = latest(t);
            const changed = list.length > 1 ? list[list.length - 1].at : '';
            const when = r?.research || r?.posted;
            const value = changed && (!when || changed.slice(0,10) > when.slice(0,10)) ? changed : when;
            if (value) return c().updated + ' · ' + date(value, language(), true);
            return list.length ? c().recorded + ' · ' + date(list[0].at,language(),true) : c().history;
        }
        function researchItem(item, showCompany) {
            const e = item.entry;
            const heading = showCompany ? '<b>' + esc(e.company) + '</b> ' : '';
            const details = [e.metric, e.levels].filter(Boolean).map(esc).join(' · ');
            return '<li><small>' + esc(c().revision) + ' · ' + esc(item.research ? c().researchDate : c().date) + ' ' +
                esc(date(item.research || item.posted, language())) + '</small><div>' + heading + move(e.change) + '</div>' +
                (details ? '<div class="research-levels">' + details + '</div>' : '') +
                '<p>' + esc(root.NewsHeadlines.shortReason(e)) + '</p><a href="#' + esc(item.id) + '" data-source-id="' +
                esc(item.id) + '" data-source-index="' + item.entryIndex + '" data-source-ticker="' + esc(e.tickers[0]) + '">' + esc(c().full) + ' ↗</a></li>';
        }
        function snapshotItem(item, prior) {
            const data = item.inputs, before = prior?.inputs;
            const quarter = language() === 'zh-CN' && data.quarter ? root.Mandarin.quarter(data.quarter) : data.quarter;
            const currency = root.MarketCaps.quoteCurrency(ticker, data.currency);
            const comparable = before && before.quarter === data.quarter && root.MarketCaps.quoteCurrency(ticker, before.currency) === currency;
            const num = v => v == null ? '—' : Number(v).toLocaleString(language(), {maximumSignificantDigits:6});
            const pair = (v, old, hasOld) => (hasOld && old !== v ? num(old) + ' → ' : '') + num(v);
            let detail;
            if (data.weights) {
                detail = esc(c().weights) + ' · ' + Object.entries(data.weights).map(([t,w]) => esc(t) + ' ' + num(w * 100) + '%').join(' · ');
            } else {
                detail = esc(quarter + ' · ' + c().forecast) + ' <b>' + pair(data.target,before?.target,comparable) + ' ' +
                    esc(currency || c().unknown) + '</b><br>' + esc(c().base) + ' <b>' + pair(data.base,before?.base,!!before) + '</b>';
            }
            return '<li><small>' + esc(before ? c().snapshot : c().baseline) + ' · ' + esc(date(item.at, language())) +
                '</small><div class="research-levels">' + detail + '</div></li>';
        }
        function history() {
            const list = snapshots(ticker);
            const rows = list.map((item,i) => ({at:Date.parse(item.at), html:snapshotItem(item,list[i-1])}));
            for (const item of byTicker.get(ticker) || []) rows.push({at:Date.parse(item.posted), html:researchItem(item,false)});
            rows.sort((a,b) => b.at-a.at);
            return '<p class="research-note">' + esc(c().historyNote) + '</p>' +
                (rows.length ? '<ul class="research-list">' + rows.map(r=>r.html).join('') + '</ul>' : '<p>' + esc(c().emptyHistory) + '</p>');
        }
        function compareValues() {
            if (!peer) return '';
            const rows = [metrics(ticker), metrics(peer)];
            if (rows.some(row => !row)) return '';
            const line = (label, values) => '<tr><th scope="row">' + esc(label) + '</th>' +
                values.map(value => '<td>' + value + '</td>').join('') + '</tr>';
            const fields = (label, fn) => line(label, rows.map(fn));
            return '<table class="compare-table"><thead><tr><td></td>' + rows.map(r => '<th scope="col">' + esc(r.name) +
                '<small>' + esc(r.ticker) + '</small></th>').join('') + '</tr></thead><tbody>' +
                fields(c().upside, r=>r.ev == null ? '—' : move((r.ev>0?'+':'') + Number(r.ev.toFixed(2)) + '%')) +
                fields(c().target, r=>esc(r.target) + ' <small>' + esc(r.unit || c().unknown) + '</small>') +
                fields(c().price, r=>esc(r.price) + ' <small>' + esc(r.unit || c().unknown) + '</small>') +
                fields(c().base, r=>esc(r.base) + (r.personal || r.derived ? '<small class="compare-personal">' + esc(r.personal ? c().custom : c().derived) + '</small>' : '')) +
                fields(c().driver, r=>esc(r.driver)) +
                fields(c().latest, r=>{
                    const item = latest(r.ticker);
                    if (!item) return esc(c().unavailable);
                    return move(item.entry.change) + '<small>' + esc(date(item.research || item.posted,language())) + '</small><small>' +
                        esc(item.entry.metric || '') + '</small><a href="#' + esc(item.id) + '" data-source-id="' + esc(item.id) + '" data-source-index="' + item.entryIndex + '" data-source-ticker="' + esc(r.ticker) + '">' + esc(c().full) + ' ↗</a>';
                }) + '</tbody></table>';
        }
        function ranking() {
            const lang = language(), words = c();
            const heading = lang === 'zh-CN' ? root.Mandarin.quarter(quarter) : quarter;
            const {rows, expires} = topRevisions(root.MODEL_SNAPSHOTS || {}, quarter);
            clearTimeout(expiryTimer);
            if (Number.isFinite(expires)) expiryTimer = setTimeout(refreshRanking, Math.max(1, expires - Date.now()));
            if (!rows.length) return '<p class="research-note">' + esc(words.noMoves) + '</p>';
            const names = new Map(roster().map(r => [r.ticker, r.name]));
            const price = new Intl.NumberFormat(lang, {minimumFractionDigits:2, maximumFractionDigits:2});
            const precise = new Intl.NumberFormat(lang, {maximumSignificantDigits:8});
            return '<p class="research-note"><b>' + esc(heading + ' ' + words.basis) + '</b> · ' + esc(words.order) +
                '</p><ol class="valuation-list">' + rows.map((r, index) => {
                    const symbol = esc(r.ticker), name = names.get(r.ticker) || r.ticker;
                    const driver = matchingDriver(drivers.get(r.ticker) || [], r);
                    const logo = root.COMPANY_LOGOS?.[r.ticker]?.src;
                    const magnitude = Math.abs(r.change);
                    const pct = (r.change > 0 ? '+' : '−') + (magnitude < 0.01 ? '<0.01' : magnitude.toFixed(2)) + '%';
                    const bar = (50 * magnitude / Math.abs(rows[0].change)).toFixed(2);
                    const format = price.format(r.before) === price.format(r.after) || Math.abs(r.before) < 1 ? precise : price;
                    const levels = r.currency + ' ' + format.format(r.before) + ' → ' + format.format(r.after);
                    const reason = driver ? (r.count > 1 ? words.lastDriver + ' · ' : '') + driver.brief : words.noReason;
                    const link = driver ? '<a href="#' + esc(driver.id) + '" data-source-id="' + esc(driver.id) +
                        '" data-source-index="' + driver.entryIndex + '" data-source-ticker="' + symbol + '">' + esc(words.full) + ' ↗</a>' : '';
                    return '<li><details data-valuation="' + symbol + '"><summary>' +
                        '<span class="valuation-rank">' + (index + 1) + '</span>' +
                        (logo ? root.CompanyCards.logo({name,logo}) : '<span></span>') +
                        '<span class="valuation-label"><b>' + symbol + '</b><small title="' + esc(name) + '">' + esc(name) + '</small></span>' +
                        '<span aria-hidden="true" class="valuation-bar quote-' + (r.change > 0 ? 'positive' : 'negative') +
                        '"><i style="width:' + bar + '%"></i></span>' + move(pct) +
                        '<span class="valuation-arrow" aria-hidden="true"></span></summary>' +
                        '<div class="valuation-why"><b>' + esc(levels) + '</b> · ' + esc(date(r.at,lang,true)) +
                        '<p>' + esc(reason) + '</p>' + link + '</div></details></li>';
                }).join('') + '</ol>';
        }
        function refreshRanking() {
            if (!dlg.open || view !== 'ranking') return;
            const expanded = new Set([...body.querySelectorAll('details[open]')].map(el => el.dataset.valuation));
            const selected = document.activeElement?.closest('[data-valuation]')?.dataset.valuation;
            draw();
            let focus;
            for (const el of body.querySelectorAll('details')) {
                el.open = expanded.has(el.dataset.valuation);
                if (el.dataset.valuation === selected) focus = el.querySelector('summary');
            }
            if (selected) (focus || dlg.querySelector('[data-tool-close]')).focus({preventScroll:true});
        }
        function draw() {
            const words = c();
            dlg.querySelector('[data-tool-close]').setAttribute('aria-label', words.close);
            if (view === 'ranking') {
                title.textContent = words.ranking;
                body.innerHTML = ranking();
                return;
            }
            title.textContent = (view === 'catchup' ? words.catchup : view === 'compare' ? words.compare : words.history) +
                (ticker ? ' · ' + (metrics(ticker)?.name || ticker) : '');
            if (view === 'history') body.innerHTML = history();
            if (view === 'catchup') {
                const items = unread();
                body.innerHTML = items.length ? '<button type="button" class="research-action" data-mark-read>' + esc(words.read) +
                    '</button><ul class="research-list">' + items.map(item=>researchItem(item,true)).join('') + '</ul>' :
                    '<p class="research-note">' + esc(!stars().size ? words.noStars : visits?.first ? words.first : words.none) + '</p>';
            }
            if (view === 'compare') {
                body.innerHTML = '<label class="compare-picker"><span>' + esc(words.selectLabel) + '</span><select><option value="">' +
                    esc(words.choose) + '</option>' + roster().filter(r=>r.ticker !== ticker).sort((a,b)=>a.name.localeCompare(b.name,language()))
                    .map(r=>'<option value="' + esc(r.ticker) + '"' + (r.ticker===peer?' selected':'') + '>' + esc(r.name + ' · ' + r.ticker) + '</option>').join('') +
                    '</select></label><p class="research-note">' + esc(words.native) + '</p><div data-compare-values>' + compareValues() + '</div>';
            }
        }
        function refresh() {
            if (!dlg.open) return;
            if (view === 'compare') {
                const el = body.querySelector('[data-compare-values]'), html = compareValues();
                if (el && el.innerHTML !== html) el.innerHTML = html;
            }
        }
        function open(mode, symbol, opener) {
            origin = opener || document.activeElement; view = mode; ticker = symbol || ''; peer = '';
            draw(); dlg.showModal(); dlg.scrollTop = 0;
            dlg.querySelector(mode === 'compare' ? 'select' : '[data-tool-close]').focus({preventScroll:true});
        }
        dlg.querySelector('[data-tool-close]').addEventListener('click', () => dlg.close());
        catchButton.addEventListener('click', () => open('catchup', '', catchButton));
        topButton.addEventListener('click', () => open('ranking', '', topButton));
        body.addEventListener('toggle', event => {
            const item = event.target;
            if (item.matches('[data-valuation][open]') && item.getBoundingClientRect().bottom > dlg.getBoundingClientRect().bottom) {
                item.scrollIntoView({block:'nearest'});
            }
        }, true);
        body.addEventListener('change', event => {
            if (view === 'compare' && event.target.matches('select')) { peer = event.target.value; refresh(); }
        });
        body.addEventListener('click', event => {
            if (event.target.closest('[data-mark-read]')) { visits.markRead(); updateButton(); draw(); dlg.querySelector('[data-tool-close]').focus(); }
            const link = event.target.closest('[data-source-id]');
            if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault(); origin = null; dlg.close();
            const overview = document.getElementById('company-overview');
            if (overview.open) overview.close();
            openArticle(link.dataset.sourceId, link.dataset.sourceTicker, Number(link.dataset.sourceIndex));
        });
        dlg.addEventListener('close', () => {
            clearTimeout(expiryTimer);
            const fallback = [...document.querySelectorAll('[data-model-history]')].find(el=>el.dataset.modelHistory===ticker);
            const button = origin?.isConnected ? origin : origin ? document.querySelector('#company-overview[open] [data-overview-action="compare"]') || fallback : null;
            button?.focus({preventScroll:true});
        });
        return {open, setNews, refresh, stamp, watchlistChanged() { updateButton(); if (dlg.open && view === 'catchup') draw(); }};
    }
    const api = {create, visit, copy, topRevisions, matchingDriver};
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.ResearchTools = api;
})(typeof window !== 'undefined' ? window : globalThis);
