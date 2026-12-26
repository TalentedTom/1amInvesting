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
    const options = new Set(Array.from(left.options,o=>o.value).filter(Boolean));
    const args = new URLSearchParams(location.search);
    const cards = () => [...pair.querySelectorAll('.pair-stock')];
    const selected = cards().map(el=>el.dataset.ticker);
    const [a,b] = selected.length ? selected : ['a','b'].map(k=>(args.get(k)||'').toUpperCase());
    const index = new URL(form.action);
    const paths = new Set(Array.from(document.querySelectorAll('#pairs a'),a=>a.pathname));
    function destination(a,b) {
        for (const [x,y] of [[a,b],[b,a]]) {
            const path = '/research/compare/'+x.toLowerCase()+'-vs-'+y.toLowerCase()+'/'+(zh?'zh/':'');
            if (paths.has(path)) return path;
        }
        return index.pathname+'?'+new URLSearchParams({a,b});
    }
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
    function move(card,key,n) {
        const node = card.querySelector('[data-stat="'+key+'"] b');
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
        stamp('RS · '+feed.asOf);
    }
    function quote(raw,unit) {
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
                if(target) move(card,'upside',(Number(target)/price-1)*100);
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
        if(usedQuote) stamp(t('Quote feed · ','行情更新 · ')+new Date(live.ts).toLocaleString(zh?'zh-CN':'en-US',
            {timeZone:'America/Toronto',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+' ET');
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
            if(c.dataset.reference && c.dataset.target)
                move(c,'upside',(Number(c.dataset.target)/Number(c.dataset.reference)-1)*100);
        }
        strength().catch(()=>stamp(t('RS unavailable','相对强度暂无数据')));
        prices().catch(()=>stamp(t('Quotes unavailable','行情暂无数据')));
    }
    init().catch(()=>{status.textContent=t('Could not load this pair. Please try again.','无法加载对比数据，请重试。');});
})();
