document.addEventListener('DOMContentLoaded', () => {
    // Leave the whole sticky navigation visible above search jumps and page links.
    const navigation = document.querySelector('.site-navigation');
    if (navigation && window.ResizeObserver) {
        new ResizeObserver(([entry]) => {
            if (entry.contentRect.height) {
                document.documentElement.style.setProperty('--navigation-height', Math.ceil(entry.contentRect.height) + 'px');
            }
        }).observe(navigation);
    }

    // Determine the columns based on requirements.
    // The "2027-28 P/E" composite column was retired in favour of four
    // explicit fiscal-year target-price columns (FY2027 through FY2030).
    // All four are desktop-only — mobile hides them via the @media rule
    // in styles.css. The mobile Cycle/P-E toggle that previously gave
    // phones access to the P/E value is also gone (its source column no
    // longer exists, and FY targets are richer than one toggle can carry).
    // Six-quarter window; roll on Jan/Apr/Jul/Oct 1 (see CLAUDE.md).
    const QUARTER_COLS = [
        "Q1 2027", "Q2 2027", "Q3 2027", "Q4 2027", "Q1 2028", "Q2 2028"
    ];
    // The ~1-year-forward quarter that drives Upside + EV Upside (tinted in the UI).
    // Four quarters ahead of the first displayed quarter, including the January 2027 roll.
    const TARGET_QUARTER = "Q1 2028";
    const MARKET_CAP = 'Market Cap';
    const simpleCols = [
        "_chart", "Ticker", MARKET_CAP, "EV Upside", "_upsideMix", "Base",
        "Change %", "Current Price", "Upside",
        ...QUARTER_COLS
    ];

    // Taiwan listings use numeric exchange codes, so show stable English
    // company names in the English table instead of mixed Chinese/English
    // workbook labels. Canonical tickers remain unchanged for quotes,
    // charts, watchlists, sorting, and deep-dive routing.
    const TAIWAN_ENGLISH_NAMES = Object.freeze({
        '8147.TWO': 'Nextronics Engineering',
        '2492.TW': 'Walsin Technology',
        '6451.TW': 'ShunSin Technology',
        '3363.TWO': 'FOCI',
        '2337.TW': 'Macronix',
        '3105.TW': 'Win Semiconductors',
        '3006.TW': 'Elite Semiconductor Microelectronics Technology',
        '4977.TW': 'PCL Technologies',
        '3711.TW': 'ASE Technology',
        '6830.TWO': 'MSScorps',
        '2454.TW': 'MediaTek'
    });

    // === Valuation multiple ============================================
    // The book is modelled at a 20x baseline: every quarterly target in
    // data.js is a 20x number. The selector lets a visitor re-price the
    // whole table at 25x or 30x, which is simply a proportional scaling of
    // every target (25/20 = 1.25, 30/20 = 1.5).
    //
    // Scaling is applied at RENDER time, never to the stored rows. That
    // matters because the live-price poll rewrites Current Price / Upside /
    // EV Upside in place every ~30s; if we mutated the rows the poll would
    // fight the multiple (and compound it on every tick). Keeping data.js
    // as the immutable 20x baseline means the poll refreshes the baseline
    // and the multiple is re-derived cleanly on each render.
    const MULTIPLE_STORAGE_KEY = 'targetMultiple_v1';
    const BASE_MULTIPLE = 20;                 // what data.js targets represent
    const MULTIPLE_CHOICES = [20, 25, 30];
    let targetMultiple = (() => {
        const stored = parseInt(localStorage.getItem(MULTIPLE_STORAGE_KEY), 10);
        return MULTIPLE_CHOICES.indexOf(stored) !== -1 ? stored : BASE_MULTIPLE;
    })();
    // 20x -> 1.0, 25x -> 1.25, 30x -> 1.5
    const multipleFactor = () => targetMultiple / BASE_MULTIPLE;

    const personalBases = window.PersonalBase.create();
    let displayRows = [];

    // Class-based sizing keeps the new split column independent of position.
    function colExtraClasses(col) {
        if (col === MARKET_CAP) return ' col-market-cap';
        if (col === '_upsideMix') return ' col-upside-mix';
        const qi = QUARTER_COLS.indexOf(col);
        if (qi === -1) return '';
        return ` col-q${col === TARGET_QUARTER ? ' q-target' : ''}`;
    }

    // Format a quarterly target-price value for display. These columns hold
    // raw computed floats (e.g. 168.36706731), so round adaptively by
    // magnitude — big numbers stay compact (k/m/b), small numbers keep
    // enough precision — matching the bare, currency-implied Price style.
    // (parseLooseNumber / compactPriceString are hoisted function decls.)
    function formatQuarterPrice(value) {
        const n = parseLooseNumber(value);
        if (!isFinite(n)) return compactPriceString(value);
        const a = Math.abs(n);
        if (a >= 1e5) return compactPriceString(String(Math.round(n)));
        if (a >= 1000) return Math.round(n).toLocaleString('en-US');
        if (a >= 100) return String(Math.round(n));
        if (a >= 10) return n.toFixed(1);
        if (a >= 1) return n.toFixed(2);
        return n.toFixed(3);
    }

    // Per-row cache: % change vs TODAY'S price for every quarter column.
    // Every quarter compares its target price to the current price, so sorting
    // any quarter ranks stocks by total upside from here to that point in time.
    // Because every badge now depends on Current Price, the live-price poll
    // must reset this cache when it patches prices (see applyLiveData) — else
    // the badges would freeze at their page-load values. The valuation-multiple
    // selector invalidates it for the same reason. Hence `let`, not const.
    let _qPctCache = new WeakMap();
    function quarterPctChanges(row) {
        if (_qPctCache.has(row)) return _qPctCache.get(row);
        const price = parseLooseNumber(row['Current Price']);
        const k = multipleFactor();
        const prices = QUARTER_COLS.map(q => parseLooseNumber(row[q]) * k);
        const pcts = new Map();
        if (isFinite(price) && price > 0) {
            for (let i = 0; i < prices.length; i++) {
                const cur = prices[i];
                if (!isFinite(cur) || cur <= 0) continue;
                pcts.set(QUARTER_COLS[i], (cur / price - 1) * 100);
            }
        }
        _qPctCache.set(row, pcts);
        return pcts;
    }

    // === Multiple-aware metric derivation ===============================
    // Upside and EV Upside are stored at the 20x baseline. At 25x/30x we
    // re-derive them rather than scaling the stored figure, because only
    // Upside is proportional to the target:
    //
    //   Upside(k) = k·T/P                       -> scales linearly
    //   EV(k)     = Base × k·T/P − 100          -> risk-adjusted multiple
    //
    // Always derive both displayed values from the row's CURRENT target,
    // Base, and price. A main-branch deploy can publish a new quarterly
    // target several minutes before the live-prices branch refreshes. Using
    // live.json's previously derived Upside/EV fields during that window
    // made rows contradict themselves (SKHY showed target 375 and price 199,
    // but stale 1.3x Upside based on its former target 250).
    function scaledUpside(row) {
        const k = multipleFactor();
        const price = parseLooseNumber(row['Current Price']);
        const tgt = parseLooseNumber(row[TARGET_QUARTER]);
        if (!isFinite(price) || price <= 0 || !isFinite(tgt)) return row['Upside'];
        return (k * tgt / price).toFixed(1) + 'x';
    }
    function scaledEvUpside(row) {
        const k = multipleFactor();
        if (row._synthetic?.ev_method === 'weighted') {
            const weighted = window.SyntheticPortfolios.evUpside(row, displayRows, parseLooseNumber, TARGET_QUARTER, k);
            const ratio = k * parseLooseNumber(row[TARGET_QUARTER]) / parseLooseNumber(row['Current Price']);
            return window.PersonalBase.syntheticEV(row, weighted, ratio);
        }
        const price = parseLooseNumber(row['Current Price']);
        const tgt = parseLooseNumber(row[TARGET_QUARTER]);
        // Index and global targets already include the modeled scenario weights.
        if (row._research) return price > 0 && Number.isFinite(tgt) ? 100 * (k * tgt / price - 1) : undefined;
        const base = parseFloat(row['Base']);
        if (!isFinite(price) || price <= 0 || !isFinite(tgt) || isNaN(base)) {
            return row['EV Upside'];
        }
        return Math.round(base * (k * tgt / price) - 100);
    }

    function upsideMix(row) {
        return window.UpsideBreakdown.calculate(
            parseLooseNumber(row['Current Price']),
            parseLooseNumber(row[QUARTER_COLS[0]]),
            parseLooseNumber(row[TARGET_QUARTER]), multipleFactor());
    }
    function forecastText(row, value) {
        if (typeof value === 'number' && !Number.isFinite(value)) return '—';
        return row?._research && row._currency === 'USD' && Number.isFinite(value)
            ? window.ResearchRoster.dollars(value) : formatQuarterPrice(value);
    }
    // The price equivalent of the same Base-weighted EV score shown on cards.
    // Never derive this from the rounded one-decimal badge or the unweighted target.
    function cardPriceTarget(row) {
        if (row._research) return Number.isFinite(row[TARGET_QUARTER])
            ? forecastText(row, row[TARGET_QUARTER] * multipleFactor()) : '—';
        const price = parseLooseNumber(row['Current Price']);
        const ev = parseLooseNumber(scaledEvUpside(row));
        return isFinite(price) && price > 0 && isFinite(ev)
            ? formatQuarterPrice(price * (1 + ev / 100)) : '—';
    }

    function targetCalculation(row, target, currency) {
        const price = parseLooseNumber(row['Current Price']);
        if (target === '—' || !(price > 0)) return '';
        if (row._research) return (currentLang === 'zh-CN' ? '研究参考价' : 'Research reference price') +
            ' · ' + row._referenceDate + ' · ' + compactPriceString(price) + ' ' + currency;
        const amount = number => [number, currency].filter(Boolean).join(' ');
        if (row._synthetic?.ev_method === 'weighted') {
            const multiple = 1 + scaledEvUpside(row) / 100;
            return tr(row._baseCustom ? 'target_math_etf_custom' : 'target_math_etf', {
                price: amount(formatQuarterPrice(price)), multiple: Number(multiple.toFixed(4)) + '×', target: amount(target)
            });
        }
        const forecast = parseLooseNumber(row[TARGET_QUARTER]) * multipleFactor();
        if (!Number.isFinite(forecast) || !Number.isFinite(parseFloat(row.Base))) return '';
        return tr('target_math', {quarter: currentLang === 'zh-CN' ? window.Mandarin.quarter(TARGET_QUARTER) : TARGET_QUARTER, forecast: amount(formatQuarterPrice(forecast)),
            base: String(parseFloat(row.Base)), target: amount(target)});
    }

    // Display-only aliases. The underlying data keys stay as the Excel column names so
    // data lookups, sorting, and `update_data.py` regeneration all keep working.
    const displayNames = {
        "Current Price": "Price",
        "Change %": "Chg%",
        "EV Upside": "EVUp",
        "_upsideMix": "UpsideMix",
    };
    // Short quarter headers: "Q1 2027" -> "Q1'27".
    QUARTER_COLS.forEach(q => {
        const [qq, yy] = q.split(" ");
        displayNames[q] = `${qq}'${yy.slice(2)}`;
    });

    // Explanatory sub-captions rendered above specific column headers. The
    // first two FY columns get them because the relationship between
    // "today's fair value" and "FY2027" isn't obvious without the
    // 12-months-forward-looking framing. Mapping is col -> I18N key so
    // the strings translate alongside the rest of the chrome.
    const COL_CAPTION_KEYS = {
        "EV Upside": "caption_EVUp",
        "_upsideMix": "caption_UpsideMix",
    };

    // === Logo URL overrides for non-US tickers ===
    // FMP's /image-stock/ endpoint that we use by default for ticker logos
    // only carries US listings. Everything else falls through to the
    // colored letter avatar — fine as a fallback, but bland for
    // recognizable global companies like Samsung, TSMC, BE Semiconductor.
    //
    // Two logo sources, in priority order per ticker:
    //   1. TradingView's symbol-logo CDN: `https://s3-symbol-logo.tradingview.com/<slug>--big.svg`
    //      - SVG, scales perfectly at our 22 px / 14 px avatar sizes
    //      - CORS open (`Access-Control-Allow-Origin: *`)
    //      - Slug must match TradingView's internal logoid for the company;
    //        ranges from `apple` to `lpkf-laser-and-electronics`. There's no
    //        public way to compute the slug from a ticker — verify by hitting
    //        `https://s3-symbol-logo.tradingview.com/<guess>--big.svg` (200
    //        means found, 403 means wrong slug).
    //   2. Clearbit's free logo CDN: `https://logo.clearbit.com/<domain>`
    //      - PNG, 200×200, requires the company's official web domain
    //      - Fallback for tickers whose TradingView slug I couldn't find
    //
    // To add a new entry: try TradingView first (use the URL test above),
    // fall back to Clearbit with the official domain. If neither works,
    // the colored letter avatar shows through and the site still looks fine.
    const LOGO_OVERRIDES = {
        // === TradingView (preferred — vector logos, scale perfectly) ===
        // Korea
        '005930.KS': 'https://s3-symbol-logo.tradingview.com/samsung--big.svg',
        // Sweden
        'SIVE.ST':   'https://s3-symbol-logo.tradingview.com/sivers-semiconductors-ab--big.svg',
        // Germany
        'LPK.DE':    'https://s3-symbol-logo.tradingview.com/lpkf-laser-and-electronics--big.svg',
        'AIXA.DE':   'https://s3-symbol-logo.tradingview.com/aixtron--big.svg',
        'M7U.DE':    'https://s3-symbol-logo.tradingview.com/manz-ag--big.svg',
        // France
        'SOI.PA':    'https://s3-symbol-logo.tradingview.com/soitec--big.svg',
        'ALRIB':     'https://s3-symbol-logo.tradingview.com/riber-sa--big.svg',
        // Netherlands
        'BESI.AS':   'https://s3-symbol-logo.tradingview.com/be-semiconductor-industries--big.svg',
        // UK
        'IQE.L':     'https://s3-symbol-logo.tradingview.com/iqe-plc--big.svg',
        // Switzerland
        'AMS.SW':    'https://s3-symbol-logo.tradingview.com/ams-osram--big.svg',
        // Denmark
        'NKT':       'https://s3-symbol-logo.tradingview.com/nkt-a-s--big.svg',
        // Belgium / Euronext (X-FAB is Belgian, lists on Euronext Paris)
        'XFAB':      'https://s3-symbol-logo.tradingview.com/x-fab-silicon-foundries-se--big.svg',
        // Australia
        'EOS.AX':    'https://s3-symbol-logo.tradingview.com/eos--big.svg',
        // Taiwan
        '2330.TW':   'https://s3-symbol-logo.tradingview.com/taiwan-semiconductor--big.svg',  // TSMC
        '2337.TW':   'https://s3-symbol-logo.tradingview.com/macronix-international--big.svg',
        '3037.TW':   'https://s3-symbol-logo.tradingview.com/unimicron-technology--big.svg',
        '3105.TW':   'https://s3-symbol-logo.tradingview.com/win-semiconductors--big.svg',
        '2492.TW':   'https://s3-symbol-logo.tradingview.com/walsin-technology--big.svg',
        '4977.TW':   'https://s3-symbol-logo.tradingview.com/pcl--big.svg',                   // PCL Technologies (PCL-KY)
        '3163.TWO':  'https://s3-symbol-logo.tradingview.com/browave--big.svg',
        '3363.TWO':  'https://s3-symbol-logo.tradingview.com/foci-fiber-optic-communications--big.svg',
        '5289.TWO':  'https://s3-symbol-logo.tradingview.com/innodisk--big.svg',
        '6830.TWO':  'https://s3-symbol-logo.tradingview.com/msscorps-co-ltd--big.svg',       // MSScorps
        '8147.TWO':  'https://s3-symbol-logo.tradingview.com/nextronics-engineering--big.svg',
        '285A.T':    'https://s3-symbol-logo.tradingview.com/kioxia--big.svg',

        // === Clearbit (fallback — couldn't find TradingView slug) ===
        '000660.KS': 'https://logo.clearbit.com/skhynix.com',
        'FTC.L':     'https://logo.clearbit.com/filtronic.com',
        '1888.HK':   'https://logo.clearbit.com/kingboard.com',
        '6451.TW':   'https://logo.clearbit.com/shunsin.com',                                  // ShunSin Technology

        // === No logo found — letter avatar falls through ===
        //   3081.TWO  LandMark Optoelectronics — no TradingView slug or known web domain
        //   8027.TWO  E&R Engineering          — same
    };

    // === I18N ============================================================
    // Translates the UI chrome (titles, buttons, headers, modal copy, etc.)
    // when the user picks a non-English flag. The data-block contents
    // (Name, Key Thesis, etc.) are translated upstream by update_data.py
    // and live under fullData['zh-CN'] etc. — those don't go through here.
    const I18N = {
        'en': {
            news_carousel_label: "News bulletins",
            news_browse: "Swipe left or right to browse news",
            news_previous: "Previous bulletin",
            news_next: "Next bulletin",
            news_pause: "Pause scrolling headlines",
            news_play: "Resume scrolling headlines",
            news_collapse: "Collapse news",
            news_expand: "Expand news",
            news_short: "News",
            news_position: "Bulletin {n} of {total}",
            news_slide: "slide",
            news_starred: "Starred",
            news_starred_only: "Starred news only",
            news_no_stars: "Star a stock to see its news here.",
            news_no_matches: "No bulletins for your starred stocks.",
            news_no_headlines: "No company bulletins.",
            oct7_news_label: "Portfolio update",
            oct7_news_title: "58 new stocks added; SKHY Base rises to 99",
            oct7_news_date: "Posted 7 Oct 2026, 5:20 pm EDT",
            oct7_news_story: "A major expansion of the dashboard: <strong>58 new stocks have been added</strong> from the latest master Excel. Coverage grows from <strong>131 to 189 stocks</strong>, plus the custom DRAM ETF row, for <strong>190 names in the table</strong>. No stocks were removed.",
            oct7_news_skhy: "<strong>SKHY Base: 93 &rarr; 99.</strong> Its EV Upside now uses the updated Base score with the existing Q4 2027 target and current share price.",
            oct7_news_added: "58 newly added stocks",
            oct7_news_note: "All additions are in the main stock list. Scroll within this bulletin to browse the full list below. This is a dated announcement; live prices continue to update.",
            rollover_news_label: "Quarterly roll-forward",
            rollover_news_title: "Upside &amp; EV Upside now use Q4 2027",
            rollover_news_date: "Posted 30 Sep 2026, 10:51 pm EDT",
            rollover_news_intro: "As Q3 ends and Q4 begins on October 1, we have rolled the reference quarter for <strong>Upside and EV Upside from Q3 2027 to Q4 2027</strong>. This keeps the dashboard focused roughly 12 months ahead. The change was applied on September 30, just ahead of the new quarter.",
            rollover_news_upside: "<strong>Upside:</strong> Q4 2027 target price divided by the current share price.",
            rollover_news_ev: "<strong>EV Upside:</strong> Uses the same Q4 2027 target and current share price, with the existing Base-score weighting.",
            rollover_news_context: "Figures can change because we are looking one quarter further ahead, not necessarily because a company&rsquo;s outlook has been upgraded. The roll-forward itself does not change Base scores or quarterly forecasts.",
            rollover_news_next: "Next planned roll-forward: January 1, 2027.",
            model_news_label: "Model update",
            model_news_title: "September 28&ndash;30: Q3 2027 model-ceiling changes",
            model_news_date: "Posted 30 Sep 2026, 11:45 am EDT",
            model_news_note: "Scroll within this bulletin for all 10 updates. Percentages are changes to model ceilings, not share-price returns.",
            model_news_lite: "<strong>LITE <span class=\"news-revision\">+15.15%</span>:</strong> Added a 30% probability-weighted scenario for substantially higher optical circuit switching revenue.",
            model_news_mediatek: "<strong>MediaTek (2454.TW) <span class=\"news-revision\">+9.34%</span>:</strong> Incorporated a 30% probability-weighted uplift from higher custom AI chip revenue forecasts.",
            model_news_nrgv: "<strong>NRGV <span class=\"news-revision\">+5.96%</span>:</strong> Added probability-weighted earnings from acquired Goshe power projects, allowing for associated costs.",
            model_news_nbis: "<strong>NBIS <span class=\"news-revision\">+5.75%</span>:</strong> Incorporated October&rsquo;s 20% GPU pricing increase and two assumed 15% increases in 2027.",
            model_news_sivers: "<strong>Sivers (SIVE.ST) <span class=\"news-revision\">+2.36%</span>:</strong> Raised customer-conversion probabilities as emerging optical architectures strengthen demand for its lasers.",
            model_news_lpkf: "<strong>LPKF (LPK.DE) <span class=\"news-revision\">+2.13%</span>:</strong> Higher probability-weighted glass-substrate tool capture outweighed the modeled production delay.",
            model_news_aaoi: "<strong>AAOI <span class=\"news-revision\">+1.29%</span>:</strong> Added probability-weighted higher 800G/1.6T utilization while retaining existing capacity and pricing assumptions.",
            model_news_avgo: "<strong>Broadcom (AVGO) <span class=\"news-revision\">+1.09%</span>:</strong> Incorporated a 25% probability-weighted uplift from higher AI semiconductor revenue forecasts.",
            model_news_amd: "<strong>AMD <span class=\"news-revision news-revision-negative\">&minus;0.96%</span>:</strong> Added estimated acquisition-related share dilution without increasing operating forecasts.",
            model_news_micron: "<strong>Micron (MU) <span class=\"news-revision news-revision-neutral\">0%</span>:</strong> Stronger supply-agreement coverage raised the artifact Base from 88 to 90, while its ceiling and Excel Base of 99 stayed unchanged.",
            portfolio_news_label: "Portfolio update",
            portfolio_news_title: "10 new stocks; Kioxia Base 90, META Base 99",
            portfolio_news_date: "Posted 21 Sep 2026, 2:13 pm EDT",
            portfolio_news_story: "Coverage has expanded from <strong>108 to 118 stocks</strong>, with quarterly forecasts added for the 10 companies below. Kioxia and META also have updated Base scores.",
            portfolio_news_scores: "Base-score changes",
            portfolio_news_score_basis: "Previous &rarr; Updated",
            portfolio_news_kioxia: "Kioxia",
            portfolio_news_meta: "Meta Platforms",
            portfolio_news_added: "10 newly added stocks",
            portfolio_news_note: "Scores shown are the values recorded for this announcement.",
            news_label: "News bulletin",
            news_title: "Higher NAND forecasts lift model ceilings",
            news_date: "Posted 20 Sep 2026, 10:52 pm EDT",
            news_updated: "Updated 21 Sep 2026, 12:38 am EDT",
            news_story: "TrendForce has updated its NAND price forecast. <strong>3Q26 up 18&ndash;23%</strong> (vs up 10&ndash;15% prior); <strong>4Q26 up 15&ndash;20%</strong> (vs up 0&ndash;5% prior). These higher NAND forecasts drive the increases in our model ceilings below.",
            news_ceilings: "Resulting Q3 2027 ceiling revisions",
            news_basis: "20&times; baseline &middot; Previous &rarr; Updated",
            news_region: "Five company ceiling revisions",
            news_kioxia: "Kioxia",
            news_samsung: "Samsung",
            news_hynix: "SK Hynix",
            news_micron: "Micron",
            news_scroll: "Swipe or scroll to see all five companies &rarr;",
            news_note: "Ceilings corrected after model recalculation. Percentages compare with the original pre-news ceilings, not live prices. Fixed at 20&times;.",
            columns_btn: 'Columns ▼',
            hint_text: 'Click any stock symbol <span class="hint-arrow">↗</span> to see its deep-dive analysis',
            col_Ticker: 'Ticker',
            col_Total: 'Total',
            col_EVUp: 'EV Upside',
            col_UpsideMix: 'Upside Driver',
            mix_r: 'Re-Rate',
            mix_g: 'Growth',
            mix_balanced: 'Each',
            mix_na: 'No positive target upside, or missing data',
            caption_UpsideMix: 'Re-rating / Growth: price-to-target only; no Base score or EV weighting. A model-implied mix of two sequential percentage moves, not additive shares of total return or a causal earnings attribution. Re-rating = max(0, first displayed quarter / current price − 1); growth = max(0, active target quarter / first quarter − 1). Normalize the two to 100%. Example: 100 → 250 → 375 gives 150% and 50%, hence 75% / 25%. If the first quarter is at/below price but the target is above price: 0% / 100%. No positive target upside or missing data: —. Uses live price and the selected multiple. Sorts by growth share.',
            col_Base: 'Base',
            col_Entry: 'Entry',
            col_Price: 'Price',
            'col_Chg%': 'Chg%',
            col_Upside: 'Upside',
            col_FY27: "FY'27",
            col_FY28: "FY'28",
            col_FY29: "FY'29",
            col_FY30: "FY'30",
            caption_FY27: 'Markets price ~12 months ahead — fair value today',
            caption_FY28: 'Implied fair value ~1 year from now',
            caption_EVUp: 'EV Upside uses the ' + TARGET_QUARTER + ' target and current price. Displayed multiple = (Base / 100) × (target / price), including the selected valuation multiple. e.g. 4.3x ≈ 330% expected upside. Below 1.0x means a negative probability-weighted return. DRAM instead uses the weighted average of its holdings’ EV Upside scores.',
            archive_show: 'Show research archive ({n})',
            archive_hide: 'Hide research archive',
            modal_updated: 'Analysis updated {date}',
            asof_label: 'As of',
            trim_flag_tip: 'Trading above its 1-year target — trim signal',
            dive_prev: 'Previous deep dive',
            dive_next: 'Next deep dive',
            mode_basic: 'Basic',
            mode_adv: 'ADV',
            ev_group: 'Target',
            ev_today: 'Today',
            ev_1year: '2027',
            modal_loading: 'Loading…',
            modal_dive_suffix: '— Deep Dive',
            modal_no_dive: 'No deep-dive on file for {ticker} yet.',
            modal_more_coming: 'More tickers will be added soon.',
            modal_close_label: 'Close deep dive',
            pdf_open: 'Open PDF',
            pdf_hint: 'If the preview does not display, open the PDF in a new tab.',
            hint_dismiss_label: 'Dismiss tip',
            mult_label: 'Multiple',
            mult_name_20: 'Base', mult_name_25: 'Bull', mult_name_30: 'Bull+',
            mult_tip_20: 'Base — targets as modelled',
            mult_tip_25: 'Bull — every target 25% above Base',
            mult_tip_30: 'Bull+ — every target 50% above Base',
            mult_banner: '{scenario} targets — {p}% above Base',
            watchlist_label: 'Watchlist',
            watchlist_btn: 'Starred',
            watchlist_add: 'Add to watchlist',
            watchlist_hold: 'On watchlist · Mark as a holding',
            watchlist_remove: 'In portfolio · Remove star',
            watchlist_colors: 'Gold for watchlist · Red for portfolio',
            watchlist_show: 'Show only starred stocks',
            watchlist_showing: 'Showing starred only — click to show all',
            watchlist_empty_tip: 'Star a stock to build your watchlist',
            watchlist_empty: 'No starred stocks yet — tap the ☆ next to any ticker to add it.',
            watchlist_no_match: 'None of your starred stocks match the other active filters.',
            no_rows: 'No stocks match the current filters.',
            modal_chart_suffix: '— Chart',
            modal_chart_close_label: 'Close chart',
            chart_btn_label: 'Open chart',
            chart_no_symbol: 'No TradingView mapping available for {ticker}.',
            chart_open_in_tv: 'Open in TradingView ↗',
            tv_commission: '1amInvesting may earn a commission if you subscribe through our TradingView links.',
            search_placeholder: 'Search deep-dives…',
            search_no_results: 'No matching deep-dive.',
            live_label: 'Live',
        },
        'zh-CN': {
            news_carousel_label: "\u65b0\u95fb\u516c\u544a",
            news_browse: "\u5de6\u53f3\u6ed1\u52a8\u6d4f\u89c8\u65b0\u95fb",
            news_previous: "\u4e0a\u4e00\u6761\u516c\u544a",
            news_next: "\u4e0b\u4e00\u6761\u516c\u544a",
            news_pause: "暂停滚动标题",
            news_play: "继续滚动标题",
            news_collapse: "\u6536\u8d77\u65b0\u95fb",
            news_expand: "\u5c55\u5f00\u65b0\u95fb",
            news_short: "新闻",
            news_position: "\u7b2c {n} \u6761\uff0c\u5171 {total} \u6761",
            news_slide: "\u5e7b\u706f\u7247",
            news_starred: "自选",
            news_starred_only: "只看自选股新闻",
            news_no_stars: "收藏股票后，即可在此查看相关消息。",
            news_no_matches: "自选股暂无简报。",
            news_no_headlines: "暂无公司简报。",
            oct7_news_label: "股票覆盖更新",
            oct7_news_title: "新增 58 只股票；SKHY 基础分升至 99",
            oct7_news_date: "发布于 2026年10月7日 17:20 EDT",
            oct7_news_story: "本次大幅扩展股票覆盖：根据最新主 Excel，<strong>新增 58 只股票</strong>。覆盖从 <strong>131 只增至 189 只股票</strong>，另含自定义 DRAM ETF，主表共 <strong>190 个标的</strong>。没有移除股票。",
            oct7_news_skhy: "<strong>SKHY 基础分：93 &rarr; 99。</strong> 概率加权上涨空间使用更新后的基础分、现行 2027 年第四季度目标价及当前股价计算。",
            oct7_news_added: "新增的 58 只股票",
            oct7_news_note: "所有新增股票均已列入主表。在本公告内滚动可查看下方完整名单。这是有日期的更新记录，实时股价仍持续刷新。",
            rollover_news_label: "季度滚动更新",
            rollover_news_title: "Upside 与 EV Upside 现以2027年第四季度为基准",
            rollover_news_date: "发布：2026年9月30日 22:51 EDT",
            rollover_news_intro: "随着第三季度结束、10月1日进入第四季度，我们已将<strong>Upside 与 EV Upside 的参考季度从2027年第三季度滚动至第四季度</strong>，使看板继续聚焦约12个月后的前景。本次调整已于9月30日提前实施。",
            rollover_news_upside: "<strong>Upside：</strong>2027年第四季度目标价除以当前股价。",
            rollover_news_ev: "<strong>EV Upside：</strong>采用相同的2027年第四季度目标价和当前股价，沿用现有基础分加权方法。",
            rollover_news_context: "数值可能因预测参考期向后延伸一个季度而变化，并不一定代表公司前景获得上调。本次滚动调整本身不改变基础分或各季度预测。",
            rollover_news_next: "下一次计划滚动更新：2027年1月1日。",
            model_news_label: "模型更新",
            model_news_title: "9月28–30日：2027年第三季度模型目标价调整",
            model_news_date: "发布：2026年9月30日 11:45 EDT",
            model_news_note: "在本公告内滚动查看全部10项更新。百分比代表模型目标价的变化，而非股价回报。",
            model_news_lite: "<strong>LITE <span class=\"news-revision\">+15.15%</span>：</strong>加入一个按30%概率加权的情景，反映光电路交换收入显著上升的可能性。",
            model_news_mediatek: "<strong>联发科 (2454.TW) <span class=\"news-revision\">+9.34%</span>：</strong>基于更高的定制AI芯片收入预测，计入按30%概率加权的上调。",
            model_news_nrgv: "<strong>NRGV <span class=\"news-revision\">+5.96%</span>：</strong>计入所收购Goshe发电项目按概率加权的盈利，并扣除相关成本。",
            model_news_nbis: "<strong>NBIS <span class=\"news-revision\">+5.75%</span>：</strong>计入10月GPU价格上涨20%，以及假设2027年两次各15%的提价。",
            model_news_sivers: "<strong>Sivers (SIVE.ST) <span class=\"news-revision\">+2.36%</span>：</strong>新兴光学架构增强其激光器需求，因此上调客户转化概率。",
            model_news_lpkf: "<strong>LPKF (LPK.DE) <span class=\"news-revision\">+2.13%</span>：</strong>按概率加权的玻璃基板设备业务获取提升，超过模型中投产延迟的影响。",
            model_news_aaoi: "<strong>AAOI <span class=\"news-revision\">+1.29%</span>：</strong>计入按概率加权的更高800G/1.6T产能利用率，同时保留原有产能和定价假设。",
            model_news_avgo: "<strong>博通 (AVGO) <span class=\"news-revision\">+1.09%</span>：</strong>基于更高的AI半导体收入预测，计入按25%概率加权的上调。",
            model_news_amd: "<strong>AMD <span class=\"news-revision news-revision-negative\">−0.96%</span>：</strong>加入收购相关的预计股权稀释，未上调经营预测。",
            model_news_micron: "<strong>美光 (MU) <span class=\"news-revision news-revision-neutral\">0%</span>：</strong>更高的供应协议覆盖率使研究报告基础分从88升至90，目标价和工作簿基础分99保持不变。",
            portfolio_news_label: "\u80a1\u7968\u8986\u76d6\u66f4\u65b0",
            portfolio_news_title: "\u65b0\u589e10\u53ea\u80a1\u7968\uff1b\u94e0\u4fa0\u57fa\u7840\u520690\uff0cMETA\u57fa\u7840\u520699",
            portfolio_news_date: "\u53d1\u5e03\uff1a2026\u5e749\u670821\u65e5 14:13 EDT",
            portfolio_news_story: "\u80a1\u7968\u8986\u76d6\u8303\u56f4\u4ece <strong>108\u53ea\u6269\u5927\u81f3118\u53ea</strong>\uff0c\u4e0b\u65b910\u5bb6\u516c\u53f8\u5747\u5df2\u52a0\u5165\u5b63\u5ea6\u9884\u6d4b\u3002\u94e0\u4fa0\u548c META \u7684\u57fa\u7840\u5206\u4e5f\u5df2\u66f4\u65b0\u3002",
            portfolio_news_scores: "\u57fa\u7840\u5206\u8c03\u6574",
            portfolio_news_score_basis: "\u539f\u503c &rarr; \u66f4\u65b0\u503c",
            portfolio_news_kioxia: "\u94e0\u4fa0",
            portfolio_news_meta: "Meta Platforms",
            portfolio_news_added: "\u65b0\u589e\u768410\u53ea\u80a1\u7968",
            portfolio_news_note: "\u6b64\u5904\u5c55\u793a\u672c\u6b21\u516c\u544a\u53d1\u5e03\u65f6\u7684\u8bc4\u5206\u3002",
            news_label: "\u65b0\u95fb\u516c\u544a",
            news_title: "NAND \u4ef7\u683c\u9884\u6d4b\u4e0a\u8c03\uff0c\u63a8\u52a8\u6a21\u578b\u76ee\u6807\u4ef7\u4e0a\u5347",
            news_date: "\u53d1\u5e03\uff1a2026\u5e749\u670820\u65e5 22:52 EDT",
            news_updated: "\u66f4\u65b0\uff1a2026\u5e749\u670821\u65e5 00:38 EDT",
            news_story: "TrendForce \u5df2\u4e0a\u8c03 NAND \u4ef7\u683c\u9884\u6d4b\uff1a<strong>2026\u5e74\u7b2c\u4e09\u5b63\u5ea6\u4e0a\u6da8 18&ndash;23%</strong>\uff08\u6b64\u524d\u4e3a\u4e0a\u6da8 10&ndash;15%\uff09\uff1b<strong>\u7b2c\u56db\u5b63\u5ea6\u4e0a\u6da8 15&ndash;20%</strong>\uff08\u6b64\u524d\u4e3a\u4e0a\u6da8 0&ndash;5%\uff09\u3002\u66f4\u9ad8\u7684 NAND \u4ef7\u683c\u9884\u6d4b\u63a8\u52a8\u4e86\u4e0b\u65b9\u6a21\u578b\u76ee\u6807\u4ef7\u7684\u4e0a\u8c03\u3002",
            news_ceilings: "\u7531\u6b64\u4e0a\u8c03\u7684 2027\u5e74\u7b2c\u4e09\u5b63\u5ea6\u76ee\u6807\u4ef7",
            news_basis: "20&times; \u57fa\u51c6\u4f30\u503c &middot; \u539f\u503c &rarr; \u66f4\u65b0\u503c",
            news_region: "\u4e94\u5bb6\u516c\u53f8\u76ee\u6807\u4ef7\u8c03\u6574",
            news_kioxia: "\u94e0\u4fa0",
            news_samsung: "\u4e09\u661f\u7535\u5b50",
            news_hynix: "SK \u6d77\u529b\u58eb",
            news_micron: "\u7f8e\u5149",
            news_scroll: "\u5de6\u53f3\u6ed1\u52a8\u6216\u6eda\u52a8\uff0c\u67e5\u770b\u5168\u90e8\u4e94\u5bb6\u516c\u53f8 &rarr;",
            news_note: "\u6a21\u578b\u91cd\u65b0\u8ba1\u7b97\u540e\u5df2\u4fee\u6b63\u76ee\u6807\u4ef7\u3002\u767e\u5206\u6bd4\u4ee5\u672c\u6b21\u65b0\u95fb\u524d\u7684\u539f\u59cb\u76ee\u6807\u4ef7\u4e3a\u57fa\u51c6\uff0c\u5e76\u975e\u76f8\u8f83\u5b9e\u65f6\u80a1\u4ef7\u7684\u6da8\u5e45\u3002\u56fa\u5b9a\u4f7f\u7528 20&times; \u4f30\u503c\u3002",
            columns_btn: '列 ▼',
            hint_text: '点击股票代码 <span class="hint-arrow">↗</span> 查看深度分析',
            col_Ticker: '代码',
            col_Total: '总分',
            col_EVUp: '概率加权上涨空间',
            col_UpsideMix: '上涨驱动',
            mix_r: '重估',
            mix_g: '增长',
            mix_balanced: '各占',
            mix_na: '目标无正向上涨空间，或数据缺失',
            caption_UpsideMix: '重估 / 增长：仅使用当前股价与季度目标价，不使用基础分或 EV 加权。将两个连续阶段的涨幅归一化，并非总回报的可加贡献或盈利归因。重估 = max(0, 首个显示季度目标价 / 当前价格 − 1)；增长 = max(0, 活跃目标季度价格 / 首季度目标价 − 1)。两者合计归一为 100%。例如 100 → 250 → 375：150% 与 50%，比例为 75% / 25%。首季度不高于现价但远期目标高于现价时：0% / 100%。目标无正向上涨空间或缺少数据时显示 —。随实时价格与所选估值倍数变化，按增长占比排序。',
            col_Base: '基础',
            col_Entry: '入场',
            col_Price: '价格',
            'col_Chg%': '涨跌%',
            col_Upside: '上涨',
            col_FY27: "FY'27",
            col_FY28: "FY'28",
            col_FY29: "FY'29",
            col_FY30: "FY'30",
            caption_FY27: '市场前瞻约 12 个月 — 即今日合理估值',
            caption_FY28: '约 1 年后的合理估值',
            caption_EVUp: '概率加权上涨空间使用' + window.Mandarin.quarter(TARGET_QUARTER) + '目标价和当前股价。显示倍数 =（基础分 / 100）×（目标价 / 当前股价），包含所选估值倍数。例：4.3x ≈ 330% 预期涨幅。低于 1.0x 表示概率加权回报为负。DRAM 则使用其持仓 概率加权上涨空间分数的加权平均值。',
            archive_show: '显示研究存档（{n}）',
            archive_hide: '隐藏研究存档',
            modal_updated: '分析更新于 {date}',
            asof_label: '截至',
            trim_flag_tip: '股价已高于 1 年目标价 — 减仓信号',
            dive_prev: '上一篇深度分析',
            dive_next: '下一篇深度分析',
            mode_basic: '基本',
            mode_adv: '高级',
            ev_group: '目标',
            ev_today: '今日',
            ev_1year: '2027',
            modal_loading: '加载中…',
            modal_dive_suffix: '— 深度分析',
            modal_no_dive: '尚未提供 {ticker} 的深度分析。',
            modal_more_coming: '更多代码即将添加。',
            modal_close_label: '关闭深度分析',
            hint_dismiss_label: '关闭提示',
            mult_label: '估值倍数',
            mult_name_20: '基准', mult_name_25: '乐观', mult_name_30: '更乐观',
            mult_tip_20: '基准情景，采用模型目标价',
            mult_tip_25: '乐观情景，所有目标价较基准 上调 25%',
            mult_tip_30: '更乐观情景，所有目标价较基准 上调 50%',
            mult_banner: '{scenario} 目标价 — 较基准高 {p}%',
            watchlist_label: '自选',
            watchlist_btn: '自选股',
            watchlist_add: '加入自选',
            watchlist_hold: '已自选 · 标为持仓',
            watchlist_remove: '已持仓 · 取消星标',
            watchlist_colors: '金星代表自选，红星代表持仓',
            watchlist_show: '只看自选股',
            watchlist_showing: '正在只看自选股 — 点击显示全部',
            watchlist_empty_tip: '点击 ☆ 添加自选股',
            watchlist_empty: '尚未添加自选股 — 点击代码旁的 ☆ 即可添加。',
            watchlist_no_match: '您的自选股均不符合其他筛选条件。',
            no_rows: '没有符合当前筛选条件的股票。',
            modal_chart_suffix: '— 行情',
            modal_chart_close_label: '关闭行情',
            chart_btn_label: '打开行情',
            chart_no_symbol: '暂无 {ticker} 的 TradingView 映射。',
            chart_open_in_tv: '在 TradingView 打开 ↗',
            tv_commission: '通过我们的链接订阅 TradingView，1amInvesting 可能会获得佣金。',
            search_placeholder: '搜索深度分析…',
            search_no_results: '未找到深度分析。',
            live_label: '实时',
        },
    };
    I18N['zh-CN'].pdf_open = '\u6253\u5f00 PDF';
    I18N['zh-CN'].pdf_hint = '\u5982\u679c\u9884\u89c8\u65e0\u6cd5\u663e\u793a\uff0c\u8bf7\u5728\u65b0\u6807\u7b7e\u9875\u6253\u5f00 PDF\u3002';
    Object.assign(I18N.en, {
        hint_text: 'Click a highlighted stock to read its research report',
        follow: "Follow the author",
        on_x: "@StocksMathPoker on X",
        on_tv: "TalentedInvestor on TradingView",
        dark_theme: "Dark mode",
        light_theme: "Light mode",
        browser_label: "Company browser",
        controls_label: "Company controls",
        reader_nav: "Deep-dive navigation",
        close_etf: "Close ETF information",
        etf_name: "DRAM - Roundhill Memory ETF",
        companies_loading: "Loading companies…",
        report_title: '{company} · Research', report_back: 'Back to list',
        report_updated: 'Report saved {date}',
        report_smaller: 'Zoom out', report_larger: 'Zoom in', report_fit: 'Fit',
        report_scroll: 'Scroll to read the report', report_page: 'Page {n} of {total}',
        report_section: 'Go to report section', report_retry: 'Retry page',
        report_page_error: 'This page could not be displayed. Try again or open the original report.',
        report_error: 'The report could not be displayed.', report_original: 'Open original report',
        report_copy_link: 'Copy link', report_link_copied: 'Link copied',
        report_share: 'Share', report_share_title: 'Share report', report_copy: 'Copy',
        report_share_close: 'Close sharing options', report_share_more: 'More sharing options…',
        report_copy_manual: 'Copy this link to share the report.', report_link_label: 'Public report link',
        report_unavailable_title: 'Report unavailable',
        report_unavailable: 'This link does not point to an available public report. Return to the company list to browse the published reports.'
    });
    Object.assign(I18N['zh-CN'], {
        hint_text: '点击突出显示的股票，阅读研究报告',
        follow: "关注作者",
        on_x: "X 账号 @StocksMathPoker",
        on_tv: "TradingView 账号 TalentedInvestor",
        dark_theme: "深色模式",
        light_theme: "浅色模式",
        browser_label: "浏览公司",
        controls_label: "公司筛选与显示设置",
        reader_nav: "切换研究报告",
        close_etf: "关闭 ETF 资料",
        etf_name: "DRAM · Roundhill 存储芯片 ETF",
        companies_loading: "正在加载公司…",
        report_title: '{company} · 研究报告', report_back: '返回列表',
        report_updated: '报告保存日期 {date}',
        report_smaller: '缩小', report_larger: '放大', report_fit: '适应宽度',
        report_scroll: '滚动阅读报告', report_page: '第 {n} 页，共 {total} 页',
        report_section: '跳转到报告章节', report_retry: '重新加载此页',
        report_page_error: '此页暂时无法显示。请重试或打开原始报告。',
        report_error: '无法显示报告。', report_original: '打开原始报告',
        report_copy_link: '复制链接', report_link_copied: '链接已复制',
        report_share: '分享', report_share_title: '分享报告', report_copy: '复制',
        report_share_close: '关闭分享选项', report_share_more: '更多分享方式…',
        report_copy_manual: '复制此链接以分享报告。', report_link_label: '公开报告链接',
        report_unavailable_title: '报告暂不可用',
        report_unavailable: '此链接未指向可用的公开报告。请返回公司列表浏览已发布的报告。'
    });
    Object.assign(I18N.en, {
        cards_title: 'Explore companies', cards_intro: 'Compare model upside and what is driving it. Open a company for its quarterly targets and research.',
        heatmap_view: 'Heat Map', heatmap_short: 'Map', sp500_view: 'S&P 500', market_short: 'Ideas', strength_short: 'Strength', cards_short: 'Cards', table_short: 'Table',
        cards_view_label: 'Choose your view', cards_view: 'Card View', table_view: 'Table View', market_view: 'Daily Trade Ideas', strength_view: 'Relative Strength',
        cards_search: 'Search by company or ticker', search_jump: 'View results ({n})', clear_search: 'Clear search',
        cards_sort: 'Sort by', cards_sort_ev: 'Upside: highest first',
        cards_sort_ev_low: 'Upside: lowest first', cards_sort_upside: 'Unweighted upside: highest first', cards_sort_growth: 'Growth share: highest first',
        cards_sort_name: 'Company name: A–Z', cards_sort_table: 'Current table order', cards_disclaimer: 'Model estimates, not guaranteed returns.',
        cards_compact_target: '{quarter} target', cards_compact_report: 'Research', cards_compact_base: 'Base',
        cards_count: '{n} companies', cards_horizon: 'Model horizon: {quarter}', cards_driver: 'Main upside driver', cards_open: 'View company',
        cards_close: 'Back to companies ×', cards_ev: 'Upside', cards_price_target: '{quarter} target', cards_price: 'Current price', cards_daily_change: 'Daily change', cards_base: 'Base score',
        cards_upside: 'Unweighted upside', cards_targets: 'Quarterly model targets', cards_currency: 'Prices and targets use the stock’s listing currency.',
        cards_report: 'Read research', cards_research_available: 'Research available', cards_overview: 'Model overview', cards_chart: 'Price chart', cards_etf: 'About this ETF',
        target_math: '{quarter} forecast {forecast} × {base}% Base ≈ {target}.',
        target_math_etf: '{price} × {multiple} ≈ {target}, using the holdings-weighted upside.',
        target_math_etf_custom: '{price} × {multiple} ≈ {target}, including your Base adjustment.',
        cards_ev_explanation: 'Upside shows how many times today’s price the model target represents. The target calculation uses the rounded EV score.',
        cards_driver_explanation: 'Growth (green) compares the first displayed quarterly target with the active target. Re-Rate (purple) compares today’s share price with the first target. The bar shows the relative size of those two percentage moves; it is not a causal attribution or an EV calculation.'
    });
    Object.assign(I18N['zh-CN'], {
        cards_title: '浏览公司', cards_intro: '比较模型上涨空间及其主要驱动。点击公司查看季度目标价和研究报告。',
        heatmap_view: '热力图', heatmap_short: '热力图', sp500_view: '标普500', market_short: '交易思路', strength_short: '相对强度', cards_short: '卡片', table_short: '表格',
        cards_view_label: '选择浏览方式', cards_view: '卡片视图', table_view: '表格视图', market_view: '每日交易思路', strength_view: '相对强度',
        cards_search: '搜索公司名称或股票代码', search_jump: '查看结果（{n}）', clear_search: '清空搜索',
        cards_sort: '排序', cards_sort_ev: '上涨空间：从高到低', cards_sort_ev_low: '上涨空间：从低到高', cards_sort_upside: '未加权上涨倍数：从高到低',
        cards_sort_growth: '增长占比：从高到低', cards_sort_name: '公司名称：A–Z', cards_sort_table: '当前表格排序', cards_disclaimer: '模型估计，并非保证回报。',
        cards_compact_target: '{quarter}目标价', cards_compact_report: '研究报告', cards_compact_base: '基础分',
        cards_count: '{n} 家公司', cards_horizon: '模型目标期：{quarter}', cards_driver: '主要上涨驱动', cards_open: '查看公司', cards_close: '返回公司列表 ×',
        cards_ev: '上涨空间', cards_price_target: '{quarter}目标价', cards_price: '当前股价', cards_daily_change: '当日涨跌幅', cards_base: '基础分', cards_upside: '未加权上涨倍数', cards_targets: '季度模型目标价',
        cards_currency: '股价和目标价均使用股票上市交易币种。', cards_report: '阅读研究报告', cards_research_available: '提供研究报告', cards_overview: '模型概览', cards_chart: '价格图表', cards_etf: '了解此 ETF',
        target_math: '{quarter}预测值 {forecast} × {base}% 基础分 ≈ {target}。',
        target_math_etf: '{price} × {multiple} ≈ {target}，按持仓上涨空间加权计算。',
        target_math_etf_custom: '{price} × {multiple} ≈ {target}，已应用个人基础分调整。',
        cards_ev_explanation: '上涨空间表示模型目标价相当于当前价格的倍数。目标价使用取整后的 EV 分数计算。',
        cards_driver_explanation: '增长（绿色）比较首个显示季度目标价与活跃目标价；重估（紫色）比较当前股价与首季度目标价。比例条表示两个阶段涨幅的相对大小，并非因果归因或 EV 计算。'
    });
    Object.assign(I18N.en, {
        filters_group: 'Stock group', filters_group_all: 'All', filters_ai: 'AI stocks', filters_group_other: 'Other',
        filters_group_note: 'AI stocks include the original 200 listings and selected additions. All remaining listings appear in Other.',
        filters_title: 'Filters', filters_region: 'Region', filters_all_regions: 'All regions', filters_usa: 'USA', filters_china: 'China',
        filters_europe: 'Europe', filters_eastasia: 'East Asia', filters_other: 'Other regions',
        filters_region_note: 'Choose one or more listing markets. East Asia includes Taiwan, Japan and South Korea. U.S.-listed ADRs are included in USA.',
        index_cap: 'Market cap (USD)', index_cap_date: 'S&P 500 market caps as of {date}.',
        col_cap: 'Mkt cap', cap_title: 'Implied market cap (USD)', cap_minimum: 'Minimum (USD)', cap_maximum: 'Maximum (USD)', cap_any: 'No limit',
        cap_all: 'All sizes', cap_small: 'Up to $2B', cap_mid: '$2B–$10B', cap_large: '$10B–$100B', cap_mega: '$100B+',
        cap_include: 'Include unavailable companies', cap_reset: 'Reset', cap_loading: 'Loading USD market caps…',
        cap_status: '{n} listings with implied market caps · {missing} unavailable. Share and FX data retrieved {time}.',
        cap_note: 'Each listing’s price × estimated company shares in that listing’s units, converted to USD. Trading hours and FX delays can affect comparisons. ETFs use the $100B+ filter. Share counts and FX from',
        cap_unavailable: 'Market cap unavailable', cap_etf: 'ETF · $100B+ category'
    });
    Object.assign(I18N['zh-CN'], {
        filters_group: '股票分组', filters_group_all: '全部', filters_ai: 'AI 股', filters_group_other: '其他',
        filters_group_note: '“AI 股”包括最初收录的 200 只证券和后续精选的股票。其余证券归入“其他”。',
        filters_title: '筛选', filters_region: '地区', filters_all_regions: '全部地区', filters_usa: '美国', filters_china: '中国',
        filters_europe: '欧洲', filters_eastasia: '东亚', filters_other: '其他地区',
        filters_region_note: '可选择一个或多个上市市场。东亚包括台湾、日本和韩国。在美国上市的 ADR 归入美国。',
        index_cap: '市值（美元）', index_cap_date: '标普500公司市值截至{date}。',
        col_cap: '市值', cap_title: '隐含市值（美元）', cap_minimum: '最低市值（美元）', cap_maximum: '最高市值（美元）', cap_any: '不限',
        cap_all: '全部市值', cap_small: '低于20亿美元', cap_mid: '20亿–100亿美元', cap_large: '100亿–1000亿美元', cap_mega: '1000亿美元以上',
        cap_include: '包括暂无市值数据的公司', cap_reset: '重置', cap_loading: '正在加载美元市值…',
        cap_status: '{n} 个上市代码有隐含市值，{missing} 个暂无数据。股本和汇率获取时间为 {time}。',
        cap_note: '按各市场股价乘以折算为该市场交易单位的公司总股数，再换算成美元。交易时段和汇率延迟可能影响比较。ETF 归入 1000 亿美元以上的筛选类别。股本和汇率来自',
        cap_unavailable: '暂无市值数据', cap_etf: 'ETF · 1000亿美元以上类别'
    });
    function tr(key, vars) {
        const dict = I18N[currentLang] || I18N.en;
        let s = dict[key] != null ? dict[key] : (I18N.en[key] != null ? I18N.en[key] : key);
        if (vars) {
            for (const k in vars) s = s.replace(`{${k}}`, vars[k]);
        }
        return s;
    }
    function applyChromeTranslations() {
        document.querySelectorAll('[data-i18n]').forEach(el => {
            el.innerHTML = tr(el.getAttribute('data-i18n'));
        });
        document.querySelectorAll('[data-i18n-attr]').forEach(el => {
            // format: "attr:key,attr:key" — e.g. "title:hint_text,aria-label:hint_dismiss_label"
            el.getAttribute('data-i18n-attr').split(',').forEach(pair => {
                const [attr, key] = pair.split(':').map(s => s.trim());
                if (attr && key) el.setAttribute(attr, tr(key));
            });
        });
        document.documentElement.lang = currentLang === 'zh-CN' ? 'zh-CN' : 'en';
        document.querySelectorAll('[data-library]').forEach(a => {
            a.href = '/' + a.dataset.library + (currentLang === 'zh-CN' ? '/zh/' : '/');
        });
        window.Mandarin.apply(currentLang);
        document.dispatchEvent(new Event('portfolio:languagechange'));
    }
    // Header label for a column. Looks up the English display name first
    // (handles 'Current Price' -> 'Price', etc.) then runs that through the
    // I18N dict to get the user's currently-selected language.
    //
    // The `_chart` pseudo-column has no header text — it's a narrow strip of
    // chart-icon buttons, header would only add visual noise.
    //
    // Columns listed in COL_CAPTION_KEYS get a small "?" info button next
    // to their label — click it to reveal the explanation in a popover.
    // Native `title=` is set too so desktop hover gives the same hint
    // without needing the click. Caption text is i18n-keyed so it
    // translates with the rest of the chrome.
    const labelFor = (col, withInfo = true) => {
        if (col === '_chart') return '';
        if (col === MARKET_CAP) {
            if (!withInfo) return tr('cap_title');
            return `<button type="button" aria-label="${tr('cap_title')}" title="${tr('cap_title')}">${tr('col_cap')}</button>`;
        }
        // Quarter headers are language-neutral ("Q1'27") — return directly.
        if (QUARTER_COLS.indexOf(col) !== -1) return currentLang === 'zh-CN' ? window.Mandarin.quarter(col) : displayNames[col];
        const eng = displayNames[col] || col;
        const label = tr(`col_${eng}`);
        const capKey = COL_CAPTION_KEYS[col];
        if (withInfo && capKey) {
            const text = tr(capKey).replace(/"/g, '&quot;');
            return `${label}<button class="col-info-btn" type="button" ` +
                   `data-caption-key="${capKey}" title="${text}" ` +
                   `aria-label="${text}">?</button>`;
        }
        return label;
    };

    // Language preference persists across reloads.
    const LANG_STORAGE_KEY = 'currentLang';
    let currentLang = (() => {
        const explicit = new URL(location.href).searchParams.get('lang');
        if (explicit === 'en' || explicit === 'zh-CN') return explicit;
        let stored;
        try { stored = localStorage.getItem(LANG_STORAGE_KEY); } catch (_) {}
        return (stored === 'en' || stored === 'zh-CN') ? stored : 'en';
    })();
    // Default sort: EV Upside, descending — the table opens ranked by the
    // headline metric (highest expected-value upside first). Unranked rows
    // still pin to the bottom via pinUnrankedComparator. The user can click
    // any header to re-sort; the choice isn't persisted, so a fresh page
    // load always lands back on EV Upside desc.
    let sortState = { col: 'EV Upside', asc: false };
    let cardBrowser = null;
    let marketCapFilter = null;
    function marketCapLabels() {
        const index = indexActive();
        return {filters: tr('filters_title'), region: tr('filters_region'), allRegions: tr('filters_all_regions'), regionNote: tr('filters_region_note'),
            stockGroup: tr('filters_group'), stockGroupNote: tr('filters_group_note'),
            groups: {all: tr('filters_group_all'), ai: tr('filters_ai'), other: tr('filters_group_other')},
            regions: Object.fromEntries(['usa', 'china', 'europe', 'eastasia', 'other'].map(r => [r, tr('filters_' + r)])),
            indexStamp: index ? tr('index_cap_date', {date: window.SP500_DATA.asOf}) : '',
            title: tr(index ? 'index_cap' : 'cap_title'), minimum: tr('cap_minimum'), maximum: tr('cap_maximum'), any: tr('cap_any'),
            all: tr('cap_all'), small: tr('cap_small'), mid: tr('cap_mid'), large: tr('cap_large'), mega: tr('cap_mega'),
            includeUnknown: tr('cap_include'), reset: tr('cap_reset'), loading: tr('cap_loading'), status: tr('cap_status'), note: tr('cap_note'),
            locale: currentLang === 'zh-CN' ? 'zh-CN' : 'en-CA'};
    }
    let companyQuery = '';
    const VIEW_STORAGE_KEY = 'portfolioView_v1';
    const marketHost = document.getElementById('market-browser');
    const marketTicker = new URLSearchParams(location.search).get('market');
    const strengthHost = document.getElementById('strength-browser');
    const strengthTicker = new URLSearchParams(location.search).get('rs');
    const indexHost = document.getElementById('sp500-browser');
    const heatHost = document.getElementById('heatmap-browser');
    let mapIndex = new URLSearchParams(location.search).get('heatmap') === 'nasdaq100' ? 'nasdaq100' : '1';
    const indexActive = () => portfolioView === 'sp500' || portfolioView === 'heatmap';
    let strength, indexView, latestQuotes, indexDay, investorTools;
    const normalizeView = view => view === 'heatmap' && heatHost && window.HeatMap && window.SP500
        ? 'heatmap' : view === 'sp500' && indexHost && window.SP500
        ? 'sp500' : view === 'market' && marketHost && window.MarketOpportunities
        ? 'market' : view === 'strength' && strengthHost && window.RelativeStrength
        ? 'strength' : view === 'table' ? 'table' : 'cards';
    let opportunities;
    let portfolioView = (() => {
        if (new URLSearchParams(location.search).has('heatmap')) return normalizeView('heatmap');
        if (new URLSearchParams(location.search).has('sp500')) return normalizeView('sp500');
        if (strengthTicker !== null) return normalizeView('strength');
        if (marketTicker === null) {
            const requested = new URLSearchParams(location.search).get('view');
            if (requested === 'cards' || requested === 'table') return normalizeView(requested);
            try {
                const saved = localStorage.getItem(VIEW_STORAGE_KEY);
                if (['cards', 'table', 'strength', 'sp500', 'heatmap'].includes(saved)) return normalizeView(saved);
            } catch (_) {}
        }
        return normalizeView('market');
    })();
    function setPortfolioView(view, refresh = true) {
        portfolioView = normalizeView(view);
        const market = portfolioView === 'market';
        document.body.classList.toggle('market-view', market);
        if (marketHost) marketHost.hidden = !market;
        if (!market) opportunities?.hide();
        const showStrength = portfolioView === 'strength';
        document.body.classList.toggle('strength-view', showStrength);
        if (strengthHost) strengthHost.hidden = !showStrength;
        if (!showStrength) strength?.hide();
        const showIndex = portfolioView === 'sp500';
        const showHeat = portfolioView === 'heatmap';
        document.body.classList.toggle('sp500-view', indexActive());
        if (indexHost) indexHost.hidden = !showIndex;
        if (heatHost) heatHost.hidden = !showHeat;
        if (!showHeat) indexView?.leaveMap();
        if (!indexActive()) indexView?.hide();
        const url = new URL(location.href);
        if (refresh && (indexActive() || ['market', 'rs', 'sp500', 'heatmap'].some(key => url.searchParams.has(key)))) {
            if (showHeat) url.searchParams.set('heatmap', mapIndex);
            else url.searchParams.delete('heatmap');
            if (showIndex) url.searchParams.set('sp500', '1');
            else url.searchParams.delete('sp500');
            url.searchParams.delete('market');
            url.searchParams.delete('rs');
            history.replaceState(history.state, '', url);
        }
        document.body.classList.toggle('cards-view', portfolioView === 'cards');
        document.body.classList.toggle('table-view', portfolioView === 'table');
        document.querySelectorAll('[data-portfolio-view]').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.portfolioView === portfolioView));
        });
        if (refresh) {
            try { localStorage.setItem(VIEW_STORAGE_KEY, portfolioView); } catch (_) {}
            renderData();
            if (companyQuery) {
                renderSearchResults();
                searchResults.classList.add('hidden');
            }
        }
    }
    document.querySelectorAll('[data-portfolio-view]').forEach(button => {
        button.addEventListener('click', () => setPortfolioView(button.dataset.portfolioView));
    });
    const CARD_SORTS = {
        'ev-desc': {col: 'EV Upside', asc: false}, 'ev-asc': {col: 'EV Upside', asc: true},
        'upside-desc': {col: 'Upside', asc: false}, 'growth-desc': {col: '_upsideMix', asc: false},
        'name-asc': {col: 'Name', asc: true}
    };
    document.getElementById('company-sort').addEventListener('change', event => {
        const choice = CARD_SORTS[event.target.value];
        if (choice) { sortState = {...choice}; renderData(); }
    });
    const CAP_COLUMN_KEY = 'showMarketCapColumn_v1';
    const hiddenCols = new Set([MARKET_CAP]);
    try {
        if (localStorage.getItem(CAP_COLUMN_KEY) === '1') hiddenCols.delete(MARKET_CAP);
    } catch (_) {}
    // Retire saved position-type selections so they cannot hide rows.
    try {
        localStorage.removeItem('positionFilter');
        localStorage.removeItem('positionFilter_v2');
    } catch (_) {}
    // Region selections now live alongside USD market-cap controls in MarketCaps.

    // === Watchlist ======================================================
    // Per-visitor starred tickers, persisted as a JSON array in
    // localStorage. Keyed on the CANONICAL symbol (data-ticker), never the
    // visible label — Asian rows display the company Name, so keying on
    // display text would break starring for a third of the book and desync
    // on language switch.
    const WATCHLIST_STORAGE_KEY = 'watchlist_v1';
    const WATCHLIST_ONLY_KEY = 'watchlistOnly_v1';
    let watchlist = (() => {
        try {
            const raw = JSON.parse(localStorage.getItem(WATCHLIST_STORAGE_KEY) || '[]');
            if (Array.isArray(raw)) return new Set(raw.map(String).filter(Boolean));
        } catch (_) {}
        return new Set();
    })();
    // Filter state persists too, but an empty watchlist forces it OFF at
    // load: restoring "watchlist only" with nothing starred would greet the
    // visitor with a blank table and no obvious cause.
    let watchlistOnly = localStorage.getItem(WATCHLIST_ONLY_KEY) === '1' && watchlist.size > 0;

    let accountWatchlist = null;
    let watchlistOwner = null;
    let portfolioStars = WebsiteAccounts.portfolioStars(null, watchlist);
    const starAction = ticker => tr(portfolioStars.has(ticker) ? 'watchlist_remove'
        : watchlist.has(ticker) ? 'watchlist_hold' : 'watchlist_add');
    const saveWatchlist = () => {
        try {
            if (!accountWatchlist || accountWatchlist.isGuest()) localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify([...watchlist]));
            localStorage.setItem(WATCHLIST_ONLY_KEY, watchlistOnly ? '1' : '0');
        } catch (_) {}   // private mode / quota — feature degrades, page doesn't
    };

    // Reflects count + active state onto the toolbar button. Called after
    // every star toggle and on first paint.
    const syncWatchlistButton = () => {
        const btn = document.getElementById('watchlist-btn');
        if (!btn) return;
        btn.classList.toggle('active', watchlistOnly);
        btn.setAttribute('aria-pressed', watchlistOnly ? 'true' : 'false');
        const countEl = btn.querySelector('.watchlist-count');
        if (countEl) {
            countEl.textContent = watchlist.size ? String(watchlist.size) : '';
            countEl.style.display = watchlist.size ? '' : 'none';
        }
        const hint = watchlist.size
            ? tr(watchlistOnly ? 'watchlist_showing' : 'watchlist_show')
            : tr('watchlist_empty_tip');
        btn.title = hint + '\n' + tr('watchlist_colors');
    };

    const toggleWatchlist = (ticker) => {
        const sym = String(ticker || '').trim();
        if (!sym) return;
        const remove = portfolioStars.has(sym);
        const markHolding = watchlist.has(sym) && !remove;
        // Account membership changes on the first and third taps only.
        if (accountWatchlist?.toggle(sym, markHolding ? null : !remove)) return;
        if (remove) {
            watchlist.delete(sym);
            portfolioStars.delete(sym);
        } else if (markHolding) portfolioStars.add(sym);
        else watchlist.add(sym);
        WebsiteAccounts.savePortfolioStars(watchlistOwner, portfolioStars);
        if (markHolding) {
            renderData();
            return;
        }
        // Un-starring the last name while filtering would strand the visitor
        // on an empty table — drop back to the full list instead.
        if (watchlistOnly && watchlist.size === 0) watchlistOnly = false;
        saveWatchlist();
        syncWatchlistButton();
        document.dispatchEvent(new Event('portfolio:watchlistchange'));
        renderData();
    };

    // Columns Dropdown Logic
    const columnsBtn = document.getElementById('columns-btn');
    const columnsDropdown = document.getElementById('columns-dropdown');
    
    function setColumnsOpen(open) {
        columnsDropdown.classList.toggle('hidden', !open);
        columnsBtn.setAttribute('aria-expanded', String(open));
    }
    columnsBtn.setAttribute('aria-controls', columnsDropdown.id);
    setColumnsOpen(false);
    columnsBtn.addEventListener('click', () => setColumnsOpen(columnsDropdown.classList.contains('hidden')));
    columnsBtn.parentElement.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !columnsDropdown.classList.contains('hidden')) {
            setColumnsOpen(false);
            columnsBtn.focus();
        }
    });

    document.addEventListener('click', (e) => {
        if (!columnsDropdown.classList.contains('hidden') && !columnsBtn.parentElement.contains(e.target)) {
            setColumnsOpen(false);
        }
    });

    function renderColumnsDropdown() {
        let html = '';
        simpleCols.forEach(col => {
            // Skip pseudo-columns that aren't real data fields (e.g. _chart
            // is just a button strip — toggling it off would be confusing).
            if (col.startsWith('_')) return;
            html += `
                <label class="dropdown-item">
                    <input type="checkbox" value="${col}" ${hiddenCols.has(col) ? '' : 'checked'}>
                    ${labelFor(col, false)}
                </label>
            `;
        });
        columnsDropdown.innerHTML = html;
    }
    renderColumnsDropdown();
    columnsDropdown.addEventListener('change', (e) => {
        if (e.target.tagName !== 'INPUT') return;
        const {value: col, checked} = e.target;
        if (checked) hiddenCols.delete(col);
        else hiddenCols.add(col);
        if (col === MARKET_CAP) {
            try { localStorage.setItem(CAP_COLUMN_KEY, checked ? '1' : '0'); } catch (_) {}
            if (!checked && sortState.col === MARKET_CAP) sortState = {...CARD_SORTS['ev-desc']};
        }
        renderData();
    });

    // Language Toggle Listener — scope to buttons with data-lang so theme/columns buttons don't trigger it.
    // Use the button reference (not e.target) because clicks may land on the inner SVG flag.
    const langBtns = document.querySelectorAll('.lang-btn[data-lang]');
    langBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            langBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentLang = btn.getAttribute('data-lang');
            const url = new URL(location.href);
            if (url.searchParams.has('lang')) {
                url.searchParams.set('lang', currentLang);
                history.replaceState(history.state, '', url);
            }
            try { localStorage.setItem(LANG_STORAGE_KEY, currentLang); } catch (_) {}
            applyChromeTranslations();
            renderColumnsDropdown();
            // The multiple banner is built from tr() but carries no data-i18n
            // (applyChromeTranslations assigns innerHTML, which would fight the
            // dynamic text), so re-render it here. Called from the click handler
            // rather than inside applyChromeTranslations because that also runs
            // at init, before multPills is declared — a TDZ error.
            syncMultiplePillsUI();
            updateLiveStatus();
            renderData();
        });
    });
    // Reflect persisted language on the active flag at startup.
    langBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-lang') === currentLang));
    applyChromeTranslations();

    function listingUnit(row) {
        const history = window.MODEL_SNAPSHOTS?.[row.Ticker];
        return row._currency || marketCapFilter?.currency(row.Ticker) || history?.at(-1)?.inputs.currency || (row._synthetic ? 'USD' : '');
    }
    const listingName = row => window.CompanyCards.companyName(row, currentLang, TAIWAN_ENGLISH_NAMES);
    const researchTools = window.ResearchTools.create({
        quarter: TARGET_QUARTER,
        language: () => currentLang, stars: () => watchlist,
        roster: () => (displayRows.length ? displayRows : window.PORTFOLIO_DATA?.[currentLang] || [])
            .filter(r => r.Ticker).map(r => ({ticker:r.Ticker, name:listingName(r)})),
        metrics: ticker => {
            const row = displayRows.find(r => r.Ticker === ticker);
            if (!row) return null;
            const ev = parseFloat(scaledEvUpside(row));
            const mix = upsideMix(row);
            const dominant = mix && window.UpsideBreakdown.dominantDriver(mix);
            const driver = dominant ? dominant.share + '% ' + tr(dominant.driver === 'growth' ? 'mix_g' : dominant.driver === 'rerating' ? 'mix_r' : 'mix_balanced') : '—';
            return {ticker, name:listingName(row), ev:Number.isFinite(ev) ? ev : null,
                target:cardPriceTarget(row), price:compactPriceString(row['Current Price']) || '—', unit:listingUnit(row),
                base:row.Base == null || row.Base === '' ? '—' : Number(row.Base).toFixed(0), personal:row._baseCustom, derived:row._baseDerived, driver};
        },
        openArticle: (id,ticker,entryIndex) => document.dispatchEvent(new CustomEvent('portfolio:openrevision', {detail:{id,ticker,entryIndex}}))
    });
    // Headlines scroll while minimized; expanded news stays still for reading.
    (() => {
        const carousel = document.getElementById('news-carousel');
        if (!carousel) return;
        const viewport = document.getElementById('news-viewport');
        const ticker = document.getElementById('news-ticker');
        const tickerLanes = document.getElementById('news-ticker-track');
        const rescores = document.getElementById('rescore-row');
        const rescoreTrack = document.getElementById('rescore-track');
        const inTicker = node => ticker.contains(node) || rescores.contains(node);
        const empty = document.getElementById('news-empty');
        const slides = Array.from(viewport.querySelectorAll('[data-news-slide]'));
        const postedAt = slide => Date.parse(slide.querySelector('.news-timestamps time[datetime]')?.dateTime || '') || 0;
        slides.sort((a, b) => postedAt(b) - postedAt(a));
        slides.forEach(slide => viewport.appendChild(slide));
        const researchDates = new Map(slides.map(slide => [slide.id,
            slide.querySelector('.news-timestamps')?.textContent.match(/Research\s+(\d{4}-\d{2}-\d{2})/i)?.[1] || '']));
        const previous = document.getElementById('news-prev');
        const next = document.getElementById('news-next');
        const autoplay = document.getElementById('news-autoplay');
        const collapse = document.getElementById('news-collapse');
        const starred = document.getElementById('news-starred');
        const position = document.getElementById('news-position');
        const announcement = document.getElementById('news-announcement');
        const updates = document.getElementById('news-updates');
        const heading = document.querySelector('.company-heading');
        const controls = carousel.querySelector('.news-carousel-controls');
        const mobileNews = matchMedia('(max-width: 768px), (pointer: coarse) and (orientation: landscape) and (max-height: 500px)');
        // Reuse the controls and their existing listeners. No scrolling rows on phones.
        function placeNewsControls() {
            if (mobileNews.matches) {
                heading.prepend(collapse, updates);
            } else {
                controls.insertBefore(updates, previous);
                controls.append(collapse);
            }
        }
        placeNewsControls();
        mobileNews.addEventListener('change', () => {
            placeNewsControls();
            updateControls();
            sizeTicker();
        });
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const newsFilterKey = 'newsStarredOnly_v1';
        let starredOnly = false;
        try { starredOnly = localStorage.getItem(newsFilterKey) === '1'; } catch (_) {}
        let index = 0, paused = false, hovered = false, settleTimer;
        let visibleSlides = slides, headlineStories = [], allStories = [], linkedSlide = null;

        function syncMotion() {
            const state = viewport.hidden && !paused && !hovered && !inTicker(document.activeElement)
                && !document.hidden && !reducedMotion.matches ? 'running' : 'paused';
            carousel.querySelectorAll('.news-ticker-track').forEach(track => {
                track.style.animationPlayState = state;
            });
        }
        function updateControls() {
            const collapsed = viewport.hidden;
            carousel.classList.toggle('news-collapsed', collapsed);
            ticker.hidden = !collapsed;
            position.textContent = (index + 1) + ' / ' + visibleSlides.length;
            position.setAttribute('aria-label', tr('news_position', { n: index + 1, total: visibleSlides.length }));
            previous.hidden = next.hidden = position.hidden = collapsed;
            previous.disabled = next.disabled = visibleSlides.length < 2;
            autoplay.hidden = !collapsed || (!headlineStories.length && rescores.hidden) || reducedMotion.matches;
            collapse.disabled = collapsed && !visibleSlides.length;
            starred.setAttribute('aria-pressed', String(starredOnly));
            autoplay.textContent = paused ? '\u25b6' : '\u23f8';
            autoplay.setAttribute('aria-label', tr(paused ? 'news_play' : 'news_pause'));
            autoplay.title = tr(paused ? 'news_play' : 'news_pause');
            const arrow = collapsed ? '\u2304' : '\u2303';
            collapse.textContent = mobileNews.matches ? tr('news_short') + ' ' + arrow : arrow;
            collapse.setAttribute('aria-expanded', String(!collapsed));
            collapse.setAttribute('aria-label', tr(collapsed ? 'news_expand' : 'news_collapse'));
            collapse.title = tr(collapsed ? 'news_expand' : 'news_collapse');
            const active = visibleSlides[index];
            slides.forEach(slide => {
                slide.inert = collapsed || slide !== active;
                slide.setAttribute('aria-hidden', String(slide.inert));
            });
            visibleSlides.forEach((slide, i) => {
                slide.setAttribute('role', 'group');
                slide.setAttribute('aria-roledescription', tr('news_slide'));
                slide.setAttribute('aria-label', tr('news_position', { n: i + 1, total: visibleSlides.length }));
            });
            syncMotion();
        }
        function sizeTicker() {
            if (!viewport.hidden || !ticker.clientWidth) return;
            carousel.querySelectorAll('.news-ticker-lane').forEach(lane => {
                const track = lane.firstElementChild;
                const width = track.firstElementChild.getBoundingClientRect().width;
                lane.classList.toggle('news-lane-static', width <= lane.clientWidth);
                const pixelsPerSecond = rescores.contains(lane) ? 36 : 42;
                if (width) track.style.setProperty('--news-crawl-duration', (width / pixelsPerSecond) + 's');
            });
        }
        function setLane(container, group) {
            container.replaceChildren();
            if (!group.childElementCount) return;
            const lane = document.createElement('div');
            lane.className = 'news-ticker-lane';
            const track = document.createElement('div');
            track.className = 'news-ticker-track';
            // Keep loop copies clickable but outside keyboard and screen-reader navigation.
            const duplicate = group.cloneNode(true);
            duplicate.classList.add('news-ticker-copy');
            duplicate.setAttribute('aria-hidden', 'true');
            duplicate.querySelectorAll('button').forEach(button => button.tabIndex = -1);
            track.append(group, duplicate);
            lane.appendChild(track);
            container.appendChild(lane);
        }
        function updateStrip(items) {
            const group = document.createElement('div');
            group.className = 'news-ticker-group';
            group.append(...items);
            setLane(rescoreTrack, group);
            autoplay.hidden = !viewport.hidden || (!headlineStories.length && !items.length) || reducedMotion.matches;
            // The rolling window also expires while the page is open.
            sizeTicker();
            syncMotion();
        }
        function buildHeadlines() {
            empty.hidden = headlineStories.length > 0;
            if (!empty.hidden) {
                empty.textContent = tr(starredOnly
                    ? (watchlist.size ? 'news_no_matches' : 'news_no_stars')
                    : 'news_no_headlines');
            }
            const group = document.createElement('div');
            group.className = 'news-ticker-group';
            headlineStories.forEach(({slide, entries}) => {
                const posted = slide.querySelector('.news-timestamps time[datetime]');
                entries.forEach((entry, entryIndex) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'news-headline';
                    button.dataset.newsArticle = slide.id;
                    button.dataset.entryIndex = String(entryIndex);
                    button.innerHTML = window.NewsHeadlines.render(entry);
                    const accessible = [entry.company, entry.change, window.NewsHeadlines.shortReason(entry), entry.metric, posted?.textContent, tr('news_expand')].filter(Boolean).join('. ');
                    button.title = accessible;
                    button.setAttribute('aria-label', accessible);
                    button.lang = entry.lang || slide.lang || currentLang;
                    button.setAttribute('aria-controls', 'news-viewport');
                    button.setAttribute('aria-expanded', 'false');
                    group.appendChild(button);
                });
            });
            setLane(tickerLanes, group);
            ticker.scrollLeft = 0;
            carousel.querySelectorAll('.news-ticker-lane').forEach(lane => lane.scrollLeft = 0);
            sizeTicker();
            syncMotion();
        }
        function refreshNews() {
            clearTimeout(settleTimer);
            const active = visibleSlides[index];
            const data = window.PORTFOLIO_DATA;
            const companies = new Map((data?.[currentLang] || data?.en || []).map(row => [row.Ticker, row.Name || row.Ticker]));
            allStories = slides.flatMap(slide => {
                const entries = window.NewsHeadlines.fromSlide(slide, currentLang)
                    .flatMap(entry => window.NewsHeadlines.companyEntries(entry, companies))
                    .map(entry => currentLang === 'zh-CN' ? window.Mandarin.headline(entry, companies) : entry);
                const unique = [...new Map(entries.map(entry => [[entry.company, entry.change, entry.metric].join('|'), entry])).values()];
                return unique.length ? [{slide, entries: unique}] : [];
            });
            const entriesBySlide = new Map(allStories.map(({slide, entries}) => [slide, entries]));
            researchTools.setNews(slides.map(slide => ({id:slide.id, entries:entriesBySlide.get(slide) || [],
                posted:slide.querySelector('.news-timestamps time[datetime]')?.dateTime, research:researchDates.get(slide.id)})),
                {starredOnly, updateStrip});
            headlineStories = starredOnly ? allStories.map(({slide, entries}) => ({
                slide, entries: entries.filter(entry => entry.tickers.some(ticker => watchlist.has(ticker)))
            })).filter(story => story.entries.length) : allStories;
            const matching = new Set(headlineStories.map(story => story.slide));
            visibleSlides = starredOnly ? slides.filter(slide => slide === linkedSlide || matching.has(slide)) : slides;
            const visible = new Set(visibleSlides);
            slides.forEach(slide => { slide.hidden = !visible.has(slide); });
            index = Math.max(0, visibleSlides.indexOf(active));
            if (!visibleSlides.length) viewport.hidden = true;
            buildHeadlines();
            if (viewport.hidden) updateControls();
            else goTo(index, true);
        }
        function renderRevisionSummary(slide, selectedIndex = 0) {
            const content = slide?.querySelector('.news-content');
            if (!content) return;
            content.querySelector('.news-revision-summary')?.remove();
            const entries = (slide === linkedSlide ? allStories : headlineStories).find(story => story.slide === slide)?.entries;
            if (!entries?.length) return;
            const summary = document.createElement('div');
            summary.className = 'news-revision-summary';
            const selected = entries[selectedIndex] || entries[0];
            for (const entry of [selected, ...entries.filter(other => other !== selected)]) {
                const line = document.createElement('div');
                line.lang = entry.lang || slide.lang || currentLang;
                line.innerHTML = window.NewsHeadlines.render(entry, true);
                summary.appendChild(line);
            }
            content.prepend(summary);
            content.scrollTop = 0;
        }
        function goTo(target, instant = false, selectedIndex = 0) {
            if (viewport.hidden || !visibleSlides.length) return;
            index = (target + visibleSlides.length) % visibleSlides.length;
            renderRevisionSummary(visibleSlides[index], selectedIndex);
            updateControls();
            viewport.scrollTo({ left: index * viewport.clientWidth, behavior: instant || reducedMotion.matches ? 'instant' : 'smooth' });
            announcement.textContent = visibleSlides[index].querySelector('.news-title').textContent;
        }
        function expand(target = index, selectedIndex = 0) {
            if (target < 0 || !visibleSlides.length) return;
            clearTimeout(settleTimer);
            viewport.hidden = false;
            goTo(target, true, selectedIndex);
            viewport.focus({ preventScroll: true });
        }
        // Shared bulletin links remain readable even with a starred-only feed.
        function openLinkedBulletin() {
            let id;
            try { id = decodeURIComponent(window.location.hash.slice(1)); }
            catch (_) { return; }
            const slide = slides.find(item => item.id === id);
            if (!slide) return;
            linkedSlide = slide;
            refreshNews();
            expand(visibleSlides.indexOf(slide));
        }
        window.addEventListener('hashchange', openLinkedBulletin);
        document.addEventListener('portfolio:openrevision', ({detail}) => {
            const slide = slides.find(item => item.id === detail.id);
            if (!slide) return;
            linkedSlide = slide;
            if (location.hash !== '#' + slide.id) history.pushState(history.state, '', '#' + slide.id);
            refreshNews();
            const story = allStories.find(item => item.slide === slide);
            const selected = story?.entries[detail.entryIndex]?.tickers.includes(detail.ticker)
                ? detail.entryIndex : story?.entries.findIndex(entry => entry.tickers.includes(detail.ticker)) ?? 0;
            expand(visibleSlides.indexOf(slide), Math.max(0, selected));
            carousel.scrollIntoView({block:'start', behavior:'instant'});
        });
        ticker.addEventListener('click', event => {
            const button = event.target.closest('[data-news-article]');
            if (button) expand(visibleSlides.findIndex(slide => slide.id === button.dataset.newsArticle), Number(button.dataset.entryIndex));
        });
        starred.addEventListener('click', () => {
            starredOnly = !starredOnly;
            linkedSlide = null;
            try { localStorage.setItem(newsFilterKey, starredOnly ? '1' : '0'); } catch (_) {}
            refreshNews();
        });
        viewport.addEventListener('scroll', () => {
            clearTimeout(settleTimer);
            settleTimer = setTimeout(() => {
                if (viewport.hidden || !viewport.clientWidth) return;
                const nextIndex = Math.max(0, Math.min(visibleSlides.length - 1, Math.round(viewport.scrollLeft / viewport.clientWidth)));
                if (index !== nextIndex) renderRevisionSummary(visibleSlides[nextIndex]);
                index = nextIndex;
                updateControls();
            }, 150);
        });
        previous.addEventListener('click', () => goTo(index - 1));
        next.addEventListener('click', () => goTo(index + 1));
        autoplay.addEventListener('click', () => { paused = !paused; updateControls(); });
        collapse.addEventListener('click', () => {
            if (viewport.hidden) { expand(); return; }
            clearTimeout(settleTimer);
            viewport.hidden = true;
            paused = false;
            if (linkedSlide) {
                linkedSlide = null;
                refreshNews();
            } else {
                updateControls();
                carousel.querySelectorAll('.news-ticker-lane').forEach(lane => lane.scrollLeft = 0);
                sizeTicker();
            }
        });
        for (const region of [ticker, rescores]) {
            region.addEventListener('focusin', syncMotion);
            region.addEventListener('pointerenter', event => { hovered = event.pointerType !== 'touch'; syncMotion(); });
            region.addEventListener('pointerleave', () => { hovered = false; syncMotion(); });
            region.addEventListener('focusout', () => setTimeout(() => {
                if (!inTicker(document.activeElement) && !reducedMotion.matches) {
                    ticker.scrollLeft = 0;
                    carousel.querySelectorAll('.news-ticker-lane').forEach(lane => lane.scrollLeft = 0);
                }
                syncMotion();
            }, 0));
        }
        carousel.addEventListener('keydown', event => {
            if (event.target.closest('.news-ceilings') || viewport.hidden) return;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                goTo(index + (event.key === 'ArrowLeft' ? -1 : 1));
            }
        });
        document.addEventListener('visibilitychange', syncMotion);
        document.addEventListener('portfolio:languagechange', refreshNews);
        document.addEventListener('portfolio:newstranslated', refreshNews);
        document.addEventListener('portfolio:watchlistchange', () => {
            if (starredOnly) refreshNews();
            else researchTools.watchlistChanged();
        });
        reducedMotion.addEventListener('change', updateControls);
        new ResizeObserver(() => {
            sizeTicker();
            if (!viewport.hidden) viewport.scrollTo({ left: index * viewport.clientWidth, behavior: 'instant' });
        }).observe(carousel);
        viewport.hidden = true;
        refreshNews();
        openLinkedBulletin();
        document.fonts.ready.then(sizeTicker);
    })();

    // Theme Toggle Listener — persists choice in localStorage.
    const themeBtns = document.querySelectorAll('.theme-btn');
    const siteIcon = document.querySelector('link[rel="icon"]');
    const lightIcon = siteIcon.getAttribute('href');
    const applyTheme = (theme) => {
        document.body.classList.toggle('light-mode', theme === 'light');
        const icon = theme === 'dark' ? siteIcon.dataset.dark : lightIcon;
        if (siteIcon.getAttribute('href') !== icon) siteIcon.setAttribute('href', icon);
        themeBtns.forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-theme') === theme);
            b.setAttribute('aria-pressed', String(b.getAttribute('data-theme') === theme));
        });
        try { localStorage.setItem('theme', theme); } catch (_) {}
        opportunities?.setDark(theme === 'dark');
        strength?.setDark(theme === 'dark');
    };
    themeBtns.forEach(btn => {
        btn.addEventListener('click', () => applyTheme(btn.getAttribute('data-theme')));
    });
    applyTheme(localStorage.getItem('theme') === 'dark' ? 'dark' : 'light');

    // Basic/ADV mobile column toggle — RETIRED (2026-07 quarterly rebuild).
    // The old toggle swapped the 4 FY columns in/out; with 15 responsive
    // quarter columns it no longer applies. Strip any stale button strip and
    // make sure the body never carries the old mode class.
    document.body.classList.remove('adv-mode');
    document.querySelectorAll('.mode-selector').forEach(el => el.remove());

    // Valuation-multiple selector (20x / 25x / 30x) — single-select, persists
    // in localStorage. Unlike the pills around it this is NOT a filter: it
    // re-prices every row rather than hiding any, so row counts never change.
    const multPills = document.querySelectorAll('.mult-pill');
    function syncMultiplePillsUI() {
        multPills.forEach(p => {
            const value = parseInt(p.getAttribute('data-mult'), 10);
            const selected = value === targetMultiple;
            p.textContent = tr('mult_name_' + value);
            p.title = tr('mult_tip_' + value);
            p.classList.toggle('active', selected);
            p.setAttribute('aria-pressed', String(selected));
        });
        // Off-baseline is a non-obvious state to leave the table in — and it
        // persists across reloads — so badge the body and spell it out in the
        // header. A visitor returning to a 30x table should never mistake it
        // for the modelled numbers.
        const scaled = targetMultiple !== BASE_MULTIPLE;
        document.body.classList.toggle('mult-scaled', scaled);
        const banner = document.getElementById('mult-banner');
        if (banner) {
            banner.textContent = scaled
                ? tr('mult_banner', {
                    scenario: tr('mult_name_' + targetMultiple),
                    p: String(Math.round((multipleFactor() - 1) * 100)),
                  })
                : '';
        }
    }
    function applyMultiple(val) {
        const m = parseInt(val, 10);
        if (MULTIPLE_CHOICES.indexOf(m) === -1 || m === targetMultiple) return;
        targetMultiple = m;
        try { localStorage.setItem(MULTIPLE_STORAGE_KEY, String(m)); } catch (_) {}
        // Every quarter badge is derived from the scaled targets, so the
        // per-row cache is stale the moment the multiple changes.
        _qPctCache = new WeakMap();
        syncMultiplePillsUI();
        renderData();
    }
    multPills.forEach(p => {
        p.addEventListener('click', () => applyMultiple(p.getAttribute('data-mult')));
    });
    syncMultiplePillsUI();

    // Watchlist toggle — show only starred tickers. Refuses to engage with an
    // empty watchlist (nothing to show); briefly pulses the button instead so
    // the click still feels acknowledged.
    const watchlistBtn = document.getElementById('watchlist-btn');
    if (watchlistBtn) {
        watchlistBtn.addEventListener('click', () => {
            if (!watchlistOnly && watchlist.size === 0) {
                watchlistBtn.classList.remove('nudge');
                void watchlistBtn.offsetWidth;      // restart the CSS animation
                watchlistBtn.classList.add('nudge');
                return;
            }
            watchlistOnly = !watchlistOnly;
            saveWatchlist();
            syncWatchlistButton();
            renderData();
        });
    }
    syncWatchlistButton();
    document.addEventListener('portfolio:languagechange', syncWatchlistButton);

    // === Deep-Dive Modal ===
    // Click a stock with a PDF to open the full-screen research reader.
    // Modal can always be dismissed via the close button (sticky at top of
    // the panel), backdrop click, or Escape key.
    const deepDiveModal = document.getElementById('deep-dive-modal');
    const deepDiveTitle = document.getElementById('deep-dive-title');
    const deepDiveContent = document.getElementById('deep-dive-content');

    // Manifest of which tickers have deep-dives on disk. Loaded once at
    // startup; used to decide which ticker symbols get clickable link
    // styling vs. plain text. Tickers not in this set are non-interactive
    // (no underline, no chevron, default cursor) — implicitly signalling
    // that no deep-dive exists for them yet.
    // Deep dives ENABLED: clicking a ticker opens its deep-dive modal, and the
    // deep-dive search box + discovery hint are shown. Requires the per-ticker
    // deep-dives/*.pdf files (+ index.json manifest) to be published in the repo
    // (see scripts/sync_deep_dives.py). Set to false to disable the whole
    // feature site-wide.
    const DEEP_DIVES_ENABLED = true;
    let deepDiveAvailable = new Set();
    let deepDiveArtifacts = new Map();
    let deepDiveRequest = 0;
    let activeReportReader = null;
    let activeReportTicker = '';
    let deepDiveOpener = null;
    let reportManifestReady = false;
    const reportHistoryKey = 'report-' + Date.now() + '-' + Math.random();
    const reportShare = document.getElementById('report-share');
    const reportCopyLink = document.getElementById('report-copy-link');
    const reportShareStatus = document.getElementById('report-share-status');
    const reportShareUrl = document.getElementById('report-share-url');
    const reportShareButton = document.getElementById('report-share-button');
    const shareDialog = document.getElementById('report-share-dialog');
    const shareDialogUrl = document.getElementById('report-dialog-url');
    const shareDialogStatus = document.getElementById('report-dialog-status');
    let reportShareData;
    function resetReportShare(ticker = '') {
        if (shareDialog.open) shareDialog.close();
        reportShare.hidden = !ticker;
        reportShareStatus.textContent = '';
        reportCopyLink.textContent = tr('report_copy_link');
        reportShareUrl.hidden = true;
        reportShareUrl.value = ticker ? window.ReportLinks.share(location.href, ticker, currentLang) : '';
    }
    async function copyReportLink(inDialog = false) {
        const ticker = activeReportTicker;
        if (!deepDiveAvailable.has(ticker)) return;
        const link = window.ReportLinks.share(location.href, ticker, currentLang);
        const status = inDialog ? shareDialogStatus : reportShareStatus;
        const input = inDialog ? shareDialogUrl : reportShareUrl;
        try {
            await navigator.clipboard.writeText(link);
            if (activeReportTicker !== ticker || reportShare.hidden) return;
            status.textContent = tr('report_link_copied');
        } catch (_) {
            if (activeReportTicker !== ticker || reportShare.hidden) return;
            status.textContent = tr('report_copy_manual');
            input.value = link;
            input.hidden = false;
            input.focus(); input.select();
        }
    }
    reportCopyLink.addEventListener('click', () => copyReportLink());
    document.getElementById('report-dialog-copy').addEventListener('click', () => copyReportLink(true));
    document.getElementById('report-share-close').addEventListener('click', () => shareDialog.close());
    shareDialog.addEventListener('click', event => {
        const rect = shareDialog.getBoundingClientRect();
        if (event.target === shareDialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) shareDialog.close();
    });
    shareDialog.addEventListener('close', () => {
        if (!reportShare.hidden) reportShareButton.focus({preventScroll: true});
    });
    const socialIcons = {
        x: '<path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.6 5.5 22H2.3l8.2-9.4L1 2h6.5l5.7 7.5L18.9 2Zm-1.1 18h1.8L6.5 3.9H4.6L17.8 20Z"/>',
        facebook: '<path d="M14 22v-9h3l.5-4H14V7c0-1.1.3-2 2-2h2V1.4A23 23 0 0 0 15 1c-3 0-5 1.9-5 5.4V9H7v4h3v9Z"/>',
        whatsapp: '<path d="M20.5 11.8a8.5 8.5 0 0 1-12.6 7.5L3 21l1.6-4.7a8.5 8.5 0 1 1 15.9-4.5Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 7c-2 3 2 7 5 9 1 .6 3 .1 3-1l-2-2-1.5 1C11 13 10 12 9 10.5L10 9 8 7Z"/>',
        linkedin: '<path d="M4 8h4v13H4V8Zm2-6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm5 6h4v1.8c.7-1.2 1.7-2.1 3.5-2.1 3.4 0 3.5 2.7 3.5 6.2V21h-4v-6.3c0-1.5 0-3-1.5-3S15 13 15 14.7V21h-4V8Z"/>',
        telegram: '<path d="m22 3-4 18-6-5-3 3 .7-5L19 5 7 12 2 10 22 3Z"/>',
        email: '<rect x="2" y="4" width="20" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m3 6 9 7 9-7" fill="none" stroke="currentColor" stroke-width="1.7"/>'
    };
    reportShareButton.addEventListener('click', () => {
        const ticker = activeReportTicker;
        if (!deepDiveAvailable.has(ticker)) return;
        const row = displayRows.find(row => row.Ticker === ticker);
        const company = reportCompanyName(ticker, row);
        const title = company + ' (' + ticker + (currentLang === 'zh-CN' ? ') · 1amInvesting 研究报告' : ') · 1amInvesting Research');
        reportShareData = {title, text:title, url:window.ReportLinks.share(location.href, ticker, currentLang)};
        document.getElementById('report-share-company').textContent = company + ' · ' + ticker;
        const options = document.getElementById('report-share-options');
        options.replaceChildren();
        for (const item of window.ReportLinks.social(location.href, ticker, title, currentLang)) {
            const link = document.createElement('a');
            link.className = 'share-option share-' + item.id;
            link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
            link.setAttribute('aria-label', (currentLang === 'zh-CN' ? '分享到 ' : 'Share on ') + item.label);
            const icon = document.createElement('span'); icon.className = 'share-option-icon';
            icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + socialIcons[item.id] + '</svg>';
            const label = document.createElement('span'); label.textContent = item.label;
            link.append(icon, label); options.appendChild(link);
        }
        shareDialogUrl.value = reportShareData.url;
        shareDialogStatus.textContent = '';
        document.getElementById('report-share-device').hidden = typeof navigator.share !== 'function';
        shareDialog.showModal();
    });
    document.getElementById('report-share-device').addEventListener('click', async () => {
        try { await navigator.share(reportShareData); }
        catch (error) {
            if (error.name !== 'AbortError') { shareDialogStatus.textContent = tr('report_copy_manual'); shareDialogUrl.focus(); shareDialogUrl.select(); }
        }
    });
    function setReportRoute(ticker) {
        const alreadyLinked = window.ReportLinks.requested(location.href) !== null;
        const state = alreadyLinked ? history.state : { ...history.state, reportEntry: reportHistoryKey };
        history[alreadyLinked ? 'replaceState' : 'pushState'](state, '', window.ReportLinks.route(location.href, ticker));
    }
    function clearReportRoute(goBack = false) {
        if (window.ReportLinks.requested(location.href) === null) return;
        if (goBack && history.state?.reportEntry === reportHistoryKey) history.back();
        else history.replaceState(history.state, '', window.ReportLinks.route(location.href, null));
    }
    function openLinkedReport() {
        if (!reportManifestReady) return;
        const requested = window.ReportLinks.requested(location.href);
        if (requested === null) {
            if (deepDiveModal.classList.contains('pdf-mode')) closeDeepDive(false);
            return;
        }
        const ticker = window.ReportLinks.resolve(requested, deepDiveArtifacts);
        if (ticker) { openDeepDive(ticker, false); return; }
        // No guessed paths, Markdown fallbacks or requests for unpublished reports.
        closeDeepDive(false);
        deepDiveModal.classList.add('pdf-mode');
        deepDiveModal.classList.remove('hidden');
        deepDiveTitle.textContent = tr('report_unavailable_title');
        modalCloseBtn.setAttribute('aria-label', tr('report_back'));
        const message = document.createElement('p');
        message.className = 'report-unavailable';
        message.textContent = tr('report_unavailable');
        deepDiveContent.appendChild(message);
        document.body.style.overflow = 'hidden';
        modalCloseBtn.focus({preventScroll: true});
    }
    window.addEventListener('popstate', openLinkedReport);
    // Prev/next navigation order for the deep-dive modal — rebuilt by
    // buildTable to mirror the table's current sort/filter order.
    let diveOrder = [];
    let diveIndex = -1;
    function loadDeepDiveManifest() {
        // Feature off → leave deepDiveAvailable empty, so formatCell adds no
        // .has-deep-dive class (no link styling / no ↗) and the tbody click
        // handler never opens a dive — clicks just fall through to row-expand.
        if (!DEEP_DIVES_ENABLED) return Promise.resolve();
        return fetch('deep-dives/index.json', { cache: 'no-cache' })
            .then((r) => (r.ok ? r.json() : []))
            .then((manifest) => {
                // All stock PDFs are public; legacy Markdown entries stay private.
                const entries = Array.isArray(manifest)
                    ? manifest.map(t => [t, {format: 'md'}]) : Object.entries(manifest || {});
                deepDiveArtifacts = new Map(entries.filter(([ticker, item]) =>
                    /^[A-Za-z0-9.^=-]+$/.test(ticker) && item?.format === 'pdf'));
                deepDiveAvailable = new Set(deepDiveArtifacts.keys());
            })
            .catch(() => { /* leave set empty — no tickers will appear clickable */ });
    }
    // Search the full roster. Only the separate research action requires a PDF.
    const searchInput = document.getElementById('company-search');
    const searchResults = document.getElementById('sc-search-results');
    const searchJump = document.getElementById('search-jump');
    const searchStocks = document.getElementById('search-stocks');
    const SEARCH_PAGE_SIZE = 16;
    let searchMatches = [];

    // Exact ticker, ticker prefix, company prefix, then partial matches.
    // Both the dropdown and the filtered views use the same matched tickers.
    function matchingStocks(query, englishRows) {
        const english = new Map(englishRows.map(r => [r.Ticker, r.Name]));
        const matches = [];
        for (const row of displayRows) {
            const ticker = row.Ticker;
            if (!ticker) continue;
            const name = listingName(row);
            const issuer = window.SP500?.member(ticker) || window.SP500?.member(ticker, true);
            const symbols = [ticker, ...(issuer?.symbols || [])].map(s => s.toLocaleLowerCase());
            const names = [name, row.Name, row._englishName, english.get(ticker), TAIWAN_ENGLISH_NAMES[ticker],
                issuer?.name, window.COMPANY_NAMES_ZH?.[ticker], issuer && window.SP500.companyName(ticker, 'zh-CN')]
                .filter(Boolean).map(v => v.toLocaleLowerCase());
            // Index share classes also accept exchange spellings such as BRK-B.
            const key = issuer ? query.replace('-', '.') : query;
            let score;
            if (symbols.includes(key)) score = 1000;
            else if (symbols.some(s => s.startsWith(key))) score = 500 - ticker.length;
            else if (names.some(n => n.startsWith(query))) score = 300;
            else if (symbols.some(s => s.includes(key))) score = 200;
            else if (names.some(n => n.includes(query))) score = 100;
            else continue;
            matches.push({ticker, name, score});
        }
        return matches.sort((a, b) => b.score - a.score);
    }

    function renderSearchResults() {
        searchStocks.replaceChildren();
        searchResults.classList.toggle('hidden', !companyQuery);
        if (!companyQuery) return;
        appendSearchMatches();
        searchResults.scrollTop = 0;
    }

    // A view may only contain a subset (e.g. Nasdaq-100). Make every match
    // reachable from the dropdown without building hundreds of rows per key.
    function appendSearchMatches() {
        const start = searchStocks.childElementCount;
        if (start >= searchMatches.length) return;
        const {escape, logo} = window.CompanyCards;
        const html = searchMatches.slice(start, start + SEARCH_PAGE_SIZE).map(({ticker, name}) => {
            const symbol = escape(ticker);
            const report = deepDiveAvailable.has(ticker)
                ? `<button type="button" class="lookup-report" data-search-report="${symbol}" aria-label="${escape(tr('cards_report') + ' · ' + ticker)}">${escape(tr('cards_report'))}</button>`
                : '';
            return `<div class="stock-suggestion">
                <button type="button" class="sc-search-result" data-ticker="${symbol}" aria-haspopup="dialog" aria-controls="company-overview" title="${escape(name)}">
                    ${indexActive() && !window.COMPANY_LOGOS?.[ticker]
                        ? window.SP500.monogram(ticker) : logo({name, logo: companyLogoSrc(ticker)})}
                    <span class="sc-search-result-ticker">${symbol}</span>
                    <span class="sc-search-result-name">${escape(name)}</span>
                </button>${report}
            </div>`;
        }).join('');
        searchStocks.insertAdjacentHTML('beforeend', html);
    }

    function clearSearch() {
        searchInput.value = '';
        companyQuery = '';
        renderData();
        renderSearchResults();
    }

    if (searchInput && searchResults) {
        if (/Mac|iPhone|iPad/.test(navigator.platform)) {
            document.querySelector('#sc-search kbd').textContent = '⌘ K';
        }
        document.addEventListener('keydown', e => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k' ||
                e.defaultPrevented || e.isComposing) return;
            if (opportunities?.modalOpen() || document.querySelector('dialog[open]') || !deepDiveModal.classList.contains('hidden')) return;
            const active = document.activeElement;
            if (active && active !== searchInput && (active.isContentEditable || active.matches('input, textarea, select'))) return;
            e.preventDefault();
            searchInput.focus({preventScroll: true});
            searchInput.select();
        });
        document.getElementById('clear-search').addEventListener('click', () => {
            clearSearch();
            searchInput.focus({preventScroll: true});
        });
        searchResults.addEventListener('scroll', () => {
            if (searchResults.scrollTop + searchResults.clientHeight >= searchResults.scrollHeight - 100) {
                appendSearchMatches();
            }
        }, {passive:true});
        searchJump.addEventListener('click', () => {
            searchResults.classList.add('hidden');
            const selected = document.querySelector('[data-portfolio-view][aria-pressed="true"]');
            const results = document.getElementById(selected.getAttribute('aria-controls'));
            results.focus({preventScroll: true});
            results.scrollIntoView({block: 'start'});
        });
        searchInput.addEventListener('input', (e) => {
            companyQuery = e.target.value.trim().toLocaleLowerCase();
            renderData();
            renderSearchResults();
        });
        // Re-open dropdown if the user clicks back into a non-empty input.
        searchInput.addEventListener('focus', () => {
            if (companyQuery && searchResults.classList.contains('hidden')) renderSearchResults();
        });
        // Safari can blur the input before a result receives its click.
        searchResults.addEventListener('mousedown', e => e.preventDefault());
        searchStocks.addEventListener('click', e => {
            const button = e.target.closest('button');
            if (!button) return;
            const {ticker, searchReport} = button.dataset;
            clearSearch();
            searchInput.focus({preventScroll: true});
            if (ticker && indexActive() && window.SP500.member(ticker, portfolioView === 'heatmap' && mapIndex === 'nasdaq100')) {
                return indexView.open(ticker, searchInput);
            }
            if (ticker && portfolioView === 'market' && opportunities?.open(ticker)) return;
            if (ticker && portfolioView === 'strength' && strength?.open(ticker)) return;
            if (ticker) cardBrowser.openCompany(ticker, searchInput);
            else if (deepDiveAvailable.has(searchReport)) openDeepDive(searchReport);
        });
        // Enter selects a company. Tab also reaches each separate report button.
        const searchBox = document.getElementById('sc-search');
        searchBox.addEventListener('keydown', e => {
            if (e.isComposing) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                clearSearch();
                searchInput.blur();
            } else if (e.key === 'Enter' && e.target === searchInput && companyQuery) {
                e.preventDefault();
                searchStocks.querySelector('.sc-search-result')?.click();
            } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !searchResults.classList.contains('hidden')) {
                const choices = [searchInput, ...searchStocks.querySelectorAll('.sc-search-result')];
                const current = choices.indexOf(e.target);
                if (current < 0) return;
                e.preventDefault();
                const step = e.key === 'ArrowDown' ? 1 : -1;
                choices[(current + step + choices.length) % choices.length].focus();
            }
        });
        // Click outside the search container closes the dropdown (keeps the
        // query so the user can re-focus to continue refining).
        searchBox.addEventListener('focusout', e => {
            if (!searchBox.contains(e.relatedTarget)) searchResults.classList.add('hidden');
        });
        document.addEventListener('click', (e) => {
            const container = searchBox;
            if (container && !container.contains(e.target)) {
                searchResults.classList.add('hidden');
            }
        });
    }

    // Discovery hint banner — auto-hide on first deep-dive open, persist via localStorage.
    const HINT_STORAGE_KEY = 'deepDiveHintDismissed';
    const hintBanner = document.getElementById('deep-dive-hint');
    if (hintBanner) {
        if (!DEEP_DIVES_ENABLED || localStorage.getItem(HINT_STORAGE_KEY) === '1') {
            hintBanner.classList.add('dismissed');   // feature off, or already dismissed
        }
        const hintDismissBtn = hintBanner.querySelector('.hint-dismiss');
        if (hintDismissBtn) {
            hintDismissBtn.addEventListener('click', () => dismissHint(true));
        }
    }
    function dismissHint(persist) {
        if (!hintBanner || hintBanner.classList.contains('dismissed')) return;
        hintBanner.classList.add('dismissed');
        if (persist) {
            try { localStorage.setItem(HINT_STORAGE_KEY, '1'); } catch (_) {}
        }
    }

    // Shared reference — modal is used for both deep-dive and chart modes,
    // and we swap the close button's aria-label between the two so screen
    // readers describe the right surface.
    const modalCloseBtn = deepDiveModal.querySelector('.modal-close');

    // Native dialog keeps ETF information separate from research/chart loading,
    // traps keyboard focus, and supports Escape without changing other modals.
    const etfInfoModal = document.getElementById('etf-info-modal');
    const etfInfoContent = document.getElementById('etf-info-content');
    const etfInfoClose = document.getElementById('etf-info-close');
    let etfInfoPreviousOverflow = '';
    function openEtfInfo() {
        const rows = displayRows;
        const row = rows.find(r => r.Ticker === 'DRAM');
        if (!row || !row._synthetic || etfInfoModal.open) return;
        const zh = currentLang === 'zh-CN';
        const copy = zh ? {
            intro: 'DRAM \u662f Roundhill Memory ETF\uff08\u4ea4\u6613\u6240\u4ea4\u6613\u57fa\u91d1\uff09\uff0c\u6295\u8d44\u4e8e\u4e00\u7bee\u5b50\u5185\u5b58\u548c\u5b58\u50a8\u516c\u53f8\uff0c\u800c\u4e0d\u662f\u5355\u4e00\u516c\u53f8\u3002',
            weights: '\u672c\u7ad9\u6a21\u578b\u6743\u91cd',
            custom: '\u4ee5\u4e0b\u4e3a\u672c\u7ad9\u9884\u6d4b\u4f7f\u7528\u7684\u56fa\u5b9a\u6743\u91cd\uff0c\u5e76\u975e\u57fa\u91d1\u53d1\u884c\u65b9\u7684\u5b9e\u65f6\u6301\u4ed3\u3002',
            total: '\u5408\u8ba1', how: '\u5b63\u5ea6\u4e0a\u6da8\u7a7a\u95f4\u5982\u4f55\u8ba1\u7b97',
            formula: '\u6bcf\u4e2a\u5b63\u5ea6\uff1a\u5c06\u5404\u516c\u53f8\u76f8\u5bf9\u5f53\u524d\u4ef7\u683c\u7684\u4e0a\u6da8\u767e\u5206\u6bd4\u4e58\u4ee5\u5176\u6743\u91cd\uff0c\u518d\u6c47\u603b\u3002DRAM \u76ee\u6807\u4ef7 = DRAM \u5f53\u524d\u4ef7\u683c \u00d7\uff081 + \u52a0\u6743\u4e0a\u6da8\u7a7a\u95f4\uff09\u3002',
            base: row._synthetic.base_method === 'fixed'
                ? '\u56fa\u5b9a Base\uff08\u6a21\u578b\u8bbe\u5b9a\uff09\uff1a'
                : '\u52a0\u6743 Base\uff1a',
            note: 'CXMT \u4f7f\u7528 688825.SH \u516c\u53f8\u6a21\u578b\u4ee3\u8868 BTMTQT8 TRS 052427 GS \u4e92\u6362\u655e\u53e3\u3002\u9884\u6d4b\u4e0d\u5305\u542b\u8d39\u7528\u3001\u6c47\u7387\u53d8\u52a8\u3001\u8ddf\u8e2a\u8bef\u5dee\u6216\u672a\u6765\u8c03\u4ed3\uff0c\u5e76\u975e\u53d1\u884c\u65b9\u7684\u9884\u6d4b\u3002',
            link: '\u57fa\u91d1\u53d1\u884c\u65b9\u7f51\u7ad9', close: '\u5173\u95ed ETF \u8bf4\u660e'
        } : {
            intro: 'DRAM is the Roundhill Memory ETF (exchange-traded fund). It provides exposure to a basket of memory and storage companies, rather than one individual company.',
            weights: 'Model weights',
            custom: 'These are the fixed weights used for forecasts on this website, not a live holdings feed from the ETF issuer.',
            total: 'Total', how: 'How quarterly upside is calculated',
            formula: "For each quarter, multiply each company's upside percentage versus its current price by its weight, then add the results. DRAM target price = DRAM current price \u00d7 (1 + weighted upside).",
            base: row._synthetic.base_method === 'fixed'
                ? 'Fixed Base score (set by the model author):'
                : 'Weighted Base (sum of each component Base x its weight):',
            note: "CXMT uses the 688825.SH company model to represent the BTMTQT8 TRS 052427 GS swap exposure. Forecasts exclude fees, FX moves, tracking differences and future rebalancing, and are not the issuer's forecasts.",
            link: 'ETF issuer website', close: 'Close ETF information'
        };
        etfInfoContent.replaceChildren();
        function textElement(tag, text, parent = etfInfoContent) {
            const element = document.createElement(tag);
            element.textContent = text;
            parent.appendChild(element);
            return element;
        }
        textElement('p', copy.intro);
        textElement('h3', copy.weights);
        textElement('p', copy.custom).className = 'etf-model-note';
        const list = document.createElement('ul');
        list.className = 'etf-weights';
        etfInfoContent.appendChild(list);
        for (const holding of row._synthetic.holdings) {
            const company = rows.find(r => r.Ticker === holding.ticker);
            const name = holding.ticker === '688825.SH' ? 'CXMT' : (company && company.Name) || holding.ticker;
            const item = document.createElement('li');
            const label = textElement('span', name, item);
            textElement('small', holding.ticker, label);
            textElement('strong', `${+(holding.weight * 100).toFixed(2)}%`, item);
            list.appendChild(item);
        }
        const total = row._synthetic.holdings.reduce((sum, h) => sum + h.weight, 0);
        textElement('p', `${copy.total}: ${+(total * 100).toFixed(2)}%`).className = 'etf-weight-total';
        textElement('h3', copy.how);
        textElement('p', copy.formula);
        textElement('p', `${row._baseCustom ? window.PersonalBase.labels(currentLang).personal + ':' : copy.base} ${Number(row.Base).toFixed(0)}`);
        if (row._baseCustom) textElement('p', window.PersonalBase.labels(currentLang).etf).className = 'etf-model-note';
        if (row._synthetic.ev_method === 'weighted') {
            textElement('p', zh
                ? 'DRAM 的概率加权上涨空间按各持仓的对应指标加权计算，采用当前股价和目标季度。基础分按持仓权重单独计算。'
                : 'EV Upside is the weighted average of the holdings’ EV Upside scores, using current prices and the active target quarter. Base is averaged separately.');
        }
        textElement('p', copy.note).className = 'etf-model-note';
        const link = textElement('a', copy.link);
        link.href = 'https://www.roundhillinvestments.com/etf/dram/';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        etfInfoClose.setAttribute('aria-label', copy.close);
        etfInfoPreviousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        etfInfoModal.showModal();
        etfInfoContent.scrollTop = 0;
    }
    etfInfoClose.addEventListener('click', () => etfInfoModal.close());
    etfInfoModal.addEventListener('click', e => {
        const rect = etfInfoModal.getBoundingClientRect();
        if (e.target === etfInfoModal && (e.clientX < rect.left || e.clientX > rect.right
                || e.clientY < rect.top || e.clientY > rect.bottom)) etfInfoModal.close();
    });
    etfInfoModal.addEventListener('close', () => {
        document.body.style.overflow = etfInfoPreviousOverflow;
        // Live-price refreshes may have replaced the original opener node.
        document.querySelector('.ticker-symbol.has-etf-info')?.focus({preventScroll: true});
    });

    function reportCompanyName(ticker, row) {
        const name = row?.Name || window.SP500?.companyName(ticker, currentLang) || ticker;
        return currentLang === 'zh-CN' ? window.Mandarin.name(ticker, name) : name;
    }

    function openDeepDive(ticker, updateRoute = true) {
        const artifact = deepDiveArtifacts.get(ticker);
        if (artifact?.format !== 'pdf' || !window.ReportReader) return;
        if (updateRoute) setReportRoute(ticker);
        if (activeReportTicker === ticker && deepDiveModal.classList.contains('pdf-mode') && !deepDiveModal.classList.contains('hidden')) return;
        if (deepDiveModal.classList.contains('hidden')) deepDiveOpener = document.activeElement;
        const request = ++deepDiveRequest;
        activeReportReader?.destroy();
        activeReportTicker = ticker;
        resetReportShare(ticker);
        deepDiveModal.classList.add('pdf-mode', 'dive-mode');
        deepDiveContent.classList.remove('modal-chart');
        deepDiveContent.classList.add('modal-pdf');
        dismissHint(true);
        const rows = displayRows;
        const row = rows.find(r => String(r.Ticker || '').trim() === ticker);
        deepDiveTitle.textContent = tr('report_title', { company: reportCompanyName(ticker, row) });
        const saved = new Date(artifact.updated || '');
        if (Number.isFinite(saved.getTime())) {
            const date = new Intl.DateTimeFormat(currentLang === 'zh-CN' ? 'zh-CN' : 'en-CA', {
                timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit'
            }).format(saved);
            const stamp = document.createElement('span');
            stamp.className = 'modal-updated';
            stamp.textContent = tr('report_updated', { date });
            deepDiveTitle.appendChild(stamp);
        }
        modalCloseBtn.setAttribute('aria-label', tr('report_back'));
        deepDiveModal.classList.remove('hidden');
        diveIndex = diveOrder.indexOf(ticker);
        updateDiveNav();
        document.body.style.overflow = 'hidden';
        const version = artifact.version ? '?v=' + encodeURIComponent(artifact.version) : '';
        const url = 'deep-dives/' + encodeURIComponent(ticker) + '.pdf' + version;
        activeReportReader = window.ReportReader.mount(deepDiveContent, url, {
            translate: tr,
            toolsHost: document.getElementById('report-reader-tools'),
            isCurrent: () => request === deepDiveRequest
        });
        modalCloseBtn.focus({ preventScroll: true });
    }

    // Closes the modal regardless of which mode (research report or
    // TradingView chart) was active. Same close routine for both — single
    // modal element, single set of dismiss handlers.
    function closeDeepDive(updateRoute = true) {
        if (updateRoute) clearReportRoute(true);
        ++deepDiveRequest;
        activeReportReader?.destroy();
        activeReportReader = null;
        resetReportShare();
        deepDiveModal.classList.add('hidden');
        deepDiveModal.classList.remove('dive-mode', 'pdf-mode');
        document.body.style.overflow = '';
        // Wipe any TradingView iframe so it stops fetching market data in
        // the background; clear the chart-mode class so the next deep-dive
        // open gets normal padding back.
        deepDiveContent.innerHTML = '';
        deepDiveContent.classList.remove('modal-chart', 'modal-pdf');
        const selector = portfolioView === 'cards' ? '[data-card-report="' : '.ticker-symbol[data-ticker="';
        const replacement = document.querySelector(selector + CSS.escape(activeReportTicker) + '"]');
        const opener = deepDiveOpener?.isConnected && deepDiveOpener !== document.body && deepDiveOpener.getClientRects().length
            ? deepDiveOpener : replacement;
        opener?.focus({ preventScroll: true });
        deepDiveOpener = null;
        activeReportTicker = '';
    }

    // Prev/next deep-dive navigation. diveOrder mirrors the table's
    // current sort/filter order (rebuilt by buildTable); diveIndex tracks
    // the open dive's position in it. Buttons disable at the ends, and
    // hide entirely when the open ticker isn't in the current order
    // (e.g. opened via search while filtered out).
    const divePrevBtn = document.getElementById('dive-prev');
    const diveNextBtn = document.getElementById('dive-next');
    function updateDiveNav() {
        if (!divePrevBtn || !diveNextBtn) return;
        const inOrder = diveIndex >= 0 && diveOrder.length > 1;
        divePrevBtn.style.display = inOrder ? '' : 'none';
        diveNextBtn.style.display = inOrder ? '' : 'none';
        if (!inOrder) return;
        divePrevBtn.disabled = diveIndex <= 0;
        diveNextBtn.disabled = diveIndex >= diveOrder.length - 1;
    }
    function stepDive(delta) {
        if (diveIndex < 0) return;
        const next = diveIndex + delta;
        if (next < 0 || next >= diveOrder.length) return;
        openDeepDive(diveOrder[next]);
    }
    if (divePrevBtn) divePrevBtn.addEventListener('click', (e) => { e.stopPropagation(); stepDive(-1); });
    if (diveNextBtn) diveNextBtn.addEventListener('click', (e) => { e.stopPropagation(); stepDive(1); });

    // === TradingView Chart Modal ===
    // Same modal element as the deep-dive (#deep-dive-modal) but rendered
    // with TradingView's free Advanced Chart Widget instead of markdown.
    //
    // We embed via a direct <iframe> against tradingview.com's widgetembed
    // endpoint — same iframe the official tv.js constructor produces under
    // the hood, but no external script load required. This avoids:
    //   * adblock heuristics that occasionally nuke `s3.tradingview.com/tv.js`
    //   * silent constructor failures when global `TradingView` is shadowed
    //   * cold-start latency from a CDN script fetch on first chart open
    // The iframe loads on demand and is torn down on modal close.

    // Map a Yahoo-style ticker (the format we store in data.js) to the
    // TradingView "EXCHANGE:SYMBOL" syntax their widget expects. Yahoo uses
    // dot-suffixes for non-US listings (.KS, .TW, .HK, etc.); TradingView
    // uses an explicit exchange prefix. For US tickers (no dot suffix), we
    // omit the prefix and let TradingView auto-resolve.
    //
    // Returns null when we don't know how to map the ticker — caller shows
    // a graceful "no chart available" message instead of a broken widget.
    function toTradingViewSymbol(yahooTicker) {
        if (!yahooTicker) return null;
        // Strip any annotation in parens like "AVGO (Broadcom)" → "AVGO".
        const raw = String(yahooTicker).split('(')[0].trim();
        if (!raw) return null;
        // Bare-ticker overrides: a few rows are stored without an exchange
        // suffix in data.js (NKT, ALRIB, XFAB) but aren't US-listed, so
        // TradingView's auto-resolve guesses wrong. Pin them explicitly.
        const BARE_TO_TV = {
            'BRK.B': 'NYSE:BRK.B', 'BF.B': 'NYSE:BF.B',
            'XFAB':  'EURONEXT:XFAB',   // X-FAB Silicon Foundries (Euronext Paris)
            'NKT':   'OMXCOP:NKT',      // NKT A/S (Copenhagen)
            'ALRIB': 'EURONEXT:ALRIB',  // Riber (Euronext Paris)
        };
        if (BARE_TO_TV[raw.toUpperCase()]) return BARE_TO_TV[raw.toUpperCase()];
        // Split base + Yahoo suffix
        const parts = raw.split('.');
        const base = parts[0].trim().toUpperCase();
        const suffix = (parts[1] || '').trim().toUpperCase();
        if (!base) return null;
        // Yahoo suffix → TradingView exchange prefix. The mapping covers
        // every market currently present in the portfolio; add new entries
        // here if a future row introduces an unmapped exchange.
        const SUFFIX_TO_TV = {
            '':    null,        // US — let TradingView auto-resolve
            'KS':  'KRX',       // Korea (KOSPI)
            'KQ':  'KOSDAQ',    // Korea KOSDAQ
            'TW':  'TWSE',      // Taiwan main board
            'TWO': 'TPEX',      // Taiwan over-the-counter
            'HK':  'HKEX',      // Hong Kong
            'SS':  'SSE',       // Shanghai
            'SH':  'SSE',
            'SSE': 'SSE',
            'VI':  'VIE',       // Vienna
            'SZ':  'SZSE',      // Shenzhen
            'T':   'TSE',       // Tokyo
            'ST':  'OMXSTO',    // Stockholm
            'CO':  'OMXCOP',    // Copenhagen
            'HE':  'OMXHEX',    // Helsinki
            'OL':  'OSL',       // Oslo
            'L':   'LSE',       // London
            'PA':  'EURONEXT',  // Paris
            'AS':  'EURONEXT',  // Amsterdam
            'BR':  'EURONEXT',  // Brussels
            'LS':  'EURONEXT',  // Lisbon
            'MI':  'MIL',       // Milan
            'DE':  'XETR',      // Xetra
            'F':   'FWB',       // Frankfurt
            'SW':  'SIX',       // Swiss SIX
            'VX':  'SIX',       // Swiss (legacy)
            'TO':  'TSX',       // Toronto
            'V':   'TSXV',      // TSX Venture
            'AX':  'ASX',       // Australia
            'NZ':  'NZX',       // New Zealand
            'BO':  'BSE',       // Bombay
            'NS':  'NSE',       // National Stock Exchange of India
            'SI':  'SGX',       // Singapore
            'MX':  'BMV',       // Mexico
            'SR':  'TADAWUL',
            'SA':  'BMFBOVESPA',// Brazil B3
        };
        if (!(suffix in SUFFIX_TO_TV)) {
            // Unknown suffix — best-effort: let TV auto-resolve. Logged so
            // an unmapped exchange can be added to the table above.
            console.warn('No TradingView prefix mapping for Yahoo suffix:', suffix, 'in', yahooTicker);
            return base;
        }
        if (suffix === 'HK' && /^\d+$/.test(base)) return 'HKEX:' + Number(base);
        const prefix = SUFFIX_TO_TV[suffix];
        return prefix ? `${prefix}:${base}` : base;
    }

    // Only first-party chart links on the public site qualify. Keep widget HTML,
    // credits, private exports and previews separate from referral traffic.
    const tvPartner = ['https://www.1aminvesting.com', 'https://1aminvesting.com'].includes(location.origin) ? {
        disclosure: () => tr('tv_commission'),
        tag(link, placement) {
            const url = new URL(link.href);
            if (url.origin !== 'https://www.tradingview.com' || url.pathname !== '/chart/' ||
                !url.searchParams.get('symbol')) return;
            url.searchParams.set('aff_id', '1178911');
            url.searchParams.set('aff_sub', placement);
            url.searchParams.set('source', '1amInvesting');
            link.href = url.href;
            link.rel = 'noopener sponsored nofollow';
            link.referrerPolicy = 'origin';
        }
    } : null;

    function openChart(ticker) {
        if (!ticker) return;
        clearReportRoute();
        resetReportShare();
        if (deepDiveModal.classList.contains('hidden')) deepDiveOpener = document.activeElement;
        ++deepDiveRequest;
        activeReportReader?.destroy();
        activeReportReader = null;
        activeReportTicker = ticker;
        deepDiveModal.classList.remove('pdf-mode');
        deepDiveContent.classList.remove('modal-pdf');
        const tvSymbol = toTradingViewSymbol(ticker);
        deepDiveTitle.textContent = `${ticker} ${tr('modal_chart_suffix')}`;
        if (modalCloseBtn) modalCloseBtn.setAttribute('aria-label', tr('modal_chart_close_label'));
        deepDiveContent.innerHTML = `<p class="modal-loading">${tr('modal_loading')}</p>`;
        deepDiveModal.classList.remove('hidden');
        deepDiveModal.classList.remove('dive-mode');   // hide prev/next arrows in chart mode
        document.body.style.overflow = 'hidden';
        deepDiveContent.scrollTop = 0;

        if (!tvSymbol) {
            deepDiveContent.innerHTML =
                `<p style="color:#ef4444">${tr('chart_no_symbol', {ticker})}</p>`;
            return;
        }

        // Build the TradingView widgetembed URL. Mirrors the URL the
        // official tv.js constructor produces, just assembled by us so we
        // don't need to load their script.
        const isLight = document.body.classList.contains('light-mode');
        const params = new URLSearchParams({
            symbol: tvSymbol,
            // Default to Weekly — coarser candles read better at a glance
            // for the long-term / supercycle thesis this dashboard is
            // built around. User can still flip to 1m / 30m / 1h / 1D /
            // 1M from the chart's own interval picker.
            interval: 'W',
            theme: isLight ? 'light' : 'dark',
            style: '1',                 // candles
            timezone: 'Etc/UTC',
            locale: currentLang === 'zh-CN' ? 'zh_CN' : 'en',
            toolbarbg: isLight ? 'F1F3F6' : '131722',
            hidesidetoolbar: '0',
            withdateranges: '1',
            allow_symbol_change: '1',
            save_image: '0',
            studies: 'MASimple@tv-basicstudies',
            hideideas: '1',
        });
        if (currentLang === 'zh-CN') {
            const up = isLight ? '#b42332' : '#fb8890';
            const down = isLight ? '#087348' : '#43dba4';
            const candles = {};
            for (const prefix of ['', 'border', 'wick']) {
                candles['mainSeriesProperties.candleStyle.' + (prefix ? prefix + 'UpColor' : 'upColor')] = up;
                candles['mainSeriesProperties.candleStyle.' + (prefix ? prefix + 'DownColor' : 'downColor')] = down;
            }
            params.set('overrides', JSON.stringify(candles));
            params.set('studies_overrides', JSON.stringify({'volume.volume.color.0':down, 'volume.volume.color.1':up}));
        }
        const iframeSrc = `https://www.tradingview.com/widgetembed/?${params.toString()}`;
        // Direct link to TradingView's own chart page — persistent escape
        // hatch in the top-right of the modal. Always visible, so even if
        // the iframe is blocked by an adblocker the visitor has a way to
        // reach the chart in a new tab.
        const tvFullUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`;
        // .modal-chart on the modal-content swaps the padded markdown layout
        // for an edge-to-edge chart layout (CSS class-based, works in every
        // browser — :has() fallback wasn't reliable in older Safari).
        deepDiveContent.classList.add('modal-chart');
        // Build the chart container with createElement so we can attach the
        // iframe load handler BEFORE the request kicks off — innerHTML +
        // querySelector races the iframe's own load event on fast networks
        // and we miss it, which leaves the blocked-state overlay covering a
        // working chart. The toolbar is rendered as static HTML.
        const wrap = document.createElement('div');
        wrap.className = 'tv-chart-container';
        wrap.innerHTML =
            `<div class="tv-chart-toolbar">` +
                `<a class="tv-open-link" href="${tvFullUrl}" target="_blank" rel="noopener noreferrer">${tr('chart_open_in_tv')}</a>` +
            `</div>` +
            `<div class="tv-chart-frame-wrap"></div>`;
        if (tvPartner) {
            const link = wrap.querySelector('.tv-open-link');
            const note = document.createElement('small');
            note.className = 'tv-partner-note';
            note.textContent = tvPartner.disclosure();
            link.before(note);
            tvPartner.tag(link, 'Chart');
        }
        const frameWrap = wrap.querySelector('.tv-chart-frame-wrap');
        const iframe = document.createElement('iframe');
        iframe.className = 'tv-chart-iframe';
        iframe.setAttribute('allowtransparency', 'true');
        iframe.setAttribute('scrolling', 'no');
        iframe.setAttribute('allowfullscreen', '');
        iframe.title = `${ticker} chart`;
        iframe.src = iframeSrc;
        frameWrap.appendChild(iframe);

        deepDiveContent.innerHTML = '';
        deepDiveContent.appendChild(wrap);
    }

    // Close handlers: any element marked with data-modal-close, plus Escape key.
    deepDiveModal.addEventListener('click', (e) => {
        if (e.target.closest('[data-modal-close]')) closeDeepDive();
    });
    document.addEventListener('keydown', (e) => {
        if (shareDialog.open) return; // Native dialog owns Escape/focus while sharing.
        if (deepDiveModal.classList.contains('hidden')) return;
        if (e.key === 'Escape') {
            closeDeepDive();
        } else if (e.key === 'Tab' && deepDiveModal.classList.contains('pdf-mode')) {
            const focusable = Array.from(deepDiveModal.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]'))
                .filter(el => el.getClientRects().length);
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (e.shiftKey && (document.activeElement === first || !deepDiveModal.contains(document.activeElement))) {
                e.preventDefault(); last?.focus();
            } else if (!e.shiftKey && (document.activeElement === last || !deepDiveModal.contains(document.activeElement))) {
                e.preventDefault(); first?.focus();
            }
        } else if (deepDiveModal.classList.contains('dive-mode') && !deepDiveModal.classList.contains('pdf-mode')) {
            // Arrow keys page through deep-dives in table order.
            if (e.key === 'ArrowLeft') stepDive(-1);
            else if (e.key === 'ArrowRight') stepDive(1);
        }
    });

    // === Live price polling ===
    // Fetches live.json from GitHub's raw content endpoint every 30
    // seconds and patches Price / Change % / Entry / Total / Upside
    // into the in-memory dataset before re-rendering. The file is updated
    // every ~2 minutes by a GitHub Action (refresh-live-prices.yml) that
    // force-pushes a single-commit orphan branch `live-prices`. Netlify
    // ignores that branch, so the entire price-refresh loop costs zero
    // Netlify build credits.
    //
    // Why raw.githubusercontent.com — and NOT jsdelivr:
    //   - We tried jsdelivr first because its CDN respects per-URL caching.
    //     But jsdelivr resolves `@branch-name` to a commit SHA and caches
    //     that resolution for hours. When our cron force-pushes a new
    //     commit (replacing the branch tip), jsdelivr keeps serving the
    //     OLD resolved SHA — we observed 8+ hours of stale content this way.
    //   - raw.githubusercontent.com proxies GitHub directly with NO SHA
    //     resolution layer. It always reflects the current branch HEAD.
    //   - The trade-off: raw's Fastly edge has a 5-min `max-age=300` TTL
    //     and ignores query strings for cache-keying. So worst-case
    //     staleness is ~5 min, not the 30-s poll interval. Still way
    //     better than the 8-hour jsdelivr failure mode.
    //
    // Aggressive freshness strategy:
    //   1. `cache: 'reload'` forces a network request every poll,
    //      bypassing the browser's HTTP cache entirely.
    //   2. The `?t=<bucket>` query string changes every 15 seconds so
    //      the URL appears unique — doesn't help with raw's Fastly cache
    //      (it ignores query strings) but harmless and protects against
    //      any browser-side cache shenanigans.
    //   3. The Page Visibility API triggers an immediate refresh when
    //      the user switches back to the tab, eliminating the
    //      "came back to stale data" feeling that browser background
    //      throttling otherwise creates.
    //   4. A visible "Last updated Xs ago" indicator in the header lets
    //      you SEE the polling working — if the timestamp stops
    //      ticking, something's wrong.
    //
    // Graceful failure model: if the fetch fails (network blip, CDN
    // hiccup, GHA hasn't run yet), we silently leave whatever data.js
    // currently has in place. The site never looks broken.
    const LIVE_JSON_URL = 'https://raw.githubusercontent.com/TalentedTom/1amInvesting/refs/heads/live-prices/live.json';
    const LIVE_POLL_INTERVAL_MS = 30 * 1000;   // 30 s — matches cache-bust bucket; tight enough to feel live
    let lastLiveTs = null;       // de-dupe: skip re-render if the file hasn't changed
    let lastLiveFetchAt = null;  // wall-clock ms when the most recent successful fetch landed
    let lastLiveDataMs = null;   // epoch ms parsed from live.json's own `ts` — when the DATA was generated

    async function fetchLiveData() {
        // Cache-bust with a 15-second-bucketed query string. Bucketing
        // (rather than a unique per-request timestamp) lets the CDN edge
        // cache the response once per bucket — many users hit the same
        // URL within a 15-second window, sparing the origin.
        const bucket = Math.floor(Date.now() / 15000);
        const url = `${LIVE_JSON_URL}?t=${bucket}`;
        try {
            // `cache: 'reload'` skips the browser's HTTP cache entirely
            // and forces a network request. Combined with the bucketed
            // query string, every poll either hits a same-bucket CDN
            // cache (fast) or fetches origin (fresh).
            const r = await fetch(url, { cache: 'reload' });
            if (!r.ok) return null;
            const j = await r.json();
            // Schema sanity: require ts + tickers fields. Bail on anything else.
            if (!j || !j.tickers || typeof j.tickers !== 'object') return null;
            return j;
        } catch (_) {
            return null;
        }
    }

    // Merge live values into the in-memory dataset across all language
    // arrays so the table reflects fresh prices regardless of the current
    // language selection.
    function applyLiveData(live) {
        const full = window.PORTFOLIO_DATA;
        if (!full || !full.en || !live || !live.tickers) return false;
        latestQuotes = live.tickers;
        indexDay = window.HeatMap?.dailySnapshot(live.index_day);
        marketCapFilter?.setQuotes(live.tickers);
        let touched = marketCapFilter?.setSnapshot(live.market_caps) || false;
        for (let i = 0; i < full.en.length; i++) {
            const ticker = (full.en[i] && full.en[i].Ticker || '').trim();
            if (!ticker) continue;
            const live_t = live.tickers[ticker];
            if (!live_t) continue;
            // Patch each defined field across every language array
            for (const lang in full) {
                const arr = full[lang];
                if (!Array.isArray(arr) || i >= arr.length) continue;
                if (live_t.price !== undefined) arr[i]['Current Price'] = live_t.price;
                if (live_t.change_pct !== undefined) arr[i]['Change %'] = live_t.change_pct;
                if (live_t.entry !== undefined) arr[i]['Entry'] = live_t.entry;
                if (live_t.total !== undefined) arr[i]['Total'] = live_t.total;
                if (live_t.ev_upside !== undefined) arr[i]['EV Upside'] = live_t.ev_upside;
                if (live_t.upside !== undefined) arr[i]['Upside'] = live_t.upside;
            }
            touched = true;
        }
        // Live prices just changed, so every quarter's %-vs-price badge is now
        // stale. The cache is keyed on the (reused) row objects, so drop it
        // wholesale to force a recompute on the re-render that follows.
        if (touched) {
            _qPctCache = new WeakMap();
        }
        return touched;
    }

    // === Column-info popover ============================================
    // Tiny floating tooltip that appears below the "?" button next to
    // certain column headers (FY27 / FY28 currently). Click the button
    // to open, click anywhere else or press Escape to close. Only one
    // popover is on screen at any time.
    let activeColInfoPopover = null;
    function closeColInfoPopover() {
        if (activeColInfoPopover) {
            activeColInfoPopover.remove();
            activeColInfoPopover = null;
        }
    }
    function showColInfoPopover(anchorEl, text) {
        // Toggle behaviour: clicking the same button that's already open
        // dismisses the popover (no jump-back-after-blink UX).
        if (activeColInfoPopover && activeColInfoPopover._anchor === anchorEl) {
            closeColInfoPopover();
            return;
        }
        closeColInfoPopover();
        const pop = document.createElement('div');
        pop.className = 'col-info-popover';
        pop.textContent = text;
        pop.setAttribute('role', 'tooltip');
        pop.style.visibility = 'hidden';   // measure before placing
        document.body.appendChild(pop);

        // Position below + slightly left-of-center under the button.
        // Clamp horizontally so the popover stays inside the viewport.
        const aRect = anchorEl.getBoundingClientRect();
        const pRect = pop.getBoundingClientRect();
        const margin = 8;
        const anchorCenter = aRect.left + aRect.width / 2;
        let left = anchorCenter - pRect.width / 2;
        left = Math.max(margin, Math.min(left, window.innerWidth - pRect.width - margin));
        const top = aRect.bottom + window.scrollY + 6;
        pop.style.left = `${left + window.scrollX}px`;
        pop.style.top = `${top}px`;
        pop.style.visibility = '';

        activeColInfoPopover = pop;
        pop._anchor = anchorEl;
    }
    // Outside-click and Escape dismiss the popover. Using document-level
    // listeners (registered once at boot) instead of per-popover
    // listeners to avoid leaks across opens/closes.
    document.addEventListener('click', (e) => {
        if (!activeColInfoPopover) return;
        if (e.target.closest('.col-info-popover')) return;
        if (e.target.closest('.col-info-btn')) return;   // button toggles itself
        closeColInfoPopover();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && activeColInfoPopover) closeColInfoPopover();
    });
    // Reposition or close on scroll/resize so the popover doesn't float
    // detached from its anchor when the table scrolls.
    window.addEventListener('scroll', closeColInfoPopover, true);
    window.addEventListener('resize', closeColInfoPopover);

    async function pollLiveData(initial = false) {
        if (!document.hidden) strength?.refreshScores();
        const live = await fetchLiveData();
        if (!live) return;
        // CDN edges can return an older snapshot after a newer one arrived.
        // Never roll quote values or their freshness timestamp backwards.
        const incomingDataMs = Date.parse(live.ts);
        if (isFinite(incomingDataMs) && lastLiveDataMs !== null && incomingDataMs < lastLiveDataMs) return;
        // Record successful-fetch wall clock so the "Last updated" UI can
        // age-stamp the most recent data, even when the payload hasn't
        // changed since the previous poll. Also parse the payload's OWN
        // timestamp — the data's generation time — which is what the
        // freshness pill reports (fetch time would claim "Live · 5s ago"
        // on a weekend while showing Friday's prices).
        lastLiveFetchAt = Date.now();
        if (live.ts) {
            const parsed = Date.parse(live.ts);
            if (isFinite(parsed)) lastLiveDataMs = parsed;
        }
        updateLiveStatus();
        // Skip the data-patch work if the file hasn't been re-stamped
        // since our last poll — but we still updated the timestamp above
        // so the user sees the polling heartbeat.
        if (live.ts && live.ts === lastLiveTs) return;
        lastLiveTs = live.ts || null;
        const patched = applyLiveData(live);
        if (patched && !initial) {
            // Re-render only when there's actually new data AND we already
            // rendered once. On the initial poll, the main render loop will
            // pick up the patched data without us needing to re-trigger.
            renderData();
        }
    }

    // === Live-status indicator ===
    // Small element in the header (".live-status") shows "Live · 5s ago"
    // when the polling is healthy and "Live · — " when no fetch has
    // succeeded yet. Updated on every successful poll and every 5s by
    // the heartbeat timer so the "Xs ago" counter keeps ticking visibly.
    function formatAgo(ms) {
        const sec = Math.max(0, Math.floor(ms / 1000));
        if (sec < 60) return currentLang === 'zh-CN' ? sec + '秒前' : `${sec}s ago`;
        const min = Math.floor(sec / 60);
        if (min < 60) return currentLang === 'zh-CN' ? min + '分钟前' : `${min}m ago`;
        const hr = Math.floor(min / 60);
        return currentLang === 'zh-CN' ? hr + '小时前' : `${hr}h ago`;
    }
    // The pill reports DATA freshness (live.json's own generation
    // timestamp), not fetch freshness. Two states:
    //   fresh (< 20 min): green pulsing dot, "Live · 3m ago"
    //   stale (>= 20 min — market closed, cron down): amber static dot,
    //          "As of Fri 16:59" — honest about showing old prices.
    // Falls back to fetch-age behavior if the payload had no parsable ts.
    const LIVE_STALE_MS = 20 * 60 * 1000;
    function updateLiveStatus() {
        const el = document.getElementById('live-status');
        if (!el) return;
        const wrap = el.closest('.live-status-wrap');
        const labelEl = wrap ? wrap.querySelector('.live-label') : null;
        if (lastLiveFetchAt == null) {
            el.textContent = '· —';
            el.classList.remove('live-fresh');
            if (wrap) wrap.classList.remove('live-stale');
            return;
        }
        const dataMs = lastLiveDataMs != null ? lastLiveDataMs : lastLiveFetchAt;
        const ageMs = Date.now() - dataMs;
        const stale = ageMs >= LIVE_STALE_MS;
        if (stale) {
            const d = new Date(dataMs);
            const stamp = d.toLocaleString(currentLang === 'zh-CN' ? 'zh-CN' : 'en-US',
                { weekday: 'short', hour: '2-digit', minute: '2-digit' });
            if (labelEl) labelEl.textContent = tr('asof_label');
            el.textContent = ` ${stamp}`;
            el.classList.remove('live-fresh');
            if (wrap) wrap.classList.add('live-stale');
        } else {
            if (labelEl) labelEl.textContent = tr('live_label');
            el.textContent = `· ${formatAgo(ageMs)}`;
            el.classList.add('live-fresh');
            if (wrap) wrap.classList.remove('live-stale');
        }
    }
    // Heartbeat that keeps the "Xs ago" counter moving between actual fetches.
    setInterval(updateLiveStatus, 5 * 1000);


    // Page Visibility — kick a fresh poll the moment the tab regains focus.
    // Browsers throttle setInterval in background tabs (Chrome: max 1/min),
    // so coming back to the tab after a few minutes would otherwise show
    // stale data until the next throttled fire. This eliminates that gap.
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) pollLiveData(false);
    });

    function marketCompany(r) {
        return {
            ticker: r.Ticker, name: listingName(r),
            unavailable:window.InvestorTools?.reason(r,TARGET_QUARTER,currentLang==='zh-CN'),
            unit: listingUnit(r), base: parseLooseNumber(r._sourceBase),
            forecasts: QUARTER_COLS.map(q => parseLooseNumber(r[q])),
            upsides: QUARTER_COLS.map(q => quarterPctChanges(r).get(q)),
            referenceDate: r._referenceDate,
            logo: window.COMPANY_LOGOS?.[r.Ticker]?.src,
            description: window.COMPANY_DESCRIPTIONS[r.Ticker]?.[currentLang === 'zh-CN' ? 1 : 0]
        };
    }

    // Initialize Data from global JS variable
    function renderData() {
        try {
            const fullData = window.PORTFOLIO_DATA;
            if (!fullData || !fullData[currentLang]) return;
            // Search and company overviews always have the entire published roster.
            const rows = window.ResearchRoster.extend(fullData[currentLang], indexDay);
            const data = personalBases.project(rows);
            for (const row of data) {
                // Keep the full USD amount on the display copy for numeric sorting.
                row[MARKET_CAP] = row._synthetic ? null : row._research ? row._cap : marketCapFilter?.amount(row.Ticker);
                if (row._research && Number.isFinite(row[TARGET_QUARTER]) && row['Current Price'] > 0) {
                    row.Upside = scaledUpside(row);
                    row['EV Upside'] = scaledEvUpside(row);
                }
                if (currentLang === 'zh-CN') row.Name = window.Mandarin.name(row.Ticker, row.Name);
            }
            displayRows = data;
            const enData = fullData['en'] || data;
            marketCapFilter?.setLabels(marketCapLabels());

            // Rebuild ETF forecasts after live quotes and before filtering/sorting.
            // Only synthetic rows change; ordinary Excel targets stay untouched.
            window.SyntheticPortfolios.refresh(data, QUARTER_COLS, parseLooseNumber, TARGET_QUARTER);
            personalBases.finish(data, parseLooseNumber, TARGET_QUARTER);
            investorTools?.update();
            data.filter(row => row._synthetic).forEach(row => _qPctCache.delete(row));

            // A query temporarily bypasses the browsing filters. Clearing it
            // restores the same group, regions, cap range and Starred selection.
            const searching = !!companyQuery;
            const starsOnly = watchlistOnly && !searching;
            const passesFilters = row => searching || ((!starsOnly || watchlist.has(row.Ticker)) &&
                (!marketCapFilter || (row._research
                    ? marketCapFilter.matchesAmount(row.Ticker, row[MARKET_CAP])
                    : marketCapFilter.matches(row.Ticker, !!row._synthetic))));
            const validData = data.filter(row => row.Ticker && passesFilters(row));

            // === Compute live ranks based on current Total ===
            // The Rank column in data.js was authored manually (or by a prior
            // run) and may be stale relative to the latest cron-computed Total.
            // We recompute ranks here every render so the table always reflects
            // current scores. Unranked rows (Rank "—" or non-numeric) stay
            // unranked — they're placeholders and never receive a number.
            const isRanked = (row) => {
                const r = row && row['Rank'];
                if (r === '' || r === '—' || r === null || r === undefined) return false;
                return !isNaN(parseFloat(r));
            };

            const ranked = validData.filter(isRanked).slice().sort((a, b) => {
                const at = parseFloat(a['Total']);
                const bt = parseFloat(b['Total']);
                if (isNaN(at) && isNaN(bt)) return 0;
                if (isNaN(at)) return 1;
                if (isNaN(bt)) return -1;
                return bt - at;   // higher Total first
            });

            // Competition ranking: tied Totals share a rank, next rank skips
            // ahead. Mirrors the analyst's existing convention (1, 2, 3, 3, 5…).
            let _prevTotal = null;
            let _lastRank = 0;
            ranked.forEach((row, idx) => {
                const t = parseFloat(row['Total']);
                if (t === _prevTotal) {
                    row._displayRank = _lastRank;
                } else {
                    row._displayRank = idx + 1;
                    _lastRank = row._displayRank;
                    _prevTotal = t;
                }
            });
            validData.forEach((row) => {
                if (!isRanked(row)) row._displayRank = row._research || row.Rank === '' ? null : '—';
            });

            // === Sort the rows for display ===
            // Active research can lack a master rank. Only archive placeholders stay pinned.
            const pinUnrankedComparator = (a, b) => {
                const aR = a._displayRank !== '—';
                const bR = b._displayRank !== '—';
                if (aR && !bR) return -1;
                if (!aR && bR) return 1;
                if (!aR && !bR) return 0;
                return null;   // both ranked — caller decides
            };

            if (sortState.col) {
                const col = sortState.col;
                const isMissing = v => v === undefined || v === null || v === "";
                const toNum = v => parseFloat(String(v).replace(/[$,%]/g, ''));
                validData.sort((a, b) => {
                    const pinned = pinUnrankedComparator(a, b);
                    if (pinned !== null) return pinned;

                    // For the Rank column specifically, sort by the live
                    // computed rank rather than the stale stored value.
                    if (col === 'Rank') {
                        const aR = a._displayRank;
                        const bR = b._displayRank;
                        if (aR == null || bR == null) return Number(aR == null) - Number(bR == null);
                        return sortState.asc ? aR - bR : bR - aR;
                    }

                    // For quarter columns, sort by the QoQ % change badge — the
                    // number the analyst actually cares about — rather than the
                    // raw share price. Rows with no % for that quarter sink to
                    // the bottom regardless of sort direction.
                    if (QUARTER_COLS.indexOf(col) !== -1) {
                        const aPct = quarterPctChanges(a).get(col);
                        const bPct = quarterPctChanges(b).get(col);
                        const aHas = aPct !== undefined;
                        const bHas = bPct !== undefined;
                        if (!aHas && !bHas) return 0;
                        if (!aHas) return 1;
                        if (!bHas) return -1;
                        return sortState.asc ? aPct - bPct : bPct - aPct;
                    }

                    // EV Upside and Upside are re-derived at 25x/30x. EV's
                    // increment is Base x (k-1) x T/P — per-row, so scaling is
                    // NOT order-preserving across rows. Sorting the stored 20x
                    // figures would silently disagree with the displayed order,
                    // so sort the same values the table shows.
                    const rawA = col === 'EV Upside' ? scaledEvUpside(a)
                               : col === 'Upside'    ? scaledUpside(a)
                               : col === '_upsideMix' ? upsideMix(a)?.growth
                               : col === 'Name' ? window.CompanyCards.companyName(a, currentLang, TAIWAN_ENGLISH_NAMES)
                               : a[col];
                    const rawB = col === 'EV Upside' ? scaledEvUpside(b)
                               : col === 'Upside'    ? scaledUpside(b)
                               : col === '_upsideMix' ? upsideMix(b)?.growth
                               : col === 'Name' ? window.CompanyCards.companyName(b, currentLang, TAIWAN_ENGLISH_NAMES)
                               : b[col];
                    const emptyA = isMissing(rawA);
                    const emptyB = isMissing(rawB);
                    if (emptyA && emptyB) return 0;
                    if (emptyA) return 1;
                    if (emptyB) return -1;

                    const numA = toNum(rawA);
                    const numB = toNum(rawB);
                    const aIsNum = !isNaN(numA);
                    const bIsNum = !isNaN(numB);
                    if (aIsNum && bIsNum) return sortState.asc ? numA - numB : numB - numA;
                    if (aIsNum) return -1;
                    if (bIsNum) return 1;

                    const sA = String(rawA).toLowerCase();
                    const sB = String(rawB).toLowerCase();
                    if (sA < sB) return sortState.asc ? -1 : 1;
                    if (sA > sB) return sortState.asc ? 1 : -1;
                    return 0;
                });
            } else {
                // Default order: live rank ascending (= Total descending),
                // unranked pinned at the bottom in original data.js order.
                validData.sort((a, b) => {
                    const pinned = pinUnrankedComparator(a, b);
                    if (pinned !== null) return pinned;
                    return (a._displayRank ?? Infinity) - (b._displayRank ?? Infinity);
                });
            }

            const showIndex = indexActive();
            const nasdaq = portfolioView === 'heatmap' && mapIndex === 'nasdaq100';
            const inIndex = row => window.SP500.member(row.Ticker, nasdaq);
            searchMatches = searching ? matchingStocks(companyQuery, enData) : [];
            const matched = companyQuery && new Set(searchMatches.map(r => r.ticker));
            const candidates = showIndex ? validData.filter(inIndex) : validData;
            const shown = matched ? candidates.filter(r => matched.has(r.Ticker)) : candidates;
            diveOrder = shown.map(row => row.Ticker).filter(t => deepDiveAvailable.has(t));
            const note = document.getElementById('reference-price-note');
            note.hidden = !['cards','table'].includes(portfolioView) || !shown.some(r => r._referenceDate);
            note.textContent = currentLang === 'zh-CN'
                ? '† 研究参考价 · 上涨空间按该价格计算，日涨跌幅单独更新。'
                : '† Upside uses the research reference price shown. Daily changes update separately.';
            if (portfolioView === 'table') buildTable(shown);
            buildCompanyCards(shown);
            if (showIndex) {
                strength?.refreshScores();
                indexView.refresh({
                    heatmap: portfolioView === 'heatmap', nasdaq, indexDay, quotes: latestQuotes, quoteTime: lastLiveDataMs,
                    language: currentLang, horizon: TARGET_QUARTER, quarters: QUARTER_COLS, starred: watchlist, portfolioStars,
                    factor: multipleFactor(), query: companyQuery, matches: matched, watchlistOnly: starsOnly,
                    allowed: (ticker, cap) => searching || marketCapFilter.matchesAmount(ticker, cap),
                    resultCount(n) {
                        searchJump.hidden = !n && searchMatches.length > 0;
                        searchJump.disabled = !n;
                        searchJump.textContent = n ? tr('search_jump', {n}) : tr('no_rows');
                    },
                    // The index supplies its own standalone models and reference prices.
                    companies: data.filter(row => !row._research && inIndex(row)).map(row => ({
                        ticker: row.Ticker, name: listingName(row), logo: window.COMPANY_LOGOS?.[row.Ticker]?.src,
                        price: parseLooseNumber(row['Current Price']), custom: row._baseCustom,
                        target: cardPriceTarget(row), upside: parseLooseNumber(scaledEvUpside(row))
                    }))
                });
            }
            if (portfolioView === 'market' || portfolioView === 'strength') {
                // Rankings use completed sessions. Displayed upside follows the current valuation.
                const eligible = data.filter(r => (portfolioView === 'market' || !r._synthetic) && passesFilters(r));
                if (portfolioView === 'strength') {
                    const members = eligible.filter(r => r.Ticker && (!matched || matched.has(r.Ticker)));
                    strength.refresh({
                        language: currentLang, starred: watchlist, portfolioStars,
                        horizon: TARGET_QUARTER,
                        companies: members.map(r => ({
                            ticker: r.Ticker, name: listingName(r), logo: window.COMPANY_LOGOS?.[r.Ticker]?.src,
                            referenceDate: r._referenceDate, upside: quarterPctChanges(r).get(TARGET_QUARTER),
                            target: forecastText(r, parseLooseNumber(r[TARGET_QUARTER]) * multipleFactor()),
                            unit: listingUnit(r)
                        }))
                    });
                    searchJump.hidden = !members.length && searchMatches.length > 0;
                    searchJump.disabled = !members.length;
                    searchJump.textContent = members.length ? tr('search_jump', {n: members.length}) : tr('no_rows');
                } else opportunities.refresh({
                    language: currentLang, factor: multipleFactor(), starred: watchlist, portfolioStars,
                    quarters: QUARTER_COLS, horizon: TARGET_QUARTER, quoteTime: lastLiveDataMs,
                    watchlistOnly: starsOnly, matches: matched,
                    groupUnavailable: !searching && !data.some(r => marketCapFilter.inGroup(r.Ticker)),
                    companies: eligible.map(marketCompany),
                    peerRoster: new Map(data.map(r => [r.Ticker, r])),
                    marketCompany
                });
            }
            researchTools.refresh();
        } catch (err) {
            console.error("Failed to load data:", err);
            document.getElementById('table-body').innerHTML = `
                <tr>
                    <td colspan="100%" style="text-align:center; color: #ef4444;">
                        Error loading data.js. Ensure you run update_data.py first.
                    </td>
                </tr>
            `;
        }
    }

    function companyLogoSrc(ticker) {
        const local = window.COMPANY_LOGOS?.[ticker]?.src || LOGO_OVERRIDES[ticker];
        if (local) return local;
        // A bare overseas ticker can point to a different US issuer.
        if (ticker.includes('.')) return '';
        return `https://financialmodelingprep.com/image-stock/${encodeURIComponent(ticker)}.png`;
    }
    function buildCompanyCards(shown) {
        if (!cardBrowser) return;
        searchJump.hidden = !shown.length && searchMatches.length > 0;
        searchJump.disabled = !shown.length;
        searchJump.textContent = shown.length ? tr('search_jump', {n: shown.length}) : tr('no_rows');
        const count = document.getElementById('company-count');
        const countText = currentLang === 'en' && shown.length === 1 ? '1 company' : tr('cards_count', {n: String(shown.length)});
        if (count.textContent !== countText) count.textContent = countText;
        const sortChoice = Object.entries(CARD_SORTS).find(([,state]) => state.col === sortState.col && state.asc === sortState.asc);
        document.getElementById('company-sort').value = sortChoice ? sortChoice[0] : 'table-order';
        const labels = {
            ev: tr('cards_ev'), priceTarget: tr('cards_price_target', {quarter: currentLang === 'zh-CN' ? window.Mandarin.quarter(TARGET_QUARTER) : TARGET_QUARTER}), driver: tr('cards_driver'), language: currentLang, horizon: tr('cards_horizon', {quarter: currentLang === 'zh-CN' ? window.Mandarin.quarter(TARGET_QUARTER) : TARGET_QUARTER}),
            compactTarget: tr('cards_compact_target', {quarter: currentLang === 'zh-CN' ? TARGET_QUARTER.split(' ').reverse().join(' ') : TARGET_QUARTER}),
            compactReport: tr('cards_compact_report'), compactBase: tr('cards_compact_base'),
            open: tr('cards_open'),
            report: tr('cards_report'), chart: tr('cards_chart'), etf: tr('cards_etf'), table: tr('table_view'),
            modelOverview: tr('cards_overview'), price: tr('cards_price'), dailyChange: tr('cards_daily_change'), base: tr('cards_base'),
            upside: tr('cards_upside'), targets: tr('cards_targets'), currency: tr('cards_currency'),
            evExplanation: tr('cards_ev_explanation'), driverExplanation: tr('cards_driver_explanation'), disclaimer: tr('cards_disclaimer'), marketCap: tr('cap_title'),
            empty: watchlistOnly && !companyQuery ? tr('watchlist_no_match') : tr('no_rows')
        };
        function asCard(row) {
            const priceTarget = cardPriceTarget(row);
            const unavailable = window.InvestorTools?.reason(row,TARGET_QUARTER,currentLang==='zh-CN');
            const cap = window.MarketCaps.shortUsd(row[MARKET_CAP]);
            const quoteCurrency = listingUnit(row);
            return {
                ticker: row.Ticker, name: window.CompanyCards.companyName(row, currentLang, TAIWAN_ENGLISH_NAMES), logo: companyLogoSrc(row.Ticker),
                description: window.COMPANY_DESCRIPTIONS[row.Ticker]?.[currentLang === 'zh-CN' ? 1 : 0] || '',
                unavailable, dataLabel: currentLang==='zh-CN'?'数据与日期':'Data & dates',
                historyLabel: row._research ? '' : researchTools.stamp(row.Ticker),
                explanation: row._research ? (currentLang === 'zh-CN'
                    ? '季度目标价已计入各情景的概率。上涨空间按研究参考价计算。'
                    : 'The quarterly target includes scenario weights. Upside uses the research reference price.') : '', historyAction:window.ResearchTools.copy[currentLang].history,
                compareLabel:window.ResearchTools.copy[currentLang].compare,
                compareMany:currentLang==='zh-CN'?'最多对比五家公司':'Compare up to five companies',
                compareUrl:deepDiveAvailable.has(row.Ticker)?'/research/compare/'+(currentLang==='zh-CN'?'zh/':'')+'?a='+encodeURIComponent(row.Ticker):'',
                marketCapTitle: cap ? marketCapFilter?.calculation(row.Ticker) : '',
                marketCap: row._synthetic ? tr('cap_etf') : cap ? cap + (currentLang === 'zh-CN' ? ' 美元' : ' USD') : tr('cap_unavailable'),
                ev: formatCell('EV Upside', row['EV Upside'], row, {card:true}), priceTarget, calculation: targetCalculation(row, priceTarget, quoteCurrency), driver: formatCell('_upsideMix', null, row),
                price: formatCell('Current Price', row['Current Price'], row), base: formatCell('Base', row.Base, row), upside: scaledUpside(row) || '—',
                dailyChange: row['Change %'], quoteCurrency,
                holding: portfolioStars.has(row.Ticker), starAction: starAction(row.Ticker),
                starred: watchlist.has(row.Ticker), archived: row._displayRank === '—', hasReport: deepDiveAvailable.has(row.Ticker), isEtf: !!row._synthetic,
                quarters: QUARTER_COLS.map(q => ({label: currentLang === 'zh-CN' ? window.Mandarin.quarter(q) : displayNames[q], html: formatCell(q, row[q], row), active: q === TARGET_QUARTER}))
            };
        }
        // List views only need company details for the selected listing.
        const lazyCards = portfolioView !== 'cards';
        const included = lazyCards && new Set(shown.map(row => row.Ticker));
        const cards = lazyCards ? [] : shown.map(asCard);
        // Search can open any listing without resetting the visitor's filters.
        const visible = new Map(cards.map(card => [card.ticker, card]));
        const listings = new Map(displayRows.map(row => [row.Ticker, row]));
        function resolveCard(ticker) {
            if (visible.has(ticker)) return visible.get(ticker);
            const row = listings.get(ticker);
            return row && {...asCard(row), outsideFilters: !lazyCards || !included.has(ticker)};
        }
        cardBrowser.render(cards, labels, resolveCard);
    }
    function buildTable(data) {
        const thead = document.getElementById('table-head-row');
        const tbody = document.getElementById('table-body');
        
        // 1. Build Headers
        let headHtml = '';
        simpleCols.forEach(col => {
            if (!hiddenCols.has(col)) {
                const isSorted = sortState.col === col;
                const sortClass = isSorted ? (sortState.asc ? 'asc' : 'desc') : '';
                const icon = isSorted ? (sortState.asc ? '↑' : '↓') : '↕';
                const labelHtml = labelFor(col);
                const order = isSorted ? ` aria-sort="${sortState.asc ? 'ascending' : 'descending'}"` : '';
                headHtml += `<th class="col-simple ${sortClass}${colExtraClasses(col)}" data-col="${col}"${order}>${labelHtml} <span class="sort-icon" aria-hidden="true">${icon}</span></th>`;
            }
        });
        thead.innerHTML = headHtml;

        // NOTE: the 'Expected Value' group label is rendered as a floating
        // banner inside the Today (FY2027) header cell — see the
        // .ev-group-float span added in the header build above, positioned
        // by CSS to span across the 2027 column. We previously used a
        // separate group <tr> with colspans, but the body-column
        // nth-child hide/sticky/width rules kept matching its cells and
        // clobbering the layout. Anchoring the label inside a real
        // column header sidesteps all of that.

        // Clean up the obsolete group row if a prior render created it
        // (defensive — harmless once the deployed build no longer makes it).
        const staleGroupRow = document.getElementById('ev-group-row');
        if (staleGroupRow) staleGroupRow.remove();

        // Info ("?") buttons inside column headers — show a small popover
        // with the column's explanatory caption on click. Attach the
        // handler DIRECTLY to each button and swallow the event so the
        // th's sort handler never sees it.
        Array.from(thead.querySelectorAll('.col-info-btn')).forEach(btn => {
            const swallow = (e) => {
                e.stopImmediatePropagation();
                e.stopPropagation();
                e.preventDefault();
            };
            btn.addEventListener('pointerdown', swallow);
            btn.addEventListener('mousedown', swallow);
            btn.addEventListener('click', (e) => {
                swallow(e);
                const captionKey = btn.getAttribute('data-caption-key');
                if (captionKey) showColInfoPopover(btn, tr(captionKey));
            });
        });

        // Attach Header Events for Sorting
        Array.from(thead.querySelectorAll('th')).forEach(th => {
            th.addEventListener('click', (e) => {
                // Safety net: if a future code path lets an info-button
                // click reach the th, refuse to treat it as a sort.
                if (e.target.closest('.col-info-btn')) return;
                const col = th.getAttribute('data-col');
                if (sortState.col === col) {
                    sortState.asc = !sortState.asc;
                } else {
                    sortState.col = col;
                    // Open market cap, growth share and quarterly upside largest first.
                    sortState.asc = col !== MARKET_CAP && col !== '_upsideMix' && !QUARTER_COLS.includes(col);
                }
                renderData();
                if (col === MARKET_CAP && e.detail === 0) thead.querySelector('.col-market-cap button')?.focus({preventScroll: true});
            });
        });

        // 2. Build Rows
        // Unranked rows are the "research archive" — analyzed-but-not-
        // investment-grade names pinned below the ranked list. They're
        // collapsed by default behind a divider/toggle so visitors see the
        // ranked book first; the analyst can expand when needed. State
        // lives in a body class (archive-open) so live-poll re-renders
        // don't reset it mid-session; fresh page loads start collapsed.
        const archivedCount = data.filter(r => r._displayRank === '—').length;
        let dividerInserted = false;
        let bodyHtml = '';
        data.forEach((row, index) => {
            // Apply a staggered animation delay
            const delay = Math.min(index * 0.05, 0.5);

            // Unranked-row classification for the left-border accent strip.
            // - PRE-IPO       : ticker contains 'PRE-IPO' (awaiting market)
            // - Rejected      : Ceiling Target literally == 'FAIL' (analyzed,
            //                   not investment-grade — analyst's deliberate
            //                   exclusion marker)
            // - Other unranked: anything else with no rank (empty cells,
            //                   '?', mojibake, market-cap-as-price, etc.)
            // Ranked rows get no extra class — fast path, no border accent.
            let rowClass = '';
            const isArchived = row._displayRank === '—';
            if (isArchived) {
                const ticker = String(row.Ticker || '');
                const ceiling = String(row['1y EV'] || row['Ceiling Target'] || '').trim().toUpperCase();
                if (ticker.includes('PRE-IPO')) {
                    rowClass = ' row-pre-ipo';
                } else if (ceiling === 'FAIL') {
                    rowClass = ' row-rejected';
                } else {
                    rowClass = ' row-unranked';
                }
                rowClass += ' archive-row';

                // Divider sits at the ranked/unranked boundary (unranked are
                // always pinned last, so this fires exactly once).
                if (!dividerInserted) {
                    dividerInserted = true;
                    const open = document.body.classList.contains('archive-open');
                    const label = open ? tr('archive_hide') : tr('archive_show', { n: String(archivedCount) });
                    bodyHtml += `<tr class="archive-divider"><td colspan="${simpleCols.length - hiddenCols.size}">` +
                                `<button type="button" id="archive-toggle" class="archive-toggle">${label}</button>` +
                                `</td></tr>`;
                }
            }

            // Rebuild from the saved watchlist so highlighting survives sorting,
            // filters, language changes and live-price refreshes.
            const symbol = String(row.Ticker || '').trim();
            if (watchlist.has(symbol)) rowClass += ' row-starred';
            if (portfolioStars.has(symbol)) rowClass += ' row-holding';

            // data-ticker on the row lets us re-apply per-row state (e.g.
            // tap-expanded) after the innerHTML rebuild wipes the old DOM.
            const rowTicker = String(row.Ticker || '').trim().replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
            bodyHtml += `<tr class="${rowClass.trim()}" data-ticker="${rowTicker}" style="animation-delay: ${delay}s">`;

            simpleCols.forEach(col => {
                if (!hiddenCols.has(col)) {
                    bodyHtml += `<td class="col-simple${colExtraClasses(col)}">${formatCell(col, row[col], row)}</td>`;
                }
            });

            bodyHtml += `</tr>`;
        });

        // Snapshot which rows the user has tap-expanded BEFORE the rebuild
        // wipes them — live polls re-render every couple of minutes during
        // market hours, and losing the expansion mid-read was a real
        // annoyance.
        const expandedTickers = new Set(
            Array.from(tbody.querySelectorAll('tr.row-expanded[data-ticker]'))
                .map(el => el.getAttribute('data-ticker'))
                .filter(Boolean)
        );

        // Filtering to an empty set reads as a broken table unless we say
        // why. Only the watchlist can strand a visitor with zero rows while
        // every other control still looks normal, so name that case.
        if (!data.length) {
            // Three distinct dead ends, and conflating them misleads:
            //   - starred nothing yet            -> tell them how to star
            //   - starred names, but another
            //     filter excludes all of them    -> point at the conflict,
            //                                       NOT at an empty watchlist
            //   - ordinary over-filtering        -> generic
            let msg;
            if (watchlistOnly && watchlist.size === 0) msg = tr('watchlist_empty');
            else if (watchlistOnly && !companyQuery) msg = tr('watchlist_no_match');
            else msg = tr('no_rows');
            bodyHtml = `<tr class="empty-row"><td colspan="100%">${msg}</td></tr>`;
        }

        const focusedStar = document.activeElement?.dataset.starTicker;
        tbody.innerHTML = bodyHtml;
        if (focusedStar) tbody.querySelector('[data-star-ticker="' + CSS.escape(focusedStar) + '"]')?.focus({preventScroll:true});

        // Re-apply expansion state by ticker.
        if (expandedTickers.size) {
            Array.from(tbody.querySelectorAll('tr[data-ticker]')).forEach(el => {
                if (expandedTickers.has(el.getAttribute('data-ticker'))) {
                    el.classList.add('row-expanded');
                }
            });
        }

        // Entry animation runs ONCE per page load. After the first stagger
        // completes, body.table-settled disables the fadeIn so live-poll
        // rebuilds don't make the whole table shimmer every ~2 minutes.
        if (!document.body.classList.contains('table-settled')) {
            setTimeout(() => document.body.classList.add('table-settled'), 700);
        }

        // Archive toggle — re-bound every render (the button is recreated by
        // the innerHTML swap above, so old listeners die with the old node).
        const archToggle = document.getElementById('archive-toggle');
        if (archToggle) {
            archToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                const open = document.body.classList.toggle('archive-open');
                archToggle.textContent = open
                    ? tr('archive_hide')
                    : tr('archive_show', { n: String(archivedCount) });
            });
        }

        // Row click handler:
        //   - clicking the chart-icon button opens TradingView modal
        //   - clicking a ticker symbol that has a deep-dive opens the deep-dive
        //   - clicking elsewhere on the row toggles expansion (un-truncates cells)
        // Chart button is checked first because it lives in a sibling sticky
        // column to the ticker — without explicit ordering, the row-expand
        // fallback could win on near-misses.
        //
        // Bound ONCE (guarded by dataset flag): the tbody element survives
        // innerHTML swaps, so re-binding on every render stacked duplicate
        // listeners — after an even number of renders, row-expand toggled
        // an even number of times per click and looked dead. Delegated
        // handlers need no per-render rebinding anyway.
        if (!tbody.dataset.handlersBound) {
            tbody.dataset.handlersBound = '1';
            tbody.addEventListener('click', (e) => {
                // Archive divider has its own button handler; clicks on the
                // divider row shouldn't fall through to row-expand.
                if (e.target.closest('.archive-divider')) return;
                if (e.target.closest('[data-base-ticker]')) return;
                // Star must be tested BEFORE .ticker-symbol below: it lives
                // inside the ticker cell, so without this the click would
                // fall through and open the deep-dive modal.
                const starBtn = e.target.closest('.star-btn');
                if (starBtn) {
                    e.stopPropagation();
                    toggleWatchlist(starBtn.getAttribute('data-star-ticker'));
                    return;
                }
                const chartBtn = e.target.closest('.chart-btn');
                if (chartBtn) {
                    const ticker = chartBtn.getAttribute('data-chart-ticker');
                    e.stopPropagation();
                    openChart(ticker);
                    return;
                }
                if (e.target.closest('.ticker-symbol.has-etf-info')) {
                    e.stopPropagation();
                    openEtfInfo();
                    return;
                }
                const tickerEl = e.target.closest('.ticker-symbol.has-deep-dive');
                if (tickerEl) {
                    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    // Use data-ticker (the canonical symbol) rather than the
                    // visible text — for Taiwanese/Korean rows the visible
                    // text is the company Name, not the ticker. Fall back to
                    // textContent for rows where the attribute isn't set.
                    const ticker = tickerEl.getAttribute('data-ticker') || tickerEl.textContent.trim();
                    e.stopPropagation();
                    openDeepDive(ticker);
                    return;
                }
                const tr = e.target.closest('tr');
                if (tr) {
                    tr.classList.toggle('row-expanded');
                }
            });
        }
    }

    // (Removed positionDesktopTarget + its resize listener — the FY 'Target'
    // banner they sized was retired in the 2026-07 quarterly rebuild.)

    // Maps a 0–100 score to a continuous red → yellow → green color.
    // Anchors: 0 deep red, 50 pure yellow, 70 vivid green, 100 deep green.
    // Text color is picked via YIQ luminance so it stays readable at every score.
    const SCORE_STOPS = [
        { s: 0,   rgb: [153, 27, 27]  },  // #991b1b
        { s: 50,  rgb: [234, 179, 8]  },  // #eab308
        { s: 70,  rgb: [22, 163, 74]  },  // #16a34a
        { s: 100, rgb: [4, 88, 60]    }   // #04583c
    ];
    function scoreColor(score) {
        const s = Math.max(0, Math.min(100, score));
        let lo = SCORE_STOPS[0], hi = SCORE_STOPS[SCORE_STOPS.length - 1];
        for (let i = 0; i < SCORE_STOPS.length - 1; i++) {
            if (s >= SCORE_STOPS[i].s && s <= SCORE_STOPS[i + 1].s) {
                lo = SCORE_STOPS[i];
                hi = SCORE_STOPS[i + 1];
                break;
            }
        }
        const t = hi.s === lo.s ? 0 : (s - lo.s) / (hi.s - lo.s);
        const r = Math.round(lo.rgb[0] + (hi.rgb[0] - lo.rgb[0]) * t);
        const g = Math.round(lo.rgb[1] + (hi.rgb[1] - lo.rgb[1]) * t);
        const b = Math.round(lo.rgb[2] + (hi.rgb[2] - lo.rgb[2]) * t);
        const yiq = (r * 299 + g * 587 + b * 114) / 1000;
        const text = yiq >= 160 ? '#0f172a' : '#ffffff';
        return { bg: `rgb(${r}, ${g}, ${b})`, text };
    }

    // Parse a price-like string ('TWD 175.50', 'A12.50', '3,822,000',
    // 'SEK 1.2K') to a raw float. Returns NaN on anything unparseable.
    // Used wherever prices and quarterly targets need to be compared
    // numerically — quarterPctChanges, the sort comparator, formatCell.
    function parseLooseNumber(value) {
        if (value === null || value === undefined || value === '') return NaN;
        let s = String(value).trim();
        if (!s) return NaN;
        // British pence — quoted as mixed-case 'GBp' (not 3 uppercase),
        // so it would slip past the ISO regex below. Strip it first.
        s = s.replace(/\bGBp\b/g, '');
        // Strip 3-letter ISO currency codes (USD, KRW, TWD, …)
        s = s.replace(/\b[A-Z]{3}\b/g, '');
        // Strip common currency symbols
        s = s.replace(/[$£€¥₩₪₹]/g, '');
        // British pence 'p' suffix on numbers
        s = s.replace(/(\d)[pP]\b/g, '$1');
        // 1-2 letter currency prefixes directly before a digit (HK$, A, C, …)
        s = s.replace(/\b[A-Z]{1,2}(?=\d)/g, '');
        // Drop thousands separators and whitespace
        s = s.replace(/[,\s]/g, '');
        // K/M/B suffix expansion
        const km = s.match(/^(-?\d+(?:\.\d+)?)([kKmMbB])$/);
        if (km) {
            const mult = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, b: 1e9, B: 1e9 }[km[2]];
            return parseFloat(km[1]) * mult;
        }
        const n = parseFloat(s);
        return isFinite(n) ? n : NaN;
    }

    // Strips currency codes/symbols and compacts any large numeric tokens in the string.
    // Used for "Current Price" — the currency is implied by the ticker.
    function compactPriceString(value) {
        const cleaned = String(value)
            .replace(/\bGBp\b/g, '')        // British pence (mixed-case, not matched by ISO regex)
            .replace(/\b[A-Z]{3}\b/g, '')   // 3-letter ISO currency codes (KRW, SEK, TWD, DKK…)
            .replace(/[$£€¥]/g, '')         // common currency symbols
            .replace(/\s+/g, ' ')
            .trim();
        // Match numeric tokens — with or without comma thousands separators, optional decimals.
        return cleaned.replace(
            /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g,
            (match) => {
                const n = parseFloat(match.replace(/,/g, ''));
                if (isNaN(n)) return match;
                if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'b';
                if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'm';
                if (n >= 1e5) return Math.floor(n / 1e3) + 'k';
                return match;
            }
        );
    }

    function formatCell(colName, value, row, {card = false} = {}) {
        if (row && !card && (colName===TARGET_QUARTER || colName==='Upside' || colName==='EV Upside')) {
            const why=window.InvestorTools?.reason(row,TARGET_QUARTER,currentLang==='zh-CN');
            if (why) return '<button type="button" class="it-explain" data-stock-info="'+window.CompanyCards.escape(row.Ticker)+'">'+why+'</button>';
        }
        if (colName === MARKET_CAP) {
            const cap = window.MarketCaps.shortUsd(value);
            if (!cap) return '—';
            const title = marketCapFilter.calculation(row.Ticker);
            return '<span title="' + title + '">' + cap + '</span>';
        }
        if (colName === 'Base' && row && (value == null || value === '')) {
            return window.PersonalBase.badge(row, '<span>—</span>', currentLang);
        }
        if (colName === '_upsideMix') {
            const mix = row && upsideMix(row);
            if (!mix) return `<span class="mix-na" title="${tr('mix_na')}">—</span>`;
            const dominant = window.UpsideBreakdown.dominantDriver(mix);
            const cls = dominant.driver === 'growth' ? 'mix-g' : dominant.driver === 'rerating' ? 'mix-r' : 'mix-balanced';
            const label = tr(dominant.driver === 'growth' ? 'mix_g' : dominant.driver === 'rerating' ? 'mix_r' : 'mix_balanced');
            const detail = `${tr('mix_r')} ${mix.rerating}%, ${tr('mix_g')} ${mix.growth}%`;
            return `<span class="upside-mix" aria-label="${detail}" title="${detail}">` +
                `<span class="mix-values ${cls}">${dominant.share}% ${label}</span>` +
                `<span class="mix-bar" aria-hidden="true"><span style="width:${mix.rerating}%"></span></span></span>`;
        }
        // Rank column: prefer the live, Total-derived rank stamped on the row
        // by renderData. Falls back to the raw value for any caller that
        // doesn't pass `row` (defensive — current code always passes it).
        if (colName === 'Rank' && row && row._displayRank !== undefined) {
            value = row._displayRank;
        }

        // _chart pseudo-column: a tiny chart-icon button that opens the
        // TradingView Advanced Chart modal for this row's ticker. Sits between
        // Cycle and Ticker so it's always reachable on phones (all three are
        // sticky-left). Skips placeholder rows with no ticker.
        if (colName === '_chart') {
            const sym = row && row['Ticker'];
            if (!sym) return '';
            const safeSym = String(sym).replace(/"/g, '&quot;');
            const label = tr('chart_btn_label');
            // Inline SVG — small uptrending line chart icon. currentColor so
            // CSS controls the stroke (active state, hover, light/dark mode).
            return `<button class="chart-btn" type="button" data-chart-ticker="${safeSym}" aria-label="${label}" title="${label}">` +
                `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
                `<polyline points="3,17 9,11 13,15 21,7"/>` +
                `<polyline points="15,7 21,7 21,13"/>` +
                `</svg>` +
                `</button>`;
        }

        // Ticker column: render with a logo to the left of the symbol.
        // Tries financialmodelingprep's free image endpoint first; if it 404s
        // (common for non-US tickers), the colored letter avatar shows
        // through. Always-clean output even when no logo source has the
        // ticker.
        //
        // Tickers WITH a deep-dive on disk get .has-deep-dive class which
        // turns on the link styling (accent color, dotted underline, ↗).
        // Tickers WITHOUT one render as plain text — implicit cue that
        // there's nothing to click through to.
        if (colName === 'Ticker' && value) {
            const sym = String(value);
            const base = sym.split('.')[0].split('(')[0].trim().toUpperCase();
            const initial = (base.match(/[A-Z0-9]/) || ['?'])[0];
            // FMP's /image-stock/ endpoint only carries US listings, so
            // every international ticker would otherwise fall back to the
            // letter avatar. The override map below points specific
            // non-US tickers at Clearbit's free logo endpoint (no auth,
            // 200×200 PNGs). Pattern: `https://logo.clearbit.com/<domain>`.
            // Add new entries as you spot a missing logo — just paste
            // ticker + the company's official domain.
            const logoSrc = companyLogoSrc(sym);
            // For exchanges whose tickers are purely numeric, show the
            // company Name instead — '6830.TWO' tells you nothing visually,
            // 'Hiwin' tells you everything. Covers:
            //   Taiwan:  .TW (main board), .TWO (OTC)
            //   Korea:   .KS (KOSPI),      .KQ (KOSDAQ)
            //   China:   .SS / .SSE (Shanghai), .SZ / .SZSE (Shenzhen)
            //   HK:      .HK
            //   Japan:   .T  (Tokyo) — numeric codes like 4078.T
            // The underlying ticker stays in a data-ticker attribute so
            // deep-dive routing, the live.json merge, and the chart button
            // all continue to key off the canonical symbol.
            const NAME_OVER_TICKER_SUFFIXES = /\.(TW|TWO|KS|KQ|SS|SSE|SH|SZ|SZSE|HK|T)$/i;
            let displayText = sym;
            const taiwanEnglishName = currentLang === 'en'
                ? TAIWAN_ENGLISH_NAMES[sym.toUpperCase()]
                : '';
            if (taiwanEnglishName) {
                displayText = taiwanEnglishName;
            } else if (NAME_OVER_TICKER_SUFFIXES.test(sym) && row && row.Name) {
                const name = String(row.Name).trim();
                if (name) displayText = name;
            }
            const safeDisplay = displayText.replace(/[<>&]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));
            const safeSym = sym.replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
            const hasEtfInfo = sym === 'DRAM' && row && row._synthetic;
            const tickerClass = hasEtfInfo ? 'ticker-symbol has-etf-info'
                : deepDiveAvailable.has(sym) ? 'ticker-symbol has-deep-dive' : 'ticker-symbol';
            const hasReport = deepDiveAvailable.has(sym);
            const tickerTag = hasEtfInfo ? 'button' : hasReport ? 'a' : 'span';
            const tickerAttrs = hasEtfInfo ? ' type="button" aria-haspopup="dialog" aria-controls="etf-info-modal"'
                : hasReport ? ` href="/r/${encodeURIComponent(sym.toLowerCase())}/${currentLang==='zh-CN'?'zh/':''}" aria-haspopup="dialog" aria-controls="deep-dive-modal"` : '';
            // Hover tooltip shows whichever identity ISN'T displayed:
            // rows showing the bare ticker (US/EU) reveal the company
            // name; rows showing the name (Asian numeric tickers) reveal
            // the symbol.
            const tipSrc = row && row._synthetic ? row._synthetic.note : displayText === sym
                ? String((row && row.Name) || '').trim()
                : sym;
            const safeTip = tipSrc.replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
            const titleAttr = safeTip ? ` title="${safeTip}"` : '';
            // Trim signal: ranked name trading ABOVE its ~1-year target
            // (TARGET_QUARTER < price). Same condition the cron's ABOVE
            // CEILING alerts fire on — surfaced here instead of only in CI logs.
            //
            // MUST honour the valuation multiple, like every other read of
            // TARGET_QUARTER. Comparing the raw 20x target against price while
            // the row displays 25x/30x figures put a sell warning next to a
            // positive target and Upside on ~1 in 5 ranked rows at 30x (NVDA
            // among them) — the flag contradicting its own row.
            let trimFlag = '';
            if (row && !row._research && row._displayRank !== '—') {
                const tgt = parseLooseNumber(row[TARGET_QUARTER]) * multipleFactor();
                const px = parseLooseNumber(row['Current Price']);
                if (isFinite(tgt) && isFinite(px) && px > 0 && tgt < px) {
                    trimFlag = `<span class="trim-flag" title="${tr('trim_flag_tip')}">⚠</span>`;
                }
            }
            // Watchlist star. Keyed on the canonical symbol (data-star-ticker),
            // matching how deep-dive routing and the live.json merge key off
            // data-ticker rather than the visible label.
            const starred = watchlist.has(sym);
            const starLabel = starAction(sym) + ' · ' + safeSym;
            const starBtn = `<button class="star-btn${starred ? ' starred' : ''}" type="button"`
                + ` data-star-ticker="${safeSym}"`
                + ` title="${starLabel}"`
                + ` aria-label="${starLabel}"`
                + ` aria-pressed="${starred ? 'true' : 'false'}">${starred ? '★' : '☆'}</button>`;
            return `<span class="ticker-cell"${titleAttr}><span class="ticker-logo" data-initial="${initial}">${logoSrc ? `<img src="${logoSrc}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}</span><${tickerTag} class="${tickerClass}" data-ticker="${safeSym}"${tickerAttrs}>${safeDisplay}</${tickerTag}>${trimFlag}${starBtn}</span>`;
        }

        if (value === null || value === undefined || value === "") {
            return `<span style="color: #64748b;">-</span>`;
        }

        // Change %: color-code green for positive, red for negative.
        if (colName === 'Change %') {
            const str = String(value).trim();
            const num = parseFloat(str.replace('−', '-').replace(/[+%\s]/g, ''));
            if (isNaN(num)) return str;
            const color = num > 0 ? 'var(--move-up, #10b981)' : (num < 0 ? 'var(--move-down, #ef4444)' : 'var(--text-secondary)');
            return `<span style="color: ${color}; font-weight: 600;">${str}</span>`;
        }

        if (colName === "Current Price") {
            const out = compactPriceString(value);
            if (out && row?._referenceDate) {
                const label = (currentLang === 'zh-CN' ? '研究参考价' : 'Research reference price') + ' · ' + row._currency + ' · ' + row._referenceDate;
                return out + '<sup title="' + label + '" aria-label="' + label + '">†</sup>';
            }
            return out || `<span style="color: #64748b;">-</span>`;
        }

        // Quarterly target prices in the current six-quarter window. Native currency, sometimes
        // with a single-letter prefix (e.g. "A12.50" for AUD). Reuse the price
        // compactor so big numbers render "3.82m" not "3,822,000", keeping the
        // 14-column block scannable. Every quarter carries a tiny green/red
        // percentage vs the current price; TARGET_QUARTER also gets a tint.
        if (QUARTER_COLS.indexOf(colName) !== -1) {
            if (value === null || value === undefined || value === "") {
                return `<span style="color: #64748b;">-</span>`;
            }
            // Re-price at the selected multiple. data.js holds 20x figures;
            // 25x/30x scale them by 1.25/1.5 for display only.
            const k = multipleFactor();
            const scaled = k === 1 ? value : parseLooseNumber(value) * k;
            const out = forecastText(row, scaled);
            if (!out) return `<span style="color: #64748b;">-</span>`;
            if (row) {
                const pcts = quarterPctChanges(row);
                if (pcts.has(colName)) {
                    const pct = pcts.get(colName);
                    const cls = 'fy-pct qoq-badge ' + ((row._research ? +pct.toFixed(1) : Math.round(pct)) === 0 ? 'fy-flat' : pct > 0 ? 'fy-pos' : 'fy-neg');
                    const pctStr = row._research ? window.ResearchRoster.upsideText(pct)
                        : `${pct >= 0 ? '+' : ''}${Math.round(pct)}%`;
                    return `${out}<span class="${cls}">${pctStr}</span>`;
                }
            }
            return out;
        }

        // Upside ('4.2x') — stored at the 20x baseline, re-derived when the
        // visitor picks a higher multiple. Purely proportional: k x T/P.
        if (colName === "Upside" && row) {
            return scaledUpside(row);
        }

        // Ratings Badge Styling
        if (colName === "Rating") {
            const valStr = String(value).toUpperCase();
            if (valStr.includes("HC") || valStr.includes("ELITE")) {
                return `<span class="badge elite">${value}</span>`;
            } else if (valStr.includes("BUY") || valStr.includes("OVERWEIGHT")) {
                return `<span class="badge hc">${value}</span>`;
            } else {
                return `<span class="badge standard">${value}</span>`;
            }
        }
        
        // EV Upside — the headline metric (replaced Total). Unbounded
        // value = Base × (high-end Upside multiplier − 1). Uses its own
        // 6-tier color system (NOT the 0-100 gradient) because the value
        // range and meaning are different:
        //   300+      maximum pop  (deep green + animated glow)
        //   200-300   strong green
        //   100-200   green
        //    50-100   faint green (almost neutral)
        //     0- 50   neutral grey
        //     < 0     red (price above ceiling — avoid)
        if (colName === "EV Upside") {
            const v = parseFloat(row ? scaledEvUpside(row) : value);
            if (isNaN(v)) return `<span style="color:#64748b;">-</span>`;
            const t = evUpsideStyle(v);
            // Research models include their own scenario weights. Use the index
            // percentage on cards and keep the dedicated table multiples intact.
            if (card && row?._research) {
                const sign = v > 0 ? 'ev-up' : v < 0 ? 'ev-down' : 'ev-flat';
                return `<span class="badge ev-badge research-return ${t.cls} ${sign}">${window.ResearchRoster.upsideText(v)}</span>`;
            }
            // Display as a return multiple ('4.3x') rather than a raw percent:
            // multiplier = 1 + v/100 (so 331 -> 4.3x, 0 -> 1.0x, -50 -> 0.5x).
            // The color tiers (evUpsideStyle) still key off the raw score v, and
            // data.js stores the bare number, so sorting (which reads the raw
            // value) is unaffected.
            return `<span class="badge ev-badge ${t.cls} ${v > 0 ? 'ev-up' : v < 0 ? 'ev-down' : 'ev-flat'}" style="background:${t.bg};color:${t.text};">${(1 + v / 100).toFixed(1)}x</span>`;
        }

        // Score Badge Styling (Base, Entry) — continuous red → yellow → green gradient
        // so every integer score 0–100 has its own blended color. Scores >100 get the
        // EXTREME treatment (gold border + animated glow, defined in CSS) on top of the
        // max-green gradient.
        if (colName === "Base" || colName === "Entry") {
            const scoreNum = parseFloat(value);
            if (!isNaN(scoreNum)) {
                const c = scoreColor(scoreNum);
                const extreme = scoreNum > 100;
                const cls = extreme ? "badge score-gradient score-extreme" : "badge score-gradient";
                // For extreme, omit the inline border-color so the CSS gold border wins.
                const style = extreme
                    ? `background:${c.bg};color:${c.text};`
                    : `background:${c.bg};color:${c.text};border-color:${c.bg};`;
                const displayScore = colName === 'Base' ? scoreNum.toFixed(0) : value;
                const badge = `<span class="${cls}" style="${style}">${displayScore}</span>`;
                return colName === 'Base' && !row?._research ? window.PersonalBase.badge(row, badge, currentLang) : badge;
            }
            return `<span style="font-weight: 600;">${value}</span>`;
        }

        return String(value);
    }

    // EV Upside 6-tier color mapper. Returns { bg, text, cls } where cls
    // is a CSS hook for tier-specific effects (the 300+ glow). Thresholds
    // match the analyst's spec: 300+/200/100/50/0/neg.
    function evUpsideStyle(v) {
        if (v >= 300) return { bg: '#047857', text: '#ffffff', cls: 'ev-max' };
        if (v >= 200) return { bg: '#059669', text: '#ffffff', cls: 'ev-200' };
        if (v >= 100) return { bg: '#10b981', text: '#ffffff', cls: 'ev-100' };
        if (v >= 50)  return { bg: 'rgba(16, 185, 129, 0.22)', text: '#34d399', cls: 'ev-50' };
        if (v >= 0)   return { bg: 'rgba(148, 163, 184, 0.18)', text: 'var(--text-secondary)', cls: 'ev-0' };
        return { bg: '#b91c1c', text: '#ffffff', cls: 'ev-neg' };
    }

    // Initial render — runs last so all const helpers (SCORE_STOPS etc)
    // are initialized. We render once immediately for fast first paint,
    // then re-render after the deep-dive manifest arrives so the
    // .has-deep-dive class lands on the right tickers.
    cardBrowser = window.CompanyCards.create({
        grid: document.getElementById('company-grid'), dialog: document.getElementById('company-overview'),
        onResearchTool: (mode, ticker, opener) => researchTools.open(mode, ticker, opener),
        onStar: toggleWatchlist, onChart: openChart, onReport: openDeepDive, onEtf: openEtfInfo,
        onTable: ticker => {
            setPortfolioView('table');
            const row = Array.from(document.querySelectorAll('#table-body tr[data-ticker]')).find(r => r.dataset.ticker === ticker);
            if (row) { row.classList.add('row-expanded'); row.tabIndex = -1; row.scrollIntoView({block: 'center'}); row.focus({preventScroll: true}); }
        }
    });
    window.PersonalBase.editor({store: personalBases, getRows: () => displayRows, language: () => currentLang, onChange: renderData});
    const filterMenu = document.getElementById('market-cap-filter');
    marketCapFilter = window.MarketCaps.create({container: filterMenu, onChange: renderData, labels: marketCapLabels()});
    filterMenu.addEventListener('toggle', () => {
        if (filterMenu.open) filterMenu.querySelector('.cap-panel').scrollIntoView({block: 'nearest'});
    });
    fetch('market-caps.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(snapshot => {
        if (marketCapFilter.setSnapshot(snapshot)) renderData();
    }).catch(() => { /* Keep the table available; a future live snapshot can recover. */ });
    if (marketHost && window.MarketOpportunities) {
        opportunities = window.MarketOpportunities.create(marketHost, {
            clearStockGroup: () => marketCapFilter.clearGroup(),
            ticker: marketTicker, toggleWatchlist, starAction, applyMultiple, tvPartner,
            requestScores: () => strength?.refreshScores(),
            overview: (ticker, opener) => cardBrowser.openCompany(ticker, opener),
            resultCount(n) {
                if (portfolioView !== 'market') return;
                searchJump.hidden = !n && searchMatches.length > 0;
                searchJump.disabled = !n;
                searchJump.textContent = n ? tr('search_jump', {n}) : tr('no_rows');
            }
        });
    }
    if (indexHost && window.SP500) {
        indexView = window.SP500.create(indexHost, {
            heatHost,
            selectIndex(nasdaq) {
                mapIndex = nasdaq ? 'nasdaq100' : '1';
                const url = new URL(location.href);
                url.searchParams.set('heatmap', mapIndex);
                history.replaceState(history.state, '', url);
                renderData();
                if (companyQuery) renderSearchResults();
            },
            toggleWatchlist, starAction,
            hasReport: ticker => deepDiveAvailable.has(ticker),
            report: openDeepDive,
            reportOrder(symbols) {
                diveOrder = symbols.filter(t => deepDiveAvailable.has(t));
                if (activeReportTicker) {
                    diveIndex = diveOrder.indexOf(activeReportTicker);
                    updateDiveNav();
                }
            },
            overview: (ticker, opener) => cardBrowser.openCompany(ticker, opener)
        });
    }
    if (strengthHost && window.RelativeStrength) {
        strength = window.RelativeStrength.create(strengthHost, {
            ticker: strengthTicker, toggleWatchlist, starAction, toTradingViewSymbol, tvPartner,
            indexVisible: () => indexActive() || !!opportunities?.comparing() || investorTools?.visible(),
            onPublicScores: feed => {
                indexView?.setStrength(feed);
                investorTools?.scores(feed);
                opportunities?.setStrength(feed);
            },
            overview: (ticker, opener) => cardBrowser.openCompany(ticker, opener)
        });
    }
    investorTools = window.InvestorTools?.create({
        owner: () => watchlistOwner, lang: () => currentLang, horizon: TARGET_QUARTER,
        rows: () => displayRows, name: listingName, cap: r => r[MARKET_CAP],
        comparable: ticker => deepDiveAvailable.has(ticker),
        time: () => ({live:lastLiveDataMs, index:indexDay?.asOf}),
        quoted: ticker => !!latestQuotes?.[ticker]?.price,
        scores: () => strength?.refreshScores(), star: toggleWatchlist, starAction,
        stars: scope => scope === 'holding' ? portfolioStars : scope === 'watch'
            ? new Set([...watchlist].filter(t => !portfolioStars.has(t))) : watchlist,
        company: (ticker,opener) => cardBrowser.openCompany(ticker,opener),
        history: (ticker,opener) => researchTools.open('history',ticker,opener)
    });
    setPortfolioView(portfolioView, false);
    renderData();
    loadDeepDiveManifest().then(() => {
        renderData();
        if (companyQuery && document.activeElement === searchInput) renderSearchResults();
        reportManifestReady = true;
        openLinkedReport();
    });

    // Live-price polling. Fire the first fetch immediately (so the
    // initial paint upgrades to fresh prices within ~500 ms), then on
    // a 60-second interval thereafter. Initial poll patches data
    // before the next render; subsequent polls trigger their own
    // re-render only if values actually changed (de-duped via ts).
    accountWatchlist = window.connectAccountWatchlist({
        language: () => currentLang,
        cycle: toggleWatchlist,
        replace(symbols, uid = null) {
            watchlistOwner = uid;
            watchlist = new Set(symbols);
            portfolioStars = WebsiteAccounts.portfolioStars(uid, watchlist);
            if (uid) WebsiteAccounts.savePortfolioStars(uid, portfolioStars);
            if (!watchlist.size) watchlistOnly = false;
            syncWatchlistButton();
            document.dispatchEvent(new Event('portfolio:watchlistchange'));
            renderData();
        }
    });
    pollLiveData(true).then(() => renderData());
    setInterval(pollLiveData, LIVE_POLL_INTERVAL_MS);
});
