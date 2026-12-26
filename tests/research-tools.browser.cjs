/* Set RESEARCH_TEST_ORIGIN to check a deployed copy. Otherwise serve the checkout on loopback. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium, webkit, devices} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const types = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png'};
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, {'Content-Type':types[path.extname(file)] || 'application/octet-stream'});
    fs.createReadStream(file).pipe(res);
});
async function checkWordmark(page, theme) {
    const heading = page.getByRole('heading', {level: 1, name: '1am Investing'});
    const mark = heading.locator('img:visible');
    const check = async mode => {
        await mark.evaluate(img => img.decode());
        assert.equal(await mark.getAttribute('src'), 'assets/wordmark-' + mode + '.svg');
        const icon = await page.locator('link[rel="icon"]').getAttribute('href');
        assert.equal(icon.split('?')[0], mode === 'dark' ? 'assets/favicon-dark.png' : 'assets/favicon.png');
    };
    await check(theme);
    const other = theme === 'light' ? 'dark' : 'light';
    await page.locator('.theme-btn[data-theme="' + other + '"]').click();
    await check(other);
    await page.locator('.theme-btn[data-theme="' + theme + '"]').click();
    await check(theme);
}

async function checkDesktopNavigation(page) {
    // Beyond the company browser's maximum width, only the stock table expands.
    await page.setViewportSize({width:1920, height:800});
    await page.evaluate(() => document.fonts.ready);
    const positions = () => page.locator('.logo-area, #sc-search, .view-switch button, .discovery-tools').evaluateAll(
        items => items.map(el => {
            const {x, y, width, height} = el.getBoundingClientRect();
            return [x, y, width, height].map(Math.round);
        })
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    const initial = await positions();
    for (const view of ['sp500', 'heatmap', 'market', 'strength', 'cards', 'table']) {
        await page.locator('[data-portfolio-view="' + view + '"]').click();
        const distance = await page.evaluate(table => {
            const scroller = table ? document.querySelector('.table-wrapper') : document.scrollingElement;
            scroller.scrollTop = 600;
            return scroller.scrollTop;
        }, view === 'table');
        if (['sp500', 'cards', 'table'].includes(view)) assert(distance > 0, view + ' list did not scroll');
        assert.deepEqual(await positions(), initial, 'Navigation moved in ' + view);
        assert.equal(await page.locator('#columns-btn').isVisible(), view === 'table');
    }
}

async function checkStrengthHeaders(page, mobile) {
    const views = page.locator('.view-switch [data-portfolio-view]');
    assert.deepEqual(await views.evaluateAll(buttons => buttons.map(b => b.dataset.portfolioView)),
        ['heatmap', 'sp500', 'market', 'strength', 'cards', 'table']);
    const rows = await page.evaluate(() => window.PORTFOLIO_DATA.en.filter(r => r.Ticker && !r._synthetic)
        .map((r, i) => ({ticker:r.Ticker, week:i, month:-i/10})));
    await page.route('**/.netlify/functions/relative-strength', route => route.fulfill({
        json: {version:1, benchmark:'QQQ', currency:'USD', asOf:'2025-01-31',
            weekStart:'2025-01-24', monthStart:'2025-01-02', rows}
    }));
    const click = b => mobile ? b.tap() : b.click();
    await click(page.locator('[data-portfolio-view="strength"]'));
    const controls = page.locator('.rs-toggle button');
    const headers = page.locator('.rs-head button');
    const results = () => page.locator('.rs-board, .rs-summary').allTextContents();
    await headers.nth(3).waitFor();
    const upside = page.locator('.rs-upside[data-ticker]');
    assert.equal(await page.locator('.rs-head .rs-upside').count(), 2);
    assert.equal(await upside.count(), 40);
    assert.deepEqual(await upside.evaluateAll(cells => cells.map(c => c.dataset.ticker)),
        await page.locator('.rs-board .rs-symbol').allTextContents());
    const values = await upside.allTextContents();
    const ranking = await page.locator('.rs-board .rs-symbol').allTextContents();
    const filters = page.locator('#market-cap-filter summary');
    await click(filters);
    await click(page.locator('.mult-pill[data-mult="30"]'));
    assert.notDeepEqual(await upside.allTextContents(), values);
    assert.deepEqual(await page.locator('.rs-board .rs-symbol').allTextContents(), ranking);
    await click(page.locator('.mult-pill[data-mult="20"]'));
    await click(filters);
    assert.deepEqual(await upside.allTextContents(), values);
    const monthly = await results();
    await click(controls.first());
    const weekly = await results();
    assert.notDeepEqual(weekly, monthly);
    for (const [side, key] of [[0,'month'], [1,'week'], [1,'month'], [0,'week']]) {
        await click(headers.nth(2 * side + 1));
        assert.deepEqual(await results(), key === 'month' ? monthly : weekly);
        assert.equal(await controls.nth(key === 'month' ? 1 : 0).getAttribute('aria-pressed'), 'true');
        assert.equal(await page.evaluate(() => localStorage.getItem('qqqWindow_v1')), key);
        assert(await headers.nth(2 * side).evaluate(b => b === document.activeElement));
    }
    await page.locator('#sc-search input').fill('NVDA');
    assert.equal(await headers.count(), 2);
    await headers.last().press('Enter');
    assert.equal(await controls.last().getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.rs-row .rs-symbol').innerText(), 'NVDA');
    assert.equal(await page.locator('.rs-head .rs-upside').count(), 1);
    assert.equal(await upside.getAttribute('data-ticker'), 'NVDA');
    const expected = await page.evaluate(() => {
        const row = window.PORTFOLIO_DATA.en.find(r => r.Ticker === 'NVDA');
        return Math.round((row['Q1 2028'] / row['Current Price'] - 1) * 100);
    });
    assert.equal(Number((await upside.innerText()).replace('−','-').replace('%','')), expected);
    assert.match(await page.locator('.rs-head .rs-upside').innerText(), /2028/);
    const weeklyNVDA = await page.locator('.rs-single .rs-reference[role=cell]').innerText();
    await click(page.locator('.rs-title h2'));
    await click(page.locator('[data-portfolio-view="sp500"]'));
    const nvda = page.locator('[data-sp-ticker="NVDA"]');
    assert.equal(await nvda.locator('[data-period=week]').innerText(), weeklyNVDA);
    await page.locator('#sc-search input').fill('');
    for (const period of ['week','month']) {
        const heading = page.locator('.sp-head button[data-sort="' + period + '"]');
        await click(heading);
        assert.equal(await heading.locator('..').getAttribute('aria-sort'), 'descending');
        const tickers = await page.locator('.sp-row[data-sp-ticker]').evaluateAll(list => list.map(e => e.dataset.spTicker));
        const scores = new Map(rows.map(r => [r.ticker,r[period]]));
        const sorted = tickers.map(t => scores.get(t)).filter(Number.isFinite);
        assert(sorted.length > 1);
        assert.deepEqual(sorted, [...sorted].sort((a,b) => b-a));
    }
}

async function checkStarCycle(page, mobile) {
    const click = locator => mobile ? locator.tap() : locator.click();
    const view = name => click(page.locator('[data-portfolio-view="' + name + '"]'));
    const screen = page.locator('#market-browser');
    const header = screen.locator('#spotlight .star[data-key="MU"]');
    const row = screen.locator('.model-row .star[data-key="MU"]');
    const button = page.locator('#watchlist-btn');
    const card = page.locator('[data-card-star="MU"]');
    const table = page.locator('[data-star-ticker="MU"]');
    const red = 'rgb(255, 48, 69)';
    const fill = async star => {
        await star.scrollIntoViewIfNeeded();
        return star.locator('svg').evaluate(el => getComputedStyle(el).fill);
    };
    const color = star => star.evaluateAll(els => getComputedStyle(els[0]).color);
    const count = () => button.locator('.watchlist-count').textContent();
    const initial = Number(await count());
    assert.equal(await header.getAttribute('aria-pressed'), 'false');
    await click(header);
    assert.equal(await fill(row), 'rgb(255, 194, 75)');
    assert.equal(Number(await count()), initial+1);
    await click(row);
    assert.equal(await fill(header), red);
    assert.equal(Number(await count()), initial+1);
    await click(button);
    await view('cards');
    assert.equal(await color(card), red);
    assert.equal(await page.locator('.company-starred').count(), initial+1);
    await page.reload({waitUntil:'domcontentloaded'});
    await view('table');
    assert.equal(await color(table), red);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    await click(table);
    assert.equal(Number(await count()), initial);
    assert.equal(await table.count(), 0);
    await click(button);
    assert.equal(await table.getAttribute('aria-pressed'), 'false');
    await click(table);
    await view('cards');
    assert.equal(await color(card), 'rgb(245, 185, 66)');
    await click(card);
    await view('market');
    await row.waitFor();
    assert.equal(await fill(row), red);
    await click(row);
    assert.equal(await row.getAttribute('aria-pressed'), 'false');
    assert.equal(Number(await count()), initial);
}

// Delay the chart index so a premature default to quarterly bars is observable.
async function checkChartStartup(page, origin) {
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const at = Date.now();
    const date = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(at);
    await page.route('**/.netlify/functions/tradingview-charts*', async route => {
        if (new URL(route.request().url()).searchParams.has('image')) {
            return route.fulfill({path: path.join(root, 'assets', 'favicon.png')});
        }
        await hold;
        await route.fulfill({json: {version: 1, date, charts: [{ticker: 'MU', at, hash: 'a'.repeat(64)}]}});
    });
    await page.goto(origin + '/?market=MU', {waitUntil: 'domcontentloaded'});
    const screen = page.locator('#market-browser');
    try {
        await screen.locator('.chart-wait').waitFor();
        assert.equal(await screen.locator('.forecast-bars, .model-quote, .plot').count(), 0);
    } finally { release(); }
    const image = screen.locator('#spotlight .snapshot img');
    await image.waitFor();
    await image.evaluate(el => el.decode());
    assert.equal(await screen.locator('.chart-wait, .forecast-bars').count(), 0);
    if (page.viewportSize().width <= 768) {
        const button = screen.locator('#spotlight .snapshot-image');
        const current = screen.locator('.model-row[aria-current=true] .model-company b');
        const next = await screen.locator('#spotlight .stock-nav .next span').innerText();
        await button.evaluate(el => el.scrollIntoView({block:'center'}));
        assert(await page.evaluate(() => scrollY > 0));
        assert(await image.evaluate(el => getComputedStyle(el).pointerEvents === 'none'));
        // Exercise the inline drag without first opening the viewer.
        const swipe = (target, dx, dy) => target.evaluate((el, [dx, dy]) => {
            for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
                const start = type === 'pointerdown';
                el.dispatchEvent(new PointerEvent(type, {
                    pointerType:'touch', pointerId:12, isPrimary:true, bubbles:true, cancelable:true,
                    clientX:160 + (start ? 0 : dx), clientY:260 + (start ? 0 : dy)
                }));
            }
        }, [dx, dy]);
        await swipe(button, 9, -80);
        assert.equal(await current.innerText(), 'MU');
        await swipe(button, -96, 8);
        assert.equal(await current.innerText(), next);
        assert.equal(await screen.locator('dialog[open]').count(), 0);
        await screen.locator('.stock-nav .prev').click();
        await image.evaluate(el => el.decode());
        await button.tap();
        await screen.locator('dialog[open] .snapshot img').waitFor();
        await screen.locator('dialog[open] .close').click();
    }
    await screen.locator('[data-act="chart-view"][data-key="original"]').click();
    assert.equal(await screen.locator('.forecast-bar').count(), 6);
}

(async () => {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const origin = process.env.RESEARCH_TEST_ORIGIN || 'http://127.0.0.1:' + server.address().port;
    try {
        for (const engine of (process.env.RESEARCH_TEST_ENGINE || 'chromium,webkit').split(',')) {
            const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
            try {
                for (const [language,width,height=850] of [['en',1440],['zh-CN',390],['en',320],['zh-CN',1440],['en',430,932],['zh-CN',440,956]]) {
                    if (engine === 'webkit' && width >= 1000) continue;
                    if (process.env.RESEARCH_TEST_WIDTH && width !== Number(process.env.RESEARCH_TEST_WIDTH)) continue;
                    const context = await browser.newContext({...width < 1000 ? devices['iPhone 13'] : {}, viewport:{width,height}, reducedMotion:'reduce'});
                    const savedDark = language === 'zh-CN' && width === 390;
                    if (savedDark) {
                        await context.addInitScript(() => { localStorage.setItem('theme','dark'); });
                    }
                    const page = await context.newPage(), errors = [];
                    try {
                        page.on('pageerror', e => errors.push(e.message));
                        page.setDefaultTimeout(12000);
                        if (!process.env.RESEARCH_TEST_ORIGIN) await page.route(/^https:\/\//, route=>route.abort());
                        await page.goto(origin + '/?lang=' + language,{waitUntil:'domcontentloaded'});
                        const zh = language === 'zh-CN';
                        if (zh) await page.waitForSelector('article.news-research[lang="zh-CN"]',{state:'attached'});
                        await checkWordmark(page, savedDark ? 'dark' : 'light');
                        const views = page.locator('.view-switch');
                        const selected = views.locator('[aria-pressed="true"]');
                        assert.equal(await selected.getAttribute('aria-label'), zh ? '每日交易思路' : 'Daily Trade Ideas');
                        assert.equal(await selected.getAttribute('aria-controls'), 'market-browser');
                        if (!process.env.RESEARCH_TEST_ORIGIN) {
                            // The loopback checkout has no released daily feed.
                            const screen = page.locator('#market-browser');
                            await screen.locator('.model-panel').waitFor();
                            assert.equal(await screen.locator('.forecast-bar').count(), 6);
                            assert.equal(await screen.locator('.plot,.marketline').count(), 0);
                            const symbol = screen.locator('.model-row[aria-current=true] .model-company b');
                            const before = await symbol.innerText();
                            await screen.locator('.stock-nav .next').click();
                            assert.notEqual(await symbol.innerText(), before);
                            const next = await symbol.innerText();
                            await screen.locator('.stock-nav .prev').click();
                            assert.equal(await symbol.innerText(), before);
                            if (width >= 1000) {
                                await selected.focus();
                                for (const [key, expected] of [['ArrowDown', next], ['ArrowLeft', before],
                                    ['ArrowRight', next], ['ArrowUp', before]]) {
                                    await page.keyboard.press(key);
                                    assert.equal(await symbol.innerText(), expected);
                                }
                                await page.keyboard.press('Shift+ArrowRight');
                                assert.equal(await symbol.innerText(), before);
                                await page.locator('#company-search').focus();
                                await page.keyboard.press('ArrowRight');
                                assert.equal(await symbol.innerText(), before);
                            } else {
                                const swipe = (dx, dy = 0) => screen.locator('.forecast-bars').evaluate((bars, [dx, dy]) => {
                                    for (const type of ['touchstart', 'touchmove', 'touchend']) {
                                        const point = {identifier: 1, clientX: 150, clientY: 150};
                                        if (type !== 'touchstart') {
                                            point.clientX += dx;
                                            point.clientY += dy;
                                        }
                                        const event = new Event(type, {bubbles: true, cancelable: true});
                                        bars.dispatchEvent(Object.assign(event, {
                                            touches: type === 'touchend' ? [] : [point], changedTouches: [point]
                                        }));
                                    }
                                }, [dx, dy]);
                                await swipe(-40);
                                assert.equal(await symbol.innerText(), next);
                                await swipe(40);
                                assert.equal(await symbol.innerText(), before);
                                await swipe(-12);
                                await swipe(-50, 90);
                                assert.equal(await symbol.innerText(), before);
                            }
                            await screen.locator('.forecast-bars button').first().click();
                            assert.equal(await screen.locator('.forecast-bars [aria-pressed=true]').getAttribute('data-key'),'0');
                        }
                        const phone = width <= 768;
                        const news = page.locator('#news-carousel');
                        const dlg = page.locator('#research-tools');
                        assert.equal(await news.isHidden(), phone);
                        if (!phone) {
                            const switchBox = await views.boundingBox();
                            assert(switchBox.y + switchBox.height <= (await news.boundingBox()).y);
                        }
                        const removed = page.locator('.portfolio-highlights, #valuation-board, #latest-stocks');
                        assert.equal(await removed.count(),0);
                        const strip = page.locator('#rescore-row');
                        const firstGroup = strip.locator('.news-ticker-group:not(.news-ticker-copy)');
                        // Use dated inputs so this check stays independent of the current portfolio.
                        await page.evaluate(() => {
                            const quarter = window.MODEL_SNAPSHOTS.MU.at(-1).inputs.quarter;
                            const snapshot = (h,target) => ({at:new Date(Date.now()-h*3600000).toISOString(),inputs:{quarter,target,currency:'USD'}});
                            window.MODEL_SNAPSHOTS = Object.fromEntries(Array.from({length:24},(_,i)=>
                                ['T'+i,[snapshot(800,100),snapshot(300,i===0 ? 50 : 101+i)]]));
                            window.MODEL_SNAPSHOTS.MU=[snapshot(800,200), snapshot(300,225), snapshot(8,275)];
                            document.dispatchEvent(new Event('portfolio:languagechange'));
                        });
                        if (phone) {
                            assert(await strip.isHidden() && await page.locator('#news-ticker').isHidden());
                            await page.locator('#news-collapse').tap();
                            assert(await page.locator('#news-viewport').isVisible());
                            await page.locator('#news-collapse').tap();
                            assert(await news.isHidden());
                        } else {
                            await strip.waitFor();
                            assert.equal(await page.locator('.news-ticker-lane').count(),2);
                            assert.equal(await firstGroup.locator('button').count(),20);
                            assert.equal(await firstGroup.locator('.leader').count(),10);
                            const order = await firstGroup.locator('button').evaluateAll(els=>els.map(el=>el.dataset.topTicker));
                            assert.deepEqual(order.slice(0,3), ['T0','MU','T23']);
                            assert.equal(order.at(-1),'T6');
                            assert.equal(await firstGroup.locator('strong').first().innerText(),'−50.00%');
                            assert.equal(await strip.locator('.news-ticker-copy button:not([tabindex="-1"])').count(),0);
                            assert.equal(await strip.locator('.news-ticker-track').evaluate(el=>getComputedStyle(el).animationName),'none');
                            assert.equal(await strip.locator('.news-ticker-lane').evaluate(el=>getComputedStyle(el).overflowX),'auto');
                            assert(await page.locator('#news-autoplay').isHidden());
                            const lanes = page.locator('.news-ticker-lane');
                            assert((await lanes.nth(1).boundingBox()).y >= (await lanes.first().boundingBox()).y + (await lanes.first().boundingBox()).height);
                            const preview = firstGroup.locator('[data-top-ticker="MU"]');
                            assert.equal(await preview.locator('strong').innerText(),'+37.50%');
                            const [r,g] = await preview.locator('strong').evaluate(el=>getComputedStyle(el).color.match(/\d+/g).map(Number));
                            assert(zh ? r>g : g>r);
                            await preview.click();
                            const item = dlg.locator('[data-valuation="MU"]');
                            assert(await item.locator('.valuation-why').isVisible());
                            assert.match(await item.innerText(),/USD 200\.00 → 275\.00/);
                            assert.deepEqual(await dlg.locator('[data-valuation]').evaluateAll(els=>els.map(el=>el.dataset.valuation)),order);
                            assert(await dlg.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'ranking overflows at '+width);
                            await page.keyboard.press('Escape');
                            await page.waitForFunction(()=>document.activeElement.dataset.topTicker==='MU');
                            await page.locator('#news-starred').click();
                            assert(await strip.isHidden());
                            await page.locator('#news-starred').click();
                            assert(await strip.isVisible());
                            await page.emulateMedia({reducedMotion:'no-preference'});
                            await page.locator('#news-autoplay').click();
                            const rates = await page.locator('.news-ticker-track').evaluateAll(tracks=>tracks.map(el=>{
                                const css=getComputedStyle(el);
                                return [Math.round(el.firstElementChild.getBoundingClientRect().width/parseFloat(css.animationDuration)),css.animationPlayState];
                            }));
                            assert.deepEqual(rates,[[42,'paused'],[36,'paused']]);
                            await page.locator('#news-autoplay').click();
                            await page.emulateMedia({reducedMotion:'reduce'});
                            await page.locator('#rescore-title').click();
                            assert.match(await dlg.locator('h2').innerText(),zh ? /近30天/ : /30 days/);
                            await dlg.locator('[data-tool-close]').click();
                        }
                        for (const view of ['table', 'cards']) {
                            await views.locator('[data-portfolio-view="' + view + '"]').click();
                            assert.equal(await selected.getAttribute('data-portfolio-view'), view);
                            assert.equal(await removed.count(),0);
                            assert.equal(await strip.isVisible(), !phone);
                        }
                        const mu = page.locator('[data-card-ticker="MU"]');
                        await mu.waitFor();
                        await mu.locator('.business-profile').waitFor({state:phone ? 'attached' : 'visible'});
                        if (width < 1000) assert(await page.evaluate(()=>innerWidth<=document.documentElement.clientWidth+1),'mobile viewport overflow');
                        const cardProfile = await mu.locator('.business-profile').innerText();
                        assert.match(cardProfile,zh ? /内存/ : /memory/i);
                        const search = page.locator('#company-search');
                        const jump = page.locator('#search-jump');
                        if (!phone) assert((await search.boundingBox()).y < (await news.boundingBox()).y);
                        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
                        const bar = await search.boundingBox();
                        assert(bar.y >= 0 && bar.y < 100, 'stock search stays visible on scroll');
                        if (width >= 1000) {
                            await page.keyboard.press('Control+k');
                            assert(await search.evaluate(el => document.activeElement === el));
                        }
                        const suggestions = page.locator('#search-stocks .sc-search-result');
                        const overview = page.locator('#company-overview');
                        await search.fill('Micron');
                        assert.equal(await suggestions.first().getAttribute('data-ticker'),'MU');
                        assert.match(await jump.innerText(), zh ? /查看结果/ : /View results/);
                        await jump.click();
                        assert(await page.locator('#sc-search-results').isHidden());
                        const card = await mu.boundingBox();
                        assert(card.y > bar.y + bar.height && card.y < 850, 'results visible below search');
                        await page.locator('#clear-search').click();
                        assert.equal(await search.inputValue(), '');
                        await search.fill('dra');
                        assert(await page.locator('.sc-search-result[data-ticker="DRAM"]').isVisible());
                        await search.fill('DRAM');
                        assert(await jump.isEnabled(), 'companies without PDFs still have a results link');
                        assert.equal(await suggestions.first().getAttribute('data-ticker'),'DRAM');
                        assert.equal(await page.locator('[data-search-report="DRAM"]').count(),0);
                        if (width < 1000) await suggestions.first().tap();
                        else await suggestions.first().click();
                        assert.equal(await overview.locator('.company-symbol').innerText(),'DRAM');
                        assert.equal(await overview.locator('[data-overview-action="report"]').count(),0);
                        await page.keyboard.press('Escape');
                        assert.equal(await search.inputValue(), '');
                        await search.fill('mu');
                        assert.equal(await suggestions.first().getAttribute('data-ticker'),'MU');
                        await page.locator('[data-search-report="MU"]').waitFor();
                        await search.press('ArrowDown');
                        await page.keyboard.press('Enter');
                        assert.equal(await overview.locator('.company-symbol').innerText(),'MU');
                        assert(await overview.locator('[data-overview-action="report"]').isVisible());
                        await page.keyboard.press('Escape');
                        await page.evaluate(() => scrollTo(0, 0));
                        // Rotation should keep the compact phone layout.
                        if (phone) {
                            await page.setViewportSize({width:height, height:width});
                            assert(await news.isHidden() && await strip.isHidden());
                            const filterToggle = page.locator('#market-cap-filter summary');
                            await filterToggle.tap();
                            await page.waitForFunction(() =>
                                document.querySelector('#market-cap-filter[open] .cap-panel')?.getBoundingClientRect().bottom <= innerHeight + 1);
                            await filterToggle.tap();
                            await page.setViewportSize({width,height});
                        }
                        await page.evaluate(()=>{
                            window.MODEL_SNAPSHOTS={};
                            document.dispatchEvent(new Event('portfolio:languagechange'));
                        });
                        assert(await strip.isHidden());
                        assert.equal(await page.locator('.news-ticker-lane').count(),1);
                        await page.reload({waitUntil:'domcontentloaded'});
                        assert.equal(await selected.getAttribute('data-portfolio-view'),'cards');
                        assert.equal(await removed.count(),0);
                        if (zh) await page.waitForSelector('article.news-research[lang="zh-CN"]',{state:'attached'});
                        await page.locator('#news-updates').click();
                        assert.match(await dlg.innerText(),zh ? /加星/ : /Star a company/);
                        await dlg.locator('[data-tool-close]').click();
                        await page.locator('[data-card-star="LWLG"]').click();
                        const newIds = await page.locator('[data-news-slide]').evaluateAll(els=>els.map(e=>e.id).filter(id=>!id.startsWith('lightwave-logic-now-expects')));
                        await page.evaluate(ids=>{localStorage.setItem('researchVisits_v1',JSON.stringify({ids,at:1})); sessionStorage.removeItem('researchVisits_v1');},newIds);
                        await page.reload({waitUntil:'domcontentloaded'});
                        if (zh) await page.waitForSelector('article.news-research[lang="zh-CN"]',{state:'attached'});
                        await page.locator('#news-updates b').waitFor();
                        assert.equal(await page.locator('#news-updates b').innerText(),'1');
                        await page.locator('#news-updates').click();
                        assert.equal(await dlg.locator('li').count(),1);
                        const change = dlg.locator('li .quote-negative');
                        assert.match(await change.innerText(),/87%/);
                        const [red,green] = await change.evaluate(el=>getComputedStyle(el).color.match(/\d+/g).map(Number));
                        assert(zh ? green>red : red>green);
                        await dlg.locator('a[data-source-id]').click();
                        await page.waitForFunction(()=>location.hash.includes('lightwave-logic-now-expects') && !document.querySelector('#news-viewport').hidden);
                        await page.locator('#news-collapse').click();
                        await page.locator('#news-updates').click();
                        await dlg.locator('[data-mark-read]').click();
                        assert.equal(await dlg.locator('li').count(),0);
                        await dlg.locator('[data-tool-close]').click();
                        await page.locator('#company-search').fill('MU');
                        await mu.locator('[data-model-history]').click();
                        assert.match(await dlg.innerText(),zh ? /季度预测/ : /Quarterly forecast/);
                        assert.match(await dlg.innerText(),/USD/);
                        await dlg.locator('[data-tool-close]').click();
                        await mu.locator('[data-base-ticker]').click();
                        await page.locator('#base-score-input').fill('45');
                        await page.locator('[data-base-save]').click();
                        const cardTarget = await mu.locator('.card-target-value').textContent();
                        await mu.locator('[data-company-open]').click();
                        await page.locator('[data-overview-action="compare"]').click();
                        await dlg.locator('select').selectOption('000660.KS');
                        const table = dlg.locator('.compare-table');
                        assert.equal(await table.locator('thead th').count(),2);
                        const firstCompany = table.locator('tbody tr td:first-of-type');
                        assert.equal((await firstCompany.nth(1).textContent()).trim(), cardTarget.trim());
                        assert.match(await firstCompany.nth(3).textContent(), zh ? /45个人设定/ : /45Personal/);
                        assert.match(await table.innerText(),/USD/); assert.match(await table.innerText(),/KRW/);
                        assert.match(await table.innerText(),zh ? /预期上涨空间/ : /Expected upside/);
                        assert(await dlg.evaluate(el=>el.scrollWidth<=el.clientWidth+2),'comparison overflows at '+width);
                        const values = await table.locator('tbody tr').first().locator('td').allTextContents();
                        for (const s of values) assert.match(s,/[+-]?\d+(\.\d+)?%/);
                        await dlg.locator('[data-tool-close]').click();
                        assert(await page.locator('#company-overview').evaluate(el=>el.open));
                        if (!process.env.RESEARCH_TEST_ORIGIN && [430,440,1440].includes(width)) {
                            await checkChartStartup(page, origin);
                            await checkStarCycle(page, width < 1000);
                            await checkStrengthHeaders(page, width < 1000);
                            if (width >= 1000) await checkDesktopNavigation(page);
                        }
                        assert.deepEqual(errors,[]);
                        console.log(engine,language,width,'passed');
                    } catch (error) {
                        console.error(engine,language,width, await page.evaluate(() => ({
                            view:document.getElementById('research-tool-title').textContent,
                            viewport:[innerWidth,visualViewport.width,visualViewport.scale,visualViewport.offsetLeft],
                            bounds:document.querySelector('[data-tool-close]').getBoundingClientRect().toJSON(),
                            hit:(() => { const r=document.querySelector('[data-tool-close]').getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,250); })()
                        })));
                        throw error;
                    } finally { await context.close(); }
                }
            } finally { await browser.close(); }
        }
    } finally { server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
