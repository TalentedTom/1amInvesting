(function (root) {
    'use strict';
    const valid = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
    const compactUsd = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD', notation:'compact', maximumFractionDigits:1});
    const compactChinese = new Intl.NumberFormat('zh-CN', {notation:'compact', maximumFractionDigits:1});
    function usd(n, locale) {
        if (!valid(n) && n !== 0) return null;
        return locale === 'zh-CN' ? compactChinese.format(n) + '美元' : compactUsd.format(n);
    }
    // Use the same precision on cards and in the table. Promote rounded 1000s.
    function shortUsd(n) {
        if (!valid(n)) return null;
        if (n < 1e6) return '<1m';
        for (const [unit, suffix] of [[1e6, 'm'], [1e9, 'b'], [1e12, 'T']]) {
            if (Math.round(n / unit) >= 1000 && suffix !== 'T') continue;
            const tenths = Math.round(n / (unit / 10));
            return (tenths < 1000 || suffix === 'T'
                ? (tenths / 10).toFixed(1)
                : Math.round(n / unit)) + suffix;
        }
    }
    // Match the live price publisher's format exactly. GBp is pence, GBP is pounds.
    // Fall back to the native snapshot price if a quote is absent or uses other units.
    function listingPrice(entry, livePrice) {
        const match = typeof livePrice === 'string' && /^(\$|[A-Za-z]{3} )(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(livePrice);
        if (match) {
            const unit = match[1] === '$' ? 'USD' : match[1] === 'GBp ' ? 'GBX' : match[1].trim();
            const price = Number(match[2].replace(/,/g, '') + '.' + (match[3] || '0'));
            if (unit === entry.listing_currency && valid(price)) return price;
        }
        return entry.listing_price;
    }
    function impliedUsd(entry, livePrice) {
        if (!valid(entry?.market_cap_usd) || !valid(entry.equivalent_shares) || !valid(entry.units_per_usd)) return null;
        if (entry.listing_currency === 'USD' && entry.units_per_usd !== 1) return null;
        const price = listingPrice(entry, livePrice);
        if (!valid(price)) return null;
        const amount = price * entry.equivalent_shares / entry.units_per_usd;
        return valid(amount) ? amount : null;
    }
    function calculation(entry, livePrice, locale) {
        const amount = impliedUsd(entry, livePrice);
        if (!amount || typeof entry.listing_currency !== 'string' || !/^[A-Z]{3}$/.test(entry.listing_currency)) return '';
        const number = n => n.toLocaleString(locale, {maximumFractionDigits: 6});
        const fx = entry.listing_currency === 'USD' ? '' : ' ÷ ' + number(entry.units_per_usd);
        return entry.listing_currency + ' ' + number(listingPrice(entry, livePrice))
            + ' × ' + number(Math.round(entry.equivalent_shares)) + fx + ' ≈ ' + usd(amount, locale);
    }
    // Compatibility with historical SKHY snapshots tagged in home-market units.
    function quoteCurrency(ticker, sourceCurrency) {
        return ticker === 'SKHY' ? 'USD' : sourceCurrency;
    }
    const fromSlider = (n, upper = false) => upper && n >= 1000 ? Infinity : n <= 0 ? (upper ? 1e6 : 0) : 10 ** (6 + (n - 1) / 999 * 8);
    const toSlider = n => n === Infinity ? 1000 : n <= 0 ? 0 : Math.max(1, Math.min(1000, Math.round(1 + (Math.log10(n) - 6) / 8 * 999)));
    const active = range => range.min > 0 || range.max < Infinity;
    function matches(value, range, isEtf = false) {
        if (!active(range)) return true;
        // Owner-defined category only: ETFs overlap ranges extending into
        // $100B+, without inventing an exact cap or treating AUM as company cap.
        // A range ending at $100B remains the large-cap (not mega-cap) bucket.
        if (isEtf) return range.max > 1e11;
        if (!valid(value)) return !!range.includeUnknown;
        return value >= range.min && value <= range.max;
    }
    function loadRange(storage) {
        try {
            const raw = JSON.parse(storage.getItem('marketCapRange_v1'));
            const min = raw?.min, max = raw?.max === null ? Infinity : raw?.max;
            if (typeof min === 'number' && Number.isFinite(min) && min >= 0 && min <= 1e14 &&
                (max === Infinity || typeof max === 'number' && Number.isFinite(max) && max > 0) && min <= max)
                return {min, max, includeUnknown: raw.includeUnknown === true};
        } catch (_) {}
        return {min: 0, max: Infinity, includeUnknown: false};
    }
    const REGIONS = ['usa', 'china', 'europe', 'eastasia', 'other'];
    // Listing markets, not incorporation, quote currency or an ADR's issuer domicile.
    // These bare symbols represent non-US primary listings in this universe.
    function regionForTicker(ticker) {
        const symbol = String(ticker || '').trim().toUpperCase();
        if (!symbol) return 'other';
        if (['XFAB', 'ALRIB', 'ABBN', 'HUBN', 'NKT'].includes(symbol)) return 'europe';
        if (symbol === 'STLTECH') return 'other';
        const suffix = symbol.includes('.') ? symbol.split('.').pop() : '';
        if (['HK', 'SS', 'SSE', 'SH', 'SZ', 'SZSE'].includes(suffix)) return 'china';
        if (['TW', 'TWO', 'T', 'KS', 'KQ'].includes(suffix)) return 'eastasia';
        if (['L', 'DE', 'F', 'PA', 'AS', 'ST', 'SW', 'VI', 'MI', 'HE', 'OL', 'CO', 'BR', 'LS', 'MC', 'IR'].includes(suffix)) return 'europe';
        return suffix ? 'other' : 'usa';
    }
    function loadRegions(storage) {
        try {
            const saved = storage.getItem('portfolioRegions_v2');
            if (saved !== null) {
                const values = JSON.parse(saved);
                return Array.isArray(values) ? REGIONS.filter(r => values.includes(r)) : [];
            }
            // Preserve the old China selection; the retired Ex-China choice resets to all.
            return storage.getItem('regionFilter_v1') === 'china' ? ['china'] : [];
        } catch (_) { return []; }
    }
    const matchesRegions = (ticker, regions) => !regions.length || regions.includes(regionForTicker(ticker));
    // Owner-defined original 200 listings, including DRAM (28 Dec 2026, 9950eac0).
    // Keep membership fixed when the master workbook or index coverage expands.
    const originalListings = new Set(`
        000636.SZ 000660.KS 000725.SZ 000938.SZ 002353.SZ 002371.SZ 002384.SZ 002409.SZ 002428.SZ 002484.SZ
        002938.SZ 005930.KS 009150.KS 0700.HK 1888.HK 2337.TW 2344.TW 2408.TW 2409.TW 2454.TW
        2492.TW 285A.T 300007.SZ 300136.SZ 300223.SZ 300285.SZ 300308.SZ 300394.SZ 300408.SZ 300502.SZ
        3006.TW 300666.SZ 301308.SZ 301666.SZ 3017.TW 3037.TW 3105.TW 3189.TW 3264.TWO 3363.TWO
        3374.TW 3563.TW 3711.TW 3896.HK 3986.HK 4977.TW 600330.SH 600363.SH 600584.SH 603186.SH
        603986.SH 6166.HK 6257.TW 6451.TW 6510.TWO 6515.TW 6789.TW 6805.TW 6830.TWO 6869.HK
        688008.SH 688010.SH 688012.SH 688072.SH 688120.SH 688409.SH 688498.SSE 688596.SH 688825.SH 8046.TW
        8147.TWO AAOI AAON AAPL ABBN ACMR AEHR AEVA AIXA.DE AKAM
        ALAB ALRIB AMAT AMD AMKR AMPX AMZN ANET ANT APH
        APLD ARM ASML ASTS ATS.VI AVEX AVGO AXTI BABA BE
        BESI.AS BRUN BTI CART CAT CBRS CGNX CIEN CLS COHR
        COST CRDO CRWV CSCO DDOG DELL DRAM ENS EOS.AX EROC
        ETN EXPE FCEL FIVN FLNC FN FORM FSLR FTC.L GFS
        GLW GOOGL HPE HPS-A.TO INTC IQE.L IREN JBL KLAC KO
        LITE LPK.DE LRCX LWLG M7U.DE META MITK MO MRVL MSFT
        MTSI MU NBIS NOK NRG NRGV NVDA NVTS ON ORCL
        OSS OUST P PENG PL PLTR PM PNG.V POET QCOM
        RDDT RKLB RRX SE SHAZ SHLS SHMD SHOP SIVE.ST SKHY
        SMTC SNDK SNPS SOI.PA SPCX STM STX SYNA TER TSEM
        TSM TWST TXN VIAV VICR VRT WDC WMT WOLF XFAB
    `.trim().split(/\s+/));
    const verifiedAI = new Set(root.AI_COVERAGE?.symbols || []);
    const stockGroups = ['all', 'ai', 'other'];
    function matchesGroup(ticker, group) {
        return group === 'all' || group === (originalListings.has(ticker) || verifiedAI.has(ticker) ? 'ai' : 'other');
    }
    function loadStockGroup(storage) {
        try {
            const value = storage.getItem('portfolioStockGroup_v1');
            return stockGroups.includes(value) ? value : 'all';
        } catch (_) { return 'all'; }
    }
    function create({container, onChange, labels: initialLabels}) {
        let group = loadStockGroup(localStorage);
        const inGroup = ticker => matchesGroup(ticker, group);
        let snapshot = null, quotes = {}, labels = initialLabels, range = loadRange(localStorage), regions = loadRegions(localStorage);
        const options = container.querySelector('.discovery-options');
        container.innerHTML = `<summary><span class="filter-title"></span><strong id="market-cap-summary"></strong><span aria-hidden="true">⌄</span></summary>` +
            `<div class="cap-panel"><fieldset class="stock-group"><legend data-cap-label="stockGroup"></legend>` +
            `<div class="stock-group-options">` +
            stockGroups.map(key => `<button type="button" data-stock-group="${key}" aria-pressed="false"></button>`).join('') +
            `</div><p class="cap-note" data-cap-label="stockGroupNote"></p></fieldset>` +
            `<fieldset class="region-filters"><legend data-cap-label="region"></legend><div class="region-options">` +
            ['all', ...REGIONS].map(r => `<button type="button" data-region-option="${r}" aria-pressed="false"></button>`).join('') +
            `</div><p class="cap-note" data-cap-label="regionNote"></p></fieldset><h3 class="cap-heading" data-cap-label="title"></h3><div class="cap-presets">` +
            ['all','small','mid','large','mega'].map(p => `<button type="button" data-cap-preset="${p}" disabled></button>`).join('') + `</div>` +
            `<div class="cap-sliders"><label><span data-cap-label="minimum"></span><output id="market-cap-min-value" for="market-cap-min"></output>` +
            `<input id="market-cap-min" type="range" min="0" max="1000" step="1" value="0" disabled></label>` +
            `<label><span data-cap-label="maximum"></span><output id="market-cap-max-value" for="market-cap-max"></output>` +
            `<input id="market-cap-max" type="range" min="0" max="1000" step="1" value="1000" disabled></label></div>` +
            `<div class="cap-bottom"><label class="cap-unknown"><input id="market-cap-unknown" type="checkbox"><span data-cap-label="includeUnknown"></span></label>` +
            `<button type="button" id="market-cap-reset" data-cap-label="reset"></button></div>` +
            `<p id="market-cap-status" class="cap-note"></p><p class="cap-note"><span data-cap-label="note"></span> <a href="https://finance.yahoo.com/" target="_blank" rel="noopener noreferrer">Yahoo Finance</a>.</p></div>`;
        if (options) container.querySelector('.stock-group').after(options);
        document.addEventListener('click', event => {
            if (container.open && !container.contains(event.target)) container.open = false;
        });
        container.addEventListener('keydown', event => {
            if (event.key === 'Escape' && container.open) {
                container.open = false;
                container.querySelector('summary').focus();
            }
        });
        const min = container.querySelector('#market-cap-min'), max = container.querySelector('#market-cap-max');
        const unknown = container.querySelector('#market-cap-unknown');
        const presets = {all: [0, Infinity], small: [0, 2e9], mid: [2e9, 1e10], large: [1e10, 1e11], mega: [1e11, Infinity]};
        function sync() {
            container.querySelectorAll('[data-cap-label]').forEach(el => el.textContent = labels[el.dataset.capLabel] || '');
            min.value = toSlider(range.min); max.value = toSlider(range.max); unknown.checked = range.includeUnknown;
            const low = usd(range.min, labels.locale), high = range.max === Infinity ? labels.any : usd(range.max, labels.locale);
            container.querySelector('#market-cap-min-value').textContent = low;
            container.querySelector('#market-cap-max-value').textContent = high;
            const currency = labels.locale === 'zh-CN' ? '' : ' USD';
            min.setAttribute('aria-valuetext', low + currency); max.setAttribute('aria-valuetext', high === labels.any ? high : high + currency);
            const regionSummary = regions.length ? regions.map(r => labels.regions[r]).join(', ') : labels.allRegions;
            container.querySelector('.filter-title').textContent = group === 'all' ? labels.filters : labels.groups[group];
            container.querySelector('summary').title = labels.filters;
            container.querySelector('#market-cap-summary').textContent = [group === 'all' ? '' : labels.filters,
                regionSummary, active(range) ? low + ' – ' + high : labels.all].filter(Boolean).join(' · ');
            container.querySelectorAll('[data-stock-group]').forEach(button => {
                const key = button.dataset.stockGroup;
                button.textContent = labels.groups[key];
                button.setAttribute('aria-pressed', String(group === key));
            });
            container.classList.toggle('cap-active', group !== 'all' || active(range) || regions.length > 0);
            container.querySelectorAll('[data-region-option]').forEach(button => {
                const key = button.dataset.regionOption;
                button.textContent = key === 'all' ? labels.allRegions : labels.regions[key];
                button.setAttribute('aria-pressed', String(key === 'all' ? !regions.length : regions.includes(key)));
            });
            container.querySelectorAll('[data-cap-preset]').forEach(button => {
                const key = button.dataset.capPreset, [a,b] = presets[key];
                button.textContent = labels[key]; button.disabled = !snapshot && !labels.indexStamp;
                button.setAttribute('aria-pressed', String(range.min === a && range.max === b));
            });
            min.disabled = max.disabled = !snapshot && !labels.indexStamp;
            container.querySelector('[data-cap-label="note"]').parentElement.hidden = !!labels.indexStamp;
            unknown.closest('label').hidden = !!labels.indexStamp;
            const stamp = snapshot ? new Date(snapshot.retrieved_at).toLocaleString(labels.locale, {timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'}) : '';
            container.querySelector('#market-cap-status').textContent = labels.indexStamp || (snapshot
                ? labels.status.replace('{n}', snapshot.available_count).replace('{missing}', snapshot.unavailable_count).replace('{time}', stamp)
                : labels.loading);
        }
        function selectGroup(next) {
            if (group === next) return;
            group = next;
            changed();
        }
        container.querySelectorAll('[data-stock-group]').forEach(button =>
            button.addEventListener('click', () => selectGroup(button.dataset.stockGroup)));
        function changed() {
            try { localStorage.setItem('portfolioStockGroup_v1', group); } catch (_) {}
            try { localStorage.setItem('marketCapRange_v1', JSON.stringify({...range, max: range.max === Infinity ? null : range.max})); } catch (_) {}
            try { localStorage.setItem('portfolioRegions_v2', JSON.stringify(regions)); } catch (_) {}
            sync(); onChange();
        }
        container.querySelectorAll('[data-region-option]').forEach(button => button.addEventListener('click', () => {
            const key = button.dataset.regionOption;
            regions = key === 'all' ? [] : regions.includes(key) ? regions.filter(r => r !== key) : REGIONS.filter(r => r === key || regions.includes(r));
            if (regions.length === REGIONS.length) regions = [];
            changed();
        }));
        min.addEventListener('input', () => {
            range.min = fromSlider(Number(min.value)); if (range.min > range.max) range.max = range.min; changed();
        });
        max.addEventListener('input', () => {
            range.max = fromSlider(Number(max.value), true); if (range.max < range.min) range.min = range.max; changed();
        });
        unknown.addEventListener('change', () => {range.includeUnknown = unknown.checked; changed();});
        container.querySelector('#market-cap-reset').addEventListener('click', () => {range = {min: 0, max: Infinity, includeUnknown: false}; regions = []; group = 'all'; changed();});
        container.querySelectorAll('[data-cap-preset]').forEach(button => button.addEventListener('click', () => {
            const [a,b] = presets[button.dataset.capPreset]; range.min = a; range.max = b; changed();
        }));
        sync();
        return {
            setQuotes(next) {quotes = next || {};},
            amount(ticker) {return impliedUsd(snapshot?.tickers[ticker], quotes[ticker]?.price);},
            calculation(ticker) {return calculation(snapshot?.tickers[ticker], quotes[ticker]?.price, labels.locale);},
            currency(ticker) {return quoteCurrency(ticker, snapshot?.tickers[ticker]?.listing_currency || '');},
            inGroup,
            clearGroup() { selectGroup('all'); },
            matchesAmount(ticker, amount) {
                return inGroup(ticker) && matchesRegions(ticker.replace(/\.([AB])$/, '-$1'), regions) && matches(amount, range);
            },
            matches(ticker, isEtf = false) {return inGroup(ticker) && matchesRegions(ticker, regions) && ((!snapshot && !isEtf) || matches(this.amount(ticker), range, isEtf));},
            setLabels(next) {labels = next; sync();},
            setSnapshot(next) {
                if (next?.schema_version !== 3 || next.source !== 'Yahoo Finance' || next.currency !== 'USD' || !next.tickers || !Number.isFinite(Date.parse(next.retrieved_at))) return false;
                if (snapshot && Date.parse(next.retrieved_at) <= Date.parse(snapshot.retrieved_at)) return false;
                const entries = Object.entries(next.tickers);
                if (!entries.length || entries.some(([,entry]) => entry?.market_cap_usd != null && !valid(impliedUsd(entry)))) return false;
                snapshot = next; sync(); return true;
            }
        };
    }
    const api = {valid, usd, shortUsd, impliedUsd, calculation, quoteCurrency, fromSlider, toSlider, matches, loadRange, regionForTicker, loadRegions, matchesRegions, loadStockGroup, matchesGroup, create};
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.MarketCaps = api;
})(typeof window !== 'undefined' ? window : globalThis);
