// Featured comparisons are complete HTML. Custom pairs use the public report templates.
(() => {
    'use strict';
    const form = document.querySelector('.pickers');
    const pair = document.querySelector('.pair');
    const status = document.getElementById('pair-status');
    const dates = document.getElementById('feed-dates');
    const zh = document.documentElement.lang === 'zh-CN';
    const t = (en,cn)=>zh?cn:en;
    const [left,right] = form.querySelectorAll('select');
    const directory = window.ComparisonDirectory;
    if (directory) {
        for (const select of [left,right]) {
            const fragment = document.createDocumentFragment();
            fragment.append(new Option(t('Select stock','选择股票'),''));
            for (const [ticker,en,cn] of directory.companies) {
                fragment.append(new Option(ticker+' · '+t(en,cn),ticker));
            }
            select.replaceChildren(fragment);
        }
    }
    const options = new Set(Array.from(left.options,o=>o.value).filter(Boolean));
    const args = new URLSearchParams(location.search);
    const cards = () => [...pair.querySelectorAll('.pair-stock')];
    const selected = cards().map(el=>el.dataset.ticker);
    const [a,b] = selected.length ? selected : ['a','b'].map(k=>(args.get(k)||'').toUpperCase());
    const index = new URL(form.action);
    const paths = new Set(Array.from(document.querySelectorAll('#pairs a'),a=>a.pathname));
    for(const row of directory?.rows || []) paths.add(row.path+(zh?'zh/':''));
    function destination(a,b) {
        for (const [x,y] of [[a,b],[b,a]]) {
            const path = '/research/compare/'+x.toLowerCase()+'-vs-'+y.toLowerCase()+'/'+(zh?'zh/':'');
            if (paths.has(path)) return path;
        }
        return index.pathname+'?'+new URLSearchParams({a,b});
    }
    if (directory && !selected.length && options.has(a) && options.has(b)) {
        const url=destination(a,b);
        if(paths.has(url)) {location.replace(url);return;}
    }
    // Keep the existing static links and their permanent URLs as a fallback.
    // Build the rest against the current report picker, using the same business
    // lines and issuer aliases as Similar Stocks. Only open reports on demand.
    async function featuredPairs() {
        const grid = document.getElementById('pairs');
        const originals = directory?.originals || [...grid.querySelectorAll('a')].map(link =>
            link.textContent.trim().split(/\s+(?:vs|对比)\s+/));
        let rows=directory?.rows;
        if (!rows) {
            await Promise.all([import('/sp500-data.js'),import('/sp500-industries.js')]);
            await import('/similar-stocks.js');
            rows=window.SimilarStocks.comparisons(options, originals);
        }
        if (!rows.length) return;

        const labels = new Map([...left.options].map(o => [o.value, o.textContent]));
        const local = g => t(g.en, g.zh);
        const normalize = s => s.normalize('NFKC').toLowerCase().trim();
        const industries = new Map();
        const featured = new Set(originals.map(([x,y]) => x+'|'+y));
        const visited = new Set();
        const chosen = new Set([a,b].filter(ticker => options.has(ticker)));
        const related = [], picks = [], examples = [], remaining = [];
        for (const row of rows) {
            const {a:x, b:y, groups} = row;
            for (const g of groups) industries.set(g.en, local(g));
            row.text = normalize([labels.get(x), labels.get(y),
                ...groups.flatMap(g => [g.en, g.zh])].join(' '));
            // Put relevant alternatives first on a stock or pair page. On the
            // directory, mix the original picks with different business lines.
            const key = groups[0]?.en;
            if (chosen.has(x) !== chosen.has(y)) related.push(row);
            else if (featured.has(x+'|'+y)) picks.push(row);
            else if (!visited.has(key)) {
                visited.add(key);
                examples.push(row);
            } else remaining.push(row);
        }
        const ordered = [...related];
        // Similar Stocks is ordered by industry. Sample across that order
        // so the first screen spans several industries as well.
        const stride = Math.max(1, Math.ceil(examples.length / Math.max(1,picks.length)));
        picks.forEach((pick,i) => {
            ordered.push(pick);
            if (examples[i*stride]) ordered.push(examples[i*stride]);
        });
        ordered.push(...examples.filter((_,i)=>!picks.length || i%stride), ...remaining);

        const heading = grid.previousElementSibling;
        const toolbar = document.createElement('div');
        toolbar.className = 'pair-toolbar';
        const count = document.createElement('span');
        count.className = 'pair-count';
        count.setAttribute('role','status');
        const search = document.createElement('input');
        search.type = 'search';
        search.placeholder = t('Search by ticker, company or industry','搜索股票代码、公司或行业');
        search.setAttribute('aria-label',t('Search featured comparisons','搜索精选对比'));
        search.autocomplete = 'off';
        search.spellcheck = false;
        const industry = document.createElement('select');
        industry.setAttribute('aria-label',t('Filter by industry','按行业筛选'));
        industry.add(new Option(t('All industries','全部行业'),''));
        const collator = new Intl.Collator(document.documentElement.lang);
        for (const [key,label] of [...industries].sort((x,y) => collator.compare(x[1],y[1]))) {
            industry.add(new Option(label,key));
        }
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = t('Clear','清除');
        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'pair-more';
        for (const control of [search,industry,next]) control.setAttribute('aria-controls','pairs');
        const empty = document.createElement('p');
        empty.className = 'pair-empty';
        empty.textContent = t('No pairs found. Try another stock or industry.','没有找到匹配的组合，请尝试其他股票或行业。');
        heading.append(' ',count);
        toolbar.append(search,industry,reset);
        grid.before(toolbar);
        grid.after(empty,next);

        let results, shown;
        const batch = 60;
        function showMore(focus) {
            const fragment = document.createDocumentFragment();
            for (const row of results.slice(shown,shown+batch)) {
                const {a:x,b:y,groups} = row;
                const group = groups.find(g=>g.en===industry.value) || groups[0];
                const link = document.createElement('a');
                link.href = destination(x,y);
                link.title = labels.get(x)+t(' vs ',' 对比 ')+labels.get(y);
                link.setAttribute('aria-label',link.title);
                const tickers = document.createElement('b');
                const vs = document.createElement('span');
                vs.textContent = t('vs','对比');
                if (x.length+y.length > 14) tickers.className = 'long-pair';
                tickers.append(x,vs,y);
                const name = document.createElement('small');
                name.textContent = group ? local(group) : t('Featured','精选');
                link.append(tickers,name);
                fragment.append(link);
            }
            const first = fragment.firstElementChild;
            shown += fragment.childElementCount;
            grid.append(fragment);
            next.hidden = shown >= results.length;
            next.textContent = t('Show more','显示更多')+' · '+shown.toLocaleString()+' / '+results.length.toLocaleString();
            if (focus) first?.focus();
        }
        function filter() {
            const query = normalize(search.value);
            const terms = query.replace(/对比|\bvs\b\.?/g,' ').split(/\s+/).filter(Boolean);
            const tickers = terms.map(word=>word.toUpperCase());
            const exact = tickers.every(ticker=>options.has(ticker));
            results = ordered.filter(row => {
                if (industry.value && !row.groups.some(g=>g.en===industry.value)) return false;
                if (exact) return tickers.every(symbol=>row.a===symbol || row.b===symbol);
                return terms.every(word=>row.text.includes(word));
            });
            const browsing = !query && !industry.value;
            const pagination = document.querySelector('.pair-pages');
            if (pagination) pagination.hidden = !browsing;
            // Direct links to numbered pages keep the same items as their HTML.
            if (browsing && Number(grid.dataset.page)>1) {
                const start=(Number(grid.dataset.page)-1)*batch;
                results=ordered.slice(start,start+batch);
            }
            shown = 0;
            reset.disabled = !search.value && !industry.value;
            count.textContent = results.length.toLocaleString()+t(' pairs',' 组');
            empty.hidden = !!results.length;
            grid.replaceChildren();
            showMore(false);
        }
        next.addEventListener('click',()=>showMore(true));
        reset.addEventListener('click',()=>{
            search.value = industry.value = '';
            filter();
            search.focus();
        });
        search.addEventListener('input',filter);
        industry.addEventListener('change',filter);
        filter();
    }
    featuredPairs().catch(() => { /* Offline or incomplete group data keeps the original links. */ });

    const lock = () => {
        for (const option of right.options) option.disabled = !!option.value && option.value===left.value;
        if (right.value===left.value) right.value = '';
    };
    left.addEventListener('change',lock);
    form.addEventListener('submit',e=>{
        e.preventDefault();
        if(options.has(left.value) && options.has(right.value) && left.value!==right.value) {
            location.assign(destination(left.value,right.value));
        }
    });
    if (options.has(a)) left.value=a;
    if (options.has(b)) right.value=b;
    lock();
    const format = window.RelativeStrength.formatMove;
    const brief=document.querySelector('.pair-brief');
    function updateBrief(keys) {
        if(!brief) return;
        const values=cards().map(card=>{
            const row={ticker:card.dataset.ticker};
            for (const key of keys) row[key]=card.querySelector('[data-stat="'+key+'"]').valueAsPercent;
            return row;
        });
        const summary=ComparisonFacts.summary(values,brief.dataset.focus,zh);
        for(const key of keys) {
            const line=brief.querySelector('[data-finding="'+key+'"]');
            line.hidden=!summary[key];
            line.textContent=summary[key]||'';
        }
    }
    function move(card,key,n) {
        const node = card.querySelector('[data-stat="'+key+'"] b');
        node.parentElement.valueAsPercent=n;
        node.textContent=key==='day' && Number.isFinite(n)
            ? (n>0?'+':n<0?'−':'')+Math.abs(n).toFixed(2)+'%' : format(n);
        node.classList.toggle('up', Number.isFinite(n)&&n>0);
        node.classList.toggle('down', Number.isFinite(n)&&n<0);
    }
    const stamp = text => {
        const label=document.createElement('span');
        label.textContent=text;
        dates.append(label);
    };
    async function fetchJson(url) {
        const res=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(12000)});
        if(!res.ok || res.status===204) throw Error('Unavailable');
        return res.json();
    }
    async function strength() {
        const feed=RelativeStrength.scoreSet(await fetchJson('/.netlify/functions/relative-strength'));
        for(const card of cards()){
            const row=feed.scores.get(card.dataset.ticker);
            for(const key of ['week','month']) move(card,key,row?.[key]);
        }
        updateBrief(['week','month']);
        dates.querySelector('[data-snapshot="strength"]')?.remove();
        stamp('RS · '+feed.asOf);
    }
    function quote(raw,unit) {
        if(window.ComparisonFacts) return ComparisonFacts.quote(raw,unit);
        if(typeof raw!=='string') return null;
        const m=raw.match(/^(\$|[A-Za-z]{3} )(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/);
        if(!m) return null;
        const code=m[1]==='$'?'USD':m[1]==='GBp '?'GBX':m[1].trim();
        const price=Number(m[2].replaceAll(',','')+'.'+(m[3]||'0'));
        return unit===code && price>0 ? price : null;
    }
    async function prices() {
        const live=await fetchJson('https://raw.githubusercontent.com/TalentedTom/1amInvesting/refs/heads/live-prices/live.json');
        if(!live?.tickers || !Number.isFinite(Date.parse(live.ts))) throw Error('Missing quotes');
        let usedIndex=false, usedQuote=false;
        for(const card of cards()){
            const {ticker,unit,target}=card.dataset;
            const raw=live.tickers[ticker]?.price;
            const price=quote(raw,unit);
            if(price && !card.dataset.reference){
                usedQuote=true;
                card.querySelector('[data-stat=price] b').textContent=price.toLocaleString('en-US',{maximumFractionDigits:6});
                if(target!=='') move(card,'upside',(Number(target)/price-1)*100);
            }
            let cap = live.market_caps?.currency==='USD' ? MarketCaps.impliedUsd(live.market_caps.tickers?.[ticker],raw) : null;
            if(!cap && MarketCaps.valid(live.index_day?.caps?.[ticker])){
                cap=live.index_day.caps[ticker];
                usedIndex=true;
            }
            if(cap) card.querySelector('[data-stat=cap] b').textContent=MarketCaps.shortUsd(cap);
            let change=live.index_day?.changes?.[ticker];
            const pct=live.tickers[ticker]?.change_pct;
            if(price && typeof pct==='string' && /^[+−-]?\d+(\.\d+)?%$/.test(pct)){
                change=Number(pct.slice(0,-1).replace('−','-'));
                usedQuote=true;
            } else if(Number.isFinite(change)) usedIndex=true;
            move(card,'day',change);
        }
        if (cards().every(card=>Number.isFinite(card.querySelector('[data-stat="upside"]').valueAsPercent))) updateBrief(['upside']);
        if(usedQuote) dates.querySelector('[data-snapshot="quotes"]')?.remove();
        if(usedQuote) stamp(t('Quote feed · ','行情更新 · ')+new Date(live.ts).toLocaleString(zh?'zh-CN':'en-US',
            {timeZone:'America/Toronto',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+' ET');
        if(usedIndex) dates.querySelector('[data-snapshot="index"]')?.remove();
        if(usedIndex) stamp(t('Index data · ','指数数据 · ')+live.index_day.asOf);
    }
    async function load(ticker){
        const response=await fetch('/r/'+encodeURIComponent(ticker.toLowerCase())+'/'+(zh?'zh/':''));
        if(!response.ok) throw Error('Missing report');
        const doc=new DOMParser().parseFromString(await response.text(),'text/html');
        const panel=doc.querySelector('#peer')?.content.querySelector('.pair-stock');
        if(panel?.dataset.ticker!==ticker) throw Error('Mismatched report');
        return document.importNode(panel,true);
    }
    async function init(){
        if(!selected.length){
            const params = new URLSearchParams();
            if(options.has(a)) params.set('a',a);
            if(options.has(b)) params.set('b',b);
            for(const flag of document.querySelectorAll('a.flag-btn')) flag.search=params.toString();
            if(!a && !b) return;
            if(!options.has(a) || (b && (!options.has(b)||a===b))){
                status.textContent=t('Choose two different stocks with reports.','请选择两只有研究报告的不同股票。');
                return;
            }
            if(!b) return;
            status.textContent=t('Loading reports…','正在加载研究报告…');
            pair.replaceChildren(...await Promise.all([load(a),load(b)]));
            status.textContent='';
            document.querySelector('main h1').textContent = a+t(' vs ',' 对比 ')+b;
            document.querySelector('main .lead').hidden=true;
            document.title = document.querySelector('main h1').textContent+' | 1amInvesting';
        }
        const panels=cards();
        // Keep the comparison controls and the current pair together after a back navigation.
        window.addEventListener('pageshow',event=>{
            if(!event.persisted) return;
            left.value=a;
            right.value=b;
            lock();
        });
        const quarters=panels.map(c=>[...c.querySelectorAll('li[data-quarter]')]);
        for(const li of quarters[0]){
            const other=quarters[1].find(x=>x.dataset.quarter===li.dataset.quarter);
            if(other && [li,other].every(row=>row.querySelector('b').textContent==='—')) {
                li.hidden=other.hidden=true;
            }
        }
        for(const c of panels) {
            if(!c.querySelector('li[data-quarter]:not([hidden])')) c.querySelector('ul').parentElement.hidden=true;
            const stat=c.querySelector('[data-stat=upside]');
            const basis=stat.querySelector('b').dataset.percent;
            if(basis!==undefined) stat.valueAsPercent=Number(basis);
            if(c.dataset.reference && c.dataset.target)
                move(c,'upside',(Number(c.dataset.target)/Number(c.dataset.reference)-1)*100);
        }
        strength().catch(()=>{if(!dates.querySelector('[data-snapshot="strength"]')) stamp(t('RS unavailable','相对强度暂无数据'));});
        prices().catch(()=>{if(!dates.querySelector('[data-snapshot="quotes"]')) stamp(t('Quotes unavailable','行情暂无数据'));});
    }
    init().catch(()=>{status.textContent=t('Could not load this pair. Please try again.','无法加载对比数据，请重试。');});
})();
