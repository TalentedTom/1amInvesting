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
                    if (language === 'zh-CN' && width === 390) {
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
                        const views = page.locator('.view-switch');
                        const selected = views.locator('[aria-pressed="true"]');
                        assert.equal(await selected.innerText(), zh ? '股票筛选器' : 'Market Screener');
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
                            await screen.locator('.stock-nav .prev').click();
                            assert.equal(await symbol.innerText(), before);
                            await screen.locator('.forecast-bars button').first().click();
                            assert.equal(await screen.locator('.forecast-bars [aria-pressed=true]').getAttribute('data-key'),'0');
                        }
                        const switchBox = await views.boundingBox();
                        assert(switchBox.y + switchBox.height <= (await page.locator('#news-carousel').boundingBox()).y);
                        const highlights = page.locator('.portfolio-highlights');
                        assert(await highlights.isHidden());
                        for (const view of ['table', 'cards']) {
                            await views.locator('[data-portfolio-view="' + view + '"]').click();
                            assert.equal(await selected.getAttribute('data-portfolio-view'), view);
                            assert.equal(await highlights.isVisible(), width > 768);
                        }
                        const mu = page.locator('[data-card-ticker="MU"]');
                        await mu.locator('.business-profile').waitFor();
                        if (width < 1000) assert(await page.evaluate(()=>innerWidth<=document.documentElement.clientWidth+1),'mobile viewport overflow');
                        const cardProfile = await mu.locator('.business-profile').innerText();
                        assert.match(cardProfile,zh ? /内存/ : /memory/i);
                        const search = page.locator('#company-search');
                        const jump = page.locator('#search-jump');
                        assert((await search.boundingBox()).y < (await page.locator('#news-carousel').boundingBox()).y);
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
                        const dlg = page.locator('#research-tools');
                        // Check rotation and then run the list controls at a desktop width in both engines.
                        if (width <= 768) {
                            await page.setViewportSize({width:height, height:width});
                            assert(await highlights.isHidden());
                            const filterToggle = page.locator('#market-cap-filter summary');
                            await filterToggle.tap();
                            await page.waitForFunction(() =>
                                document.querySelector('#market-cap-filter[open] .cap-panel')?.getBoundingClientRect().bottom <= innerHeight + 1);
                            await filterToggle.tap();
                            await page.setViewportSize({width:1024, height:850});
                            assert(await highlights.isVisible());
                        }
                        const latest = page.locator('#latest-stock-list [data-latest-ticker]');
                        const expected = await page.evaluate(() => window.LISTING_ORDER.slice(0,10));
                        assert.equal(expected.length,10);
                        assert.deepEqual(await latest.evaluateAll(els=>els.map(el=>el.dataset.latestTicker)),expected);
                        assert.equal(await page.locator('#latest-stocks time').count(),0);
                        const added = page.locator('#latest-stocks');
                        const addedDetails = added.locator('input[aria-controls="latest-stock-list"]');
                        const addedProfile = latest.first().locator('.valuation-description');
                        assert(!await addedDetails.isChecked());
                        assert.deepEqual(await latest.allInnerTexts(),expected);
                        assert.equal(await latest.locator('img,.valuation-rank,.valuation-arrow,strong').count(),0);
                        assert(await latest.evaluateAll(rows=>rows.every(el=>el.offsetHeight<=28)));
                        const expectedProfile = await page.locator('[data-card-ticker="'+expected[0]+'"] .business-profile').innerText();
                        assert.equal(await added.locator('#latest-detail-label').innerText(),zh ? '简介' : 'Details');
                        await added.locator('#latest-detail-label').click();
                        assert(await addedDetails.isChecked());
                        assert.equal(await addedProfile.innerText(),expectedProfile);
                        assert(!await page.locator('#valuation-board .valuation-descriptions input').isChecked());
                        assert(await added.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Stocks added overflows');
                        await added.locator('summary').click();
                        assert(await addedDetails.isHidden());
                        await added.locator('summary').click();
                        assert(await addedDetails.isChecked());
                        await search.fill('no-match-for-this-query');
                        assert(await jump.isDisabled());
                        assert.equal(await addedProfile.innerText(),expectedProfile);
                        await latest.first().click();
                        assert.equal(await page.locator('#company-overview .company-symbol').innerText(),expected[0]);
                        await page.keyboard.press('Escape');
                        await page.locator('#company-search').fill('');
                        const top = page.locator('#valuation-top');
                        const board = page.locator('#valuation-board');
                        const preview = board.locator('[data-top-ticker="MU"]');
                        const details = board.locator('.valuation-descriptions input');
                        assert(!await details.isChecked());
                        await addedDetails.press('Space');
                        assert(!await addedDetails.isChecked());
                        assert.deepEqual(await latest.allInnerTexts(),expected);
                        assert(await page.locator('#valuation-grid').isVisible());
                        assert.equal(await board.locator('[aria-pressed="true"]').getAttribute('data-hours'),'168');
                        assert.deepEqual(await board.locator('[data-hours]').allTextContents(),zh ? ['1周','1个月'] : ['1 week','1 month']);
                        assert.equal(await page.locator('.news-ticker-lane').count(),1);
                        const ticker = dlg.locator('[data-valuation="MU"]');
                        // Keep the rolling window deterministic even on days without updates.
                        await page.evaluate(() => {
                            const q = window.MODEL_SNAPSHOTS.MU.at(-1).inputs.quarter;
                            window.MODEL_SNAPSHOTS = {MU:[800,240,72,1].map((hours,i)=>({
                                at:new Date(Date.now()-hours*3600000).toISOString(),
                                inputs:{quarter:q,target:[200,50,100,125][i],currency:'USD'}
                            }))};
                        });
                        await top.click();
                        assert.equal(await dlg.locator('[data-valuation]').count(),1);
                        assert.equal(await ticker.locator('strong').innerText(),'+150.00%');
                        await ticker.locator('summary').press('Enter');
                        assert.match(await ticker.locator('.valuation-why').innerText(),/USD 50\.00 → 125\.00/);
                        assert(await dlg.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'ranking overflows at '+width);
                        await page.keyboard.press('Escape');
                        await page.waitForFunction(()=>document.activeElement.id==='valuation-top');
                        assert.equal(await preview.locator('strong').innerText(),'+150.00%');
                        assert.deepEqual(await preview.locator(':scope > *').allTextContents(),['MU','+150.00%']);
                        await details.check();
                        assert(!await addedDetails.isChecked());
                        await addedDetails.check();
                        assert.equal(await addedProfile.innerText(),expectedProfile);
                        assert(await details.isChecked());
                        await addedDetails.uncheck();
                        const description = preview.locator('.valuation-description');
                        assert.equal(await description.innerText(),cardProfile);
                        assert(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'row overflow');
                        assert(await board.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'header overflow');
                        await preview.click();
                        assert(await ticker.locator('.valuation-why').isVisible());
                        assert.match(await ticker.innerText(),/USD 50\.00 → 125\.00/);
                        await dlg.locator('[data-hours="720"]').click();
                        assert.equal(await ticker.locator('strong').innerText(),'−37.50%');
                        assert.match(await ticker.innerText(),/USD 200\.00 → 125\.00/);
                        await dlg.locator('[data-tool-close]').click();
                        assert.equal(await preview.locator('strong').innerText(),'−37.50%');
                        assert.equal(await description.innerText(),cardProfile);
                        await board.locator('[data-hours="168"]').click();
                        assert.equal(await preview.locator('strong').innerText(),'+150.00%');
                        await board.locator('.valuation-fold').click();
                        assert(await preview.isHidden());
                        await board.locator('.valuation-fold').click();
                        assert(await preview.isVisible());
                        assert(await description.isVisible());
                        await details.uncheck();
                        assert.equal(await description.count(),0);
                        await page.evaluate(() => {
                            const baseline = window.MODEL_SNAPSHOTS.MU[0];
                            window.MODEL_SNAPSHOTS = Object.fromEntries(Array.from({length:10},(_,i)=>['T'+i,[
                                baseline, {at:new Date(Date.now()-3600000).toISOString(),inputs:{...baseline.inputs,target:210+i}}
                            ]]));
                        });
                        await board.locator('[data-hours="720"]').click();
                        assert.deepEqual(await latest.evaluateAll(els=>els.map(el=>el.dataset.latestTicker)),expected);
                        const positions = await board.locator('[data-top-ticker]').evaluateAll(buttons =>
                            buttons.map(button=>button.getBoundingClientRect().toJSON()));
                        assert.equal(positions.length,10);
                        assert(positions.every(pos=>pos.height<=28),'summary rows too tall');
                        await details.check();
                        assert.equal(await board.locator('.valuation-description').first().innerText(),'—');
                        await details.uncheck();
                        assert(positions.every((pos,i)=>pos.x===positions[0].x && (!i || pos.top>=positions[i-1].bottom)));
                        await page.evaluate(()=>{window.MODEL_SNAPSHOTS={};});
                        await top.click();
                        assert.match(await dlg.innerText(),zh ? /暂无可比/ : /No comparable/);
                        assert(await details.isHidden());
                        await dlg.locator('[data-tool-close]').click();
                        if (width <= 768) await page.setViewportSize({width, height});
                        await page.reload({waitUntil:'domcontentloaded'});
                        assert.equal(await selected.getAttribute('data-portfolio-view'),'cards');
                        assert.equal(await highlights.isVisible(), width > 768);
                        assert.equal(await board.locator('[aria-pressed="true"]').getAttribute('data-hours'),'168');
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
