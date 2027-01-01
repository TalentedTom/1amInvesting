// One row per published listing. Keep model data separate from the live master
// so the daily chart universe, synthetic holdings and index membership stay intact.
(function (root) {
    'use strict';
    // Format only after computing returns from full-precision model values.
    const usd = new Intl.NumberFormat('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
    const dollars = n => Number.isFinite(n) ? usd.format(n) : '—';
    function upsideText(value) {
        if (!Number.isFinite(value)) return '—';
        const n = +value.toFixed(1);
        return (n > 0 ? '+' : '') + n + '%';
    }
    function create(index, nasdaq, global) {
        const info = new Map();
        for (const [[ticker], name, , cap] of index.companies) info.set(ticker, {name, cap});
        for (const [ticker, [name]] of Object.entries(nasdaq.extra)) {
            if (!info.has(ticker)) info.set(ticker, {name, cap: nasdaq.caps[ticker]});
        }
        const models = new Map();
        for (const feed of [index, global]) {
            for (const [ticker, item] of Object.entries(feed?.results || {})) {
                const old = models.get(ticker);
                if (old && old.date > item.date) continue;
                const targets = Object.fromEntries((item.quarters || feed.quarters).map((q,i) => [q, item.targets[i]]));
                models.set(ticker, {...item, targets});
                if (item.name && !info.has(ticker)) info.set(ticker, {name:item.name, cap:item.cap});
            }
        }
        // Public identity only. An existing roster or model keeps priority.
        for (const [ticker, listing] of Object.entries(root.AI_COVERAGE?.listings || {})) {
            if (!info.has(ticker)) info.set(ticker, {name:listing.name, currency:listing.currency});
        }
        function extend(master, day) {
            const rows = master.slice();
            const seen = new Set(master.map(r => r.Ticker));
            for (const [ticker, meta] of info) {
                const model = models.get(ticker);
                if (seen.has(ticker)) continue;
                const move = day?.changes?.[ticker];
                const cap = day?.caps?.[ticker];
                rows.push({
                    Ticker:ticker, Name:meta.name, _englishName:meta.name,
                    _research:true, _currency:model?.currency || meta.currency || 'USD',
                    _referenceDate:model?.priceDate || model?.date, _cap:cap > 0 ? cap : meta.cap,
                    'Artifact Updated':model?.date, 'Current Price':model?.reference,
                    'Change %':Number.isFinite(move) ? (move > 0 ? '+' : '') + move.toFixed(2) + '%' : '',
                    Base:model?.score, ...model?.targets
                });
            }
            return rows;
        }
        // The index dialog expects its own ordered quarterly window.
        function indexResult(ticker) {
            const model = models.get(ticker);
            if (!model || (model.currency && model.currency !== 'USD')) return index.results[ticker];
            return {...model, targets:(model.quarters || index.quarters).map(q => model.targets[q] ?? null)};
        }
        return {extend, indexResult, dollars, upsideText};
    }
    if (typeof module !== 'undefined' && module.exports) module.exports = {create};
    else root.ResearchRoster = create(root.SP500_DATA, root.NASDAQ100_DATA, root.GLOBAL_DATA);
})(globalThis);
