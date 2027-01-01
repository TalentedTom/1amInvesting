(() => {
    'use strict';
    const data = window.SP500_DATA;
    if (!data) return;
    const {escape: esc, logo} = window.CompanyCards;
    const sectors = {
        'Communication Services':'通信服务', 'Consumer Discretionary':'可选消费', 'Consumer Staples':'必需消费',
        Energy:'能源', Financials:'金融', 'Health Care':'医疗保健', Industrials:'工业', 'Information Technology':'信息技术',
        Materials:'原材料', 'Real Estate':'房地产', Utilities:'公用事业'
    };
    const chinese = {
        ACN:'埃森哲', ADP:'自动数据处理', BA:'波音', BKNG:'缤客控股', BMY:'百时美施贵宝', BX:'黑石集团',
        CB:'安达保险', CME:'芝商所', COP:'康菲石油', CRM:'赛富时', FTNT:'飞塔', ISRG:'直觉外科',
        LMT:'洛克希德·马丁', LOW:'劳氏', MCK:'麦克森', MDT:'美敦力', NEM:'纽蒙特', PFE:'辉瑞', PGR:'前进保险',
        PH:'派克汉尼汾', PLD:'普洛斯', SBUX:'星巴克', SCHW:'嘉信理财', SO:'南方电力', SPGI:'标普全球',
        SYK:'史赛克', T:'美国电话电报公司', TJX:'TJX公司', UBER:'优步', VRTX:'福泰制药',
        MELI:'美客多', PDD:'拼多多控股', CCEP:'可口可乐欧洲太平洋伙伴', FER:'法罗里奥', TRI:'汤森路透',
        MDLN:'梅德林', MSTR:'微策略',
        ABBV:'艾伯维', ABT:'雅培', AMGN:'安进', AXP:'美国运通', BAC:'美国银行', 'BRK.B':'伯克希尔·哈撒韦',
        C:'花旗集团', CVX:'雪佛龙', DIS:'迪士尼', GE:'通用电气航空', GEV:'通用电气维尔诺瓦', GILD:'吉利德科学',
        GS:'高盛', HD:'家得宝', JNJ:'强生', JPM:'摩根大通', LIN:'林德', LLY:'礼来', MA:'万事达卡',
        MCD:'麦当劳', MRK:'默沙东', MS:'摩根士丹利', NFLX:'奈飞', PEP:'百事公司', PG:'宝洁', RTX:'雷神技术',
        TMO:'赛默飞世尔科技', TSLA:'特斯拉', UNH:'联合健康集团', V:'维萨', VZ:'威瑞森', WELL:'威尔塔',
        WFC:'富国银行', XOM:'埃克森美孚', BLK:'贝莱德', TMUS:'美国移动通信（T-Mobile）',
        NEE:'新纪元能源', ADI:'亚德诺半导体', DE:'迪尔', UNP:'联合太平洋铁路', DHR:'丹纳赫',
        APP:'AppLovin', FFIV:'F5', IBM:'国际商业机器', PANW:'派拓网络', CRWD:'众击科技',
        WMT:'沃尔玛', COST:'开市客', KO:'可口可乐'
    };
    const canonical = s => s.replace('-', '.');
    const bySymbol = new Map();
    const companies = data.companies.map(([symbols, name, sector, cap]) => {
        const item = {issuer:symbols[0], symbols, name, sector, cap};
        for (const ticker of symbols) bySymbol.set(ticker, item);
        return item;
    });
    // Keep the two rosters independent. Shared issuers use the same models, quotes and reports.
    const ndx = window.NASDAQ100_DATA;
    const nasdaqCompanies = Object.entries(ndx?.caps || {}).map(([issuer,cap]) => {
        const existing = bySymbol.get(issuer);
        if (existing) return {...existing,cap};
        const [name,sector] = ndx.extra[issuer];
        return {issuer,symbols:[issuer],name,sector,cap};
    });
    const ndxSymbols = new Map(nasdaqCompanies.flatMap(item => item.symbols.map(s => [s,item])));
    const member = (ticker,nasdaq=false) => (nasdaq ? ndxSymbols : bySymbol).get(canonical(ticker));
    const monogram = t => `<span class="company-logo sp-mono" aria-hidden="true">${esc(t.slice(0,2))}</span>`;
    const translate = (item, zh) => zh && chinese[item.issuer] || item.name;
    // Resolve one listing per issuer. An index alias never receives another class's targets.
    function masterByIssuer(rows,nasdaq) {
        const map = new Map();
        for (const row of rows) {
            const ticker = row.ticker || row.Ticker;
            const issuer = member(ticker,nasdaq)?.issuer;
            if (issuer && (!map.has(issuer) || issuer === canonical(ticker))) map.set(issuer,row);
        }
        return map;
    }
    function search(query, rows, lang, nasdaq=false) {
        const master = masterByIssuer(rows,nasdaq);
        const out = [];
        for (const item of nasdaq ? nasdaqCompanies : companies) {
            const row = master.get(item.issuer);
            const ticker = row?.Ticker || item.issuer;
            const name = row?.Name || translate(item,lang === 'zh-CN');
            const symbols = item.symbols.map(s => s.toLowerCase());
            const names = [name,item.name,chinese[item.issuer]].filter(Boolean).map(n => n.toLowerCase());
            const key = canonical(query);
            const score = symbols.includes(key) ? 1000 : symbols.some(s=>s.startsWith(key)) ? 500-ticker.length
                : names.some(n=>n.startsWith(query)) ? 300 : symbols.some(s=>s.includes(key)) ? 200
                : names.some(n=>n.includes(query)) ? 100 : 0;
            if (score) out.push({ticker,name,score});
        }
        return out.sort((a,b) => b.score-a.score);
    }

    function create(host, actions) {
        const size = 50;
        let strength, heat;
        const score = (row, key) => strength?.scores?.get(row.ticker)?.[key];
        const isRS = key => key === 'week' || key === 'month';
        function setStrength(feed) {
            strength = feed;
            if (state && (!host.hidden || actions.heatHost?.hidden === false)) render();
        }
        let state, rows = [], page = 0, sort = 'cap', asc = false, sector = '', coveredOnly = false;
        const dialog = document.createElement('dialog');
        dialog.className = 'sp-dialog';
        dialog.setAttribute('aria-labelledby','sp-detail-title');
        document.body.appendChild(dialog);
        const zh = () => state.language === 'zh-CN';
        const t = (en,cn) => zh() ? cn : en;
        const quarter = q => zh() ? window.Mandarin.quarter(q) : q;
        const sectorName = s => zh() ? sectors[s] || s : s;
        const {dollars:money, upsideText:signed} = window.ResearchRoster;
        const color = n => n>0 ? 'sp-up' : n<0 ? 'sp-down' : '';
        const date = value => new Date(value+'T12:00:00Z').toLocaleDateString(zh()?'zh-CN':'en-US',
            {year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
        function updateReportLink() {
            const link = dialog.querySelector('.sp-report');
            if (link) {
                link.hidden = !actions.hasReport(dialog.dataset.ticker);
                dialog.querySelector('.sp-summary').hidden = link.hidden;
            }
        }
        function open(ticker,opener) {
            const row = rows.find(r=>r.ticker===ticker);
            if (!row) return;
            if (row.master) return actions.overview(ticker,opener);
            const {result} = row;
            dialog.innerHTML = `<button type="button" class="sp-close" autofocus aria-label="${t('Close','关闭')}">×</button>
                <p class="sp-tag">${esc(sectorName(row.sector))}</p>
                <h2 id="sp-detail-title">${esc(ticker)} · ${esc(row.name)}</h2>`;
            const description = window.COMPANY_DESCRIPTIONS?.[ticker]?.[zh()?1:0];
            if (description) dialog.innerHTML += `<p class="sp-description">${esc(description)}</p>`;
            dialog.dataset.ticker = ticker;
            const url = window.ReportLinks.share(location.href, ticker, state.language);
            dialog.innerHTML += `<a class="sp-report" href="${esc(url)}" hidden>${t('Read research','阅读研究报告')} · PDF <span aria-hidden="true">→</span></a>
                <a class="sp-summary" href="${esc(url)}" hidden>${t('Research summary','研究摘要')} ↗</a>`;
            if (!result) {
                dialog.innerHTML += `<p class="sp-note">${t('No published target yet.','暂未发布目标价。')}</p>`;
            } else {
                const periods = result.quarters || data.quarters;
                const quarterCells = state.quarters.map(q => {
                    const value = result.targets[periods.indexOf(q)];
                    return `<span class="${q===state.horizon?'sp-selected':''}">
                        ${esc(quarter(q))}<b>${Number.isFinite(value)?'$'+money(value*state.factor):'—'}</b></span>`;
                });
                dialog.innerHTML += `<p class="sp-note">${t('Research date','研究日期')} ${date(result.date)}${result.priceDate ? ' · '+t('Reference price as of ','参考价日期 ')+date(result.priceDate) : ''} · ${t('Score','评分')} ${result.score}/100</p>
                    <div class="sp-metrics"><span>${t('Reference price','参考价')}<b>$${money(result.reference)}</b></span>
                    <span>${esc(quarter(state.horizon))}<b>${row.target==='—'?'—':'$'+row.target}</b></span>
                    <span>${t('Upside','上涨空间')}<b class="${color(row.upside)}">${signed(row.upside)}</b></span></div>
                    <h3>${t('Weighted targets per share','每股加权目标价')} · USD${state.factor!==1?' × '+state.factor:''}</h3>
                    <div class="sp-quarters">${quarterCells.join('')}</div>
                    <p class="sp-note">${t('Each model estimate covers four quarters starting with the quarter shown. Upside uses the research reference price.',
                        '每项模型估值均以所示季度为起点，覆盖连续四个季度。上涨空间按研究参考价计算。')}</p>`;
            }
            dialog.querySelector('button').onclick=()=>dialog.close();
            updateReportLink();
            dialog.querySelector('.sp-report').onclick = event => {
                if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
                event.preventDefault();
                dialog.close();
                actions.report(ticker);
            };
            dialog.showModal();
            dialog.scrollTop=0;
        }
        let beforeSearch;
        function refresh(next) {
            if (next.query && !beforeSearch) {
                beforeSearch = {sector, coveredOnly, page};
                sector = '';
                coveredOnly = false;
            }
            if (state?.query!==next.query || state?.watchlistOnly!==next.watchlistOnly) page=0;
            if (!next.query && beforeSearch) {
                ({sector, coveredOnly, page} = beforeSearch);
                beforeSearch = null;
            }
            state=next;
            const master=masterByIssuer(state.companies,state.nasdaq);
            const universe=state.nasdaq ? nasdaqCompanies : companies;
            // The Nasdaq seed records retrieval time, not a trading session.
            const baseDate=state.nasdaq ? null : data.asOf;
            const caps=window.HeatMap.indexWeights(universe,state.indexDay,baseDate || '');
            state.capDate=caps ? state.indexDay.asOf : baseDate;
            rows=universe.map(seed=>{
                const item=caps ? {...seed,cap:caps[seed.issuer]} : seed;
                const current=master.get(item.issuer);
                if (current) return {...item,...current,master:true};
                const result=window.ResearchRoster?.indexResult(item.issuer) ?? data.results[item.issuer];
                const i=(result?.quarters || data.quarters).indexOf(state.horizon);
                const price=result?.reference;
                // Standalone models already incorporate their probabilities. Apply only the visitor's selected multiple.
                const target=Number.isFinite(result?.targets[i]) ? result.targets[i]*state.factor : NaN;
                return {...item,ticker:item.issuer,name:translate(item,zh()),result,price,
                    logo:window.COMPANY_LOGOS?.[item.issuer]?.src,
                    target:money(target),upside:price>0 ? (target/price-1)*100 : NaN};
            });
            render();
        }
        function strengthCell(r, key) {
            const value = window.RelativeStrength.formatMove(score(r, key));
            const direction = value.startsWith('+') ? 'sp-up' : value.startsWith('−') ? 'sp-down' : '';
            const short = key === 'week' ? t('1W','1周') : t('1M','1月');
            return `<span role="cell" class="sp-rs ${direction}" data-period="${key}" data-label="${short}">${value}</span>`;
        }
        function rowHtml(r) {
            const symbol=esc(r.ticker), name=esc(r.name), star=state.starred.has(r.ticker);
            const alt=esc(actions.starAction(r.ticker)+' · '+r.ticker);
            const label=r.result ? t('Research reference price','研究参考价') : '';
            return `<div class="sp-row" role="row" data-sp-ticker="${symbol}">
                <div class="sp-identity" role="cell">
                    <button type="button" class="sp-star ${state.portfolioStars.has(r.ticker)?'holding':''}" aria-pressed="${star}" aria-label="${alt}" title="${alt}">${star?'★':'☆'}</button>
                    <button type="button" class="sp-company" aria-haspopup="dialog">
                        ${r.logo?logo(r):monogram(r.ticker)}<span class="sp-id"><strong>${symbol}</strong><small>${name}</small></span>
                    </button>
                </div>
                <span role="cell" class="sp-cap" title="${esc(window.MarketCaps.usd(r.cap,state.language))}">${esc(window.MarketCaps.shortUsd(r.cap) || '—')}</span>
                <span role="cell" title="${label}">${money(r.price)}${r.result?'<sup>†</sup>':''}</span>
                <span role="cell" class="${r.custom?'sp-custom':''}">${esc(r.target)}</span>
                <span role="cell" class="${color(r.upside)}">${signed(r.upside)}</span>
                ${strengthCell(r,'week')}${strengthCell(r,'month')}
            </div>`;
        }
        function render() {
            const covered = row => !!(row.master || row.result);
            const count = rows.filter(covered).length;
            const eligible = rows.filter(r => (!state.watchlistOnly || state.starred.has(r.ticker))
                && state.allowed(r.ticker, r.cap) && (!state.matches || state.matches.has(r.ticker)));
            if (state.heatmap) {
                heat ??= window.HeatMap.create(actions.heatHost, {open, sectorName, quarter, date, selectIndex:actions.selectIndex, reportOrder:actions.reportOrder});
                if (dialog.open) updateReportLink();
                heat.refresh(eligible, state, strength);
                return;
            }
            const filtered = eligible.filter(r => (!sector || r.sector===sector) && (!coveredOnly || covered(r)));
            const key=r=>isRS(sort)?score(r,sort):sort==='target'?Number(r.target.replaceAll(',','')):r[sort];
            filtered.sort((a,b)=>{
                const x=key(a),y=key(b);
                if(sort==='ticker') return x.localeCompare(y)*(asc?1:-1);
                if(Number.isFinite(x)!==Number.isFinite(y)) return Number.isFinite(x)?-1:1;
                return (Number.isFinite(x) ? (x-y)*(asc?1:-1) : 0) || a.ticker.localeCompare(b.ticker);
            });
            actions.reportOrder(filtered.map(r => r.ticker));
            if (dialog.open) updateReportLink();
            state.resultCount(filtered.length);
            const pages=Math.ceil(filtered.length/size);
            page=Math.max(0,Math.min(page,pages-1));
            const start=page*size, visible=filtered.slice(start,start+size);
            const capLabel=t('Market cap','市值');
            const headers={ticker:t('Stock','股票'),cap:t('<span class="sp-cap-long">Mkt cap</span><span class="sp-cap-short">Cap</span>','市值'),
                price:t('Price','股价'),target:t('Target','目标价'),upside:t('Upside','上涨空间'),
                week:t('1W RS','1周 RS'),month:t('1M RS','1月 RS')};
            const rsDate = strength ? date(strength.asOf) : strength === undefined ? t('Loading…','加载中…') : t('Unavailable','暂无数据');
            const rsInfo = t('Stock performance relative to QQQ over 5 and 21 completed trading sessions, in USD.',
                '以美元计价，比较股票与 QQQ 在最近 5 个和 21 个完整交易日的相对表现。');
            const title=t('S&amp;P 500','标普500');
            const focus=document.activeElement;
            const restore=host.contains(focus) && (focus.closest('[data-sp-ticker]')?.dataset.spTicker || focus.dataset.sort || focus.id);
            const control=focus.classList.contains('sp-company') ? '.sp-company' : '.sp-star';
            host.innerHTML=`<div class="sp-top">
                <div class="sp-coverage"><h2>${title}</h2>
                    <span class="sp-progress">${count} / ${companies.length} ${t('covered','已覆盖')}<i style="--done:${100*count/companies.length}%"></i></span>
                </div>
                <div class="sp-tools">
                    <button id="sp-covered" title="${t('Only show companies with coverage','仅显示已覆盖的公司')}" type="button" aria-pressed="${coveredOnly}">${t('Covered','已覆盖')}</button>
                    <select id="sp-sector" aria-label="${t('Sector','板块')}"><option value="">${t('All sectors','全部板块')}</option>
                        ${Object.keys(sectors).map(s=>`<option value="${s}" ${sector===s?'selected':''}>${sectorName(s)}</option>`).join('')}
                    </select>
                </div>
            </div>
            <div class="sp-note sp-context"><span>USD · ${esc(quarter(state.horizon))} ${t('model targets','模型目标价')}${state.factor!==1?' × '+state.factor:''} · † ${t('Research reference price','研究参考价')}</span>
                <span class="sp-date" title="${rsInfo}">${t('RS vs QQQ','相对 QQQ 强度')} · ${rsDate}</span>
                <span>${t('Market caps as of','市值截至')} ${date(state.capDate)}</span></div>
            <div class="sp-grid" role="table" aria-label="${title}">
                <div class="sp-row sp-head" role="row">${Object.entries(headers).map(([id,name])=>
                    `<div role="columnheader" ${isRS(id)?'class="sp-rs" title="'+rsInfo+'"':''} ${sort===id?'aria-sort="'+(asc?'ascending':'descending')+'"':''}><button type="button" data-sort="${id}" ${id==='cap'?'aria-label="'+capLabel+'"':''}>${name}</button></div>`).join('')}</div>
                <div class="sp-body" role="rowgroup">${visible.map(rowHtml).join('')}</div>
            </div>
            ${visible.length?'':`<p class="sp-empty">${t('No companies match these filters.','没有符合筛选条件的公司。')}</p>`}
            <div class="sp-pager" ${pages<2?'hidden':''}>
                <button type="button" id="sp-prev" ${!page?'disabled':''}>‹ ${t('Previous','上一页')}</button>
                <span role="status">${start+1}–${start+visible.length} / ${filtered.length}</span>
                <button type="button" id="sp-next" ${page===pages-1?'disabled':''}>${t('Next','下一页')} ›</button>
            </div>`;
            if (restore) {
                const id=CSS.escape(restore);
                const el=host.querySelector(`#${id}, [data-sort="${id}"], [data-sp-ticker="${id}"] ${control}`);
                el?.focus({preventScroll:true});
            }
        }
        host.addEventListener('change',e=>{
            if (e.target.id==='sp-sector') { sector=e.target.value; page=0; render(); }
        });
        host.addEventListener('click',e=>{
            const b=e.target.closest('button');
            if(!b) return;
            const ticker=b.closest('[data-sp-ticker]')?.dataset.spTicker;
            if(ticker) {
                if(b.classList.contains('sp-star')) actions.toggleWatchlist(ticker);
                else open(ticker,b);
                return;
            }
            if(b.dataset.sort) {
                asc=sort===b.dataset.sort ? !asc : b.dataset.sort==='ticker';
                sort=b.dataset.sort;
                page=0;
            } else if(b.id==='sp-covered') {coveredOnly=!coveredOnly;page=0;}
            else {
                page+=b.id==='sp-next'?1:-1;
                host.focus({preventScroll:true});
                host.scrollIntoView({block:'start'});
            }
            render();
        });
        return {refresh,open,setStrength,leaveMap(){heat?.leave();},hide(){if(dialog.open) dialog.close();}};
    }
    function companyName(ticker,lang) {
        const item = member(ticker) || member(ticker,true);
        return item ? translate(item,lang === 'zh-CN') : ticker;
    }
    window.SP500={member,search,create,monogram,companyName};
})();
