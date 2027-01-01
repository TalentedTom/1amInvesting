// Netlify build step. Inputs are the existing public library, report templates
// and market feeds. Generate only in a clean deploy directory after accounts.
const fs = require('node:fs');
const path = require('node:path');
const {create} = require('../similar-stocks.js');
const facts = require('../comparison-facts.js');
const caps = require('../market-caps.js');
const {scoreSet} = require('../relative-strength.js').RelativeStrength;
const site='https://www.1aminvesting.com';
const home='/research/compare/';
const feeds={strength:site+'/.netlify/functions/relative-strength',
    quotes:'https://raw.githubusercontent.com/TalentedTom/1amInvesting/refs/heads/live-prices/live.json'};
const langs=['en','zh-CN'];
const local=(url,zh)=>url+(zh?'zh/':'');
const both=url=>({en:site+url,'zh-CN':site+url+'zh/'});
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const json=obj=>JSON.stringify(obj).replace(/</g,'\\u003c');
function check(ok,what){ if(!ok) throw Error('Comparison build: '+what); }
function replace(s,pattern,value){
    check(s.match(pattern),'missing template element '+pattern);
    return s.replace(pattern,()=>value);
}
function data(filename){
    return JSON.parse(fs.readFileSync(path.resolve(__dirname,'..',filename),'utf8').split(/^[^=]*=/)[1].trim().replace(/;$/,''));
}
async function marketFeeds(){
    async function get(key,parse){
        try{
            const res=await fetch(feeds[key],{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(12000)});
            check(res.ok && res.status===200,key+' HTTP '+res.status);
            return parse(await res.json());
        }catch(error){
            console.warn('Comparison snapshot unavailable:',key,error.message.slice(0,95));
            return null;
        }
    }
    const [strength,quotes]=await Promise.all([get('strength',scoreSet),get('quotes',live=>{
        check(live?.tickers && Number.isFinite(Date.parse(live.ts)) && Date.parse(live.ts)<=Date.now()+60000,'quote timestamp');
        return live;
    })]);
    return {strength,quotes};
}
function record(profile, panel, feed, focus){
    const {ticker,currency}=profile;
    // Use the same calendar as the comparison panel, even when a ticker has gaps.
    const visible=new Set(Array.from(panel.matchAll(/data-quarter="([^"]+)"/g),m=>m[1]));
    const targets=profile.targets.filter(item=>visible.has(item.quarter));
    const attr=k=>panel.match(new RegExp('data-'+k+'="([^"]*)"'))?.[1];
    check(attr('ticker')===ticker && (currency||'')===attr('unit'),'profile mismatch '+ticker);
    const target=attr('target') ? Number(attr('target')) : null;
    const ref=Number(attr('reference'))||null;
    const current=targets.find(item=>item.quarter===focus);
    check(target===null || (Number.isFinite(target) && current && Math.abs(current.value-target)<.011),'target mismatch '+ticker);
    const live=feed.quotes, raw=live?.tickers[ticker], rs=feed.strength?.scores.get(ticker);
    const price=ref || facts.quote(raw?.price,currency);
    const cap=live?.market_caps?.currency==='USD' && caps.impliedUsd(live.market_caps.tickers?.[ticker],raw?.price);
    const capUsd=caps.valid(cap)?cap:live?.index_day?.caps?.[ticker];
    const change=raw?.change_pct;
    const day=facts.quote(raw?.price,currency) && typeof change==='string' && /^[+−-]?\d+(\.\d+)?%$/.test(change) ?
        Number(change.slice(0,-1).replace('−','-')) : live?.index_day?.changes?.[ticker];
    return {...profile,targets,target,price,price_basis:ref?'research_reference':price?'published_quote':null,
        price_as_of:price&&!ref?live.ts:null,upside:facts.upside(target,price),
        week:rs?.week??null,month:rs?.month??null,
        day:Number.isFinite(day)?day:null,market_cap_usd:caps.valid(capUsd)?capUsd:null};
}
function timing(a,b,focus,zh){
    const q=Number(focus[1]),y=Number(focus.slice(3));
    const previous=`Q${q===1?4:q-1} ${q===1?y-1:y}`;
    const pct=x=>facts.upside(x.target,x.targets.find(t=>t.quarter===previous)?.value);
    const values=[a,b].map(r=>({key:r.ticker,value:pct(r)})).filter(v=>v.value!==null);
    if (!values.length) return zh?'缺少可比的上季度正值目标价，无法计算环比变化。':'A positive target for the prior quarter is needed to measure the change.';
    const moves=values.map(v=>v.key+' '+facts.percent(v.value)).join(zh?'，':' · ');
    const time=values.length===2 && Math.abs(values[0].value)!==Math.abs(values[1].value)
        ? values[Math.abs(values[0].value)>Math.abs(values[1].value)?0:1].key : '';
    const risk=time?(zh?`${time} 的目标价对预测季度的选择更敏感。`:`${time}’s target is more sensitive to a one-quarter shift in the forecast horizon.`):'';
    const quarter=s=>s.replace(/Q(\d) (\d+)/,'$2年第$1季度');
    return zh?`从${quarter(previous)}到${quarter(focus)}，模型目标价的变化为 ${moves}。${risk}`:
        values.map(({key,value})=>`${key}’s ${focus} model target is ${value===0?'unchanged from':Math.abs(value).toFixed(1)+'% '+(value>0?'above':'below')} its ${previous} target.`).concat(risk).join(' ').trim();
}
function synopsis(a,b,focus,zh){
    const name=zh?'zh-CN':'en';
    const business=[a,b].map(r=>r.summaries[name]?r.ticker+' · '+r.summaries[name]:'').filter(Boolean);
    const ranges=[];
    for (const row of [a,b]) {
        const path=row.targets.filter(v=>Number.isFinite(v.value)).sort((x,y)=>x.value-y.value);
        if (path.length<2 || path[0].value===path.at(-1).value) continue;
        const label=o=>{
            const amount=row.currency+' '+o.value.toLocaleString('en-US',{maximumFractionDigits:6});
            return zh?o.quarter.replace(/Q(\d) (\d+)/,'$2年第$1季度')+'的 '+amount:amount+' in '+o.quarter;
        };
        ranges.push(zh?`${row.ticker} 的季度目标价最低为${label(path[0])}，最高为${label(path.at(-1))}。`:
            `${row.ticker}’s quarterly targets range from ${label(path[0])} to ${label(path.at(-1))}.`);
    }
    const notes=[];
    if(a.currency!==b.currency) notes.push(zh?'两只股票的计价币种不同，汇率波动可能影响实际收益。':
        'The listings use different currencies. Exchange rates can change realized returns.');
    if(a.price_basis && b.price_basis && a.price_basis!==b.price_basis) notes.push(zh?
        '一方采用研究参考价，另一方采用市场报价，两者的时点可能不同。':
        'One estimate uses a research reference price and the other uses a market quote. Their dates may differ.');
    if(a.model_date && b.model_date && a.model_date!==b.model_date) notes.push(zh?
        `两份模型的日期分别为 ${a.model_date} 和 ${b.model_date}。`:
        `The models are dated ${a.model_date} and ${b.model_date}, respectively.`);
    return {...facts.summary([a,b],focus,zh),timing:timing(a,b,focus,zh),business,ranges,notes};
}
function stamp(feed){
    const rs=feed.strength;
    return {benchmark:'QQQ',relative_strength_currency:'USD',week_sessions:5,month_sessions:21,
        week_start:rs?.weekStart??null,month_start:rs?.monthStart??null,rs_as_of:rs?.asOf??null,
        quote_feed_at:feed.quotes?.ts??null,index_as_of:feed.quotes?.index_day?.asOf??null};
}
function card(panel,row){
    const values={week:facts.percent(row.week),month:facts.percent(row.month),
        day:row.day===null?'—':(row.day>0?'+':'')+row.day.toFixed(2)+'%',
        cap:row.market_cap_usd?caps.shortUsd(row.market_cap_usd):'—',upside:facts.percent(row.upside)};
    if(row.price) values.price=row.price.toLocaleString('en-US',{maximumFractionDigits:6});
    for (const [key,value] of Object.entries(values)){
        const tag=new RegExp('(data-stat="'+key+'"><span>[^<]*</span>)<b>[^<]*</b>');
        check(tag.test(panel),'stat '+key);
        const sign=['week','month','upside','day'].includes(key)&&row[key] ? (row[key]>0?'up':'down'):'';
        const basis=key==='upside'&&row.upside!==null?' data-percent="'+row.upside+'"':'';
        panel=panel.replace(tag,(_,start)=>start+'<b'+basis+' class="'+sign+'">'+esc(value)+'</b>');
    }
    return panel;
}

function link(row,zh){
    return `<a href="${local(row.path,zh)}">${esc(row.a)} <span>${zh?'对比':'vs'}</span> ${esc(row.b)}</a>`;
}
function brief(summary,focus,zh){
    const t=(en,cn)=>zh?cn:en;
    const lines=['upside','week','month'].map(k=>`<p data-finding="${k}"${summary[k]?'':' hidden'}>${esc(summary[k]||'')}</p>`).join('');
    return `<section class="pair-brief" data-focus="${focus}"><h2>${t('Comparison at a glance','对比要点')}</h2>
<div class="pair-findings">${lines}</div>
<p>${esc(summary.timing)}</p>
${summary.notes.length?'<small>'+esc(summary.notes.join(' '))+'</small>':''}
<details><summary>${t('Business differences, assumptions and risks','业务差异、估值假设与风险')}</summary>
${[...summary.business,...summary.ranges].map(text=>'<p>'+esc(text)+'</p>').join('')}
<p>${t('Each target uses the company’s published base case. Upside is the target divided by the displayed price, minus one. Percentage changes between quarters describe the target path within the same forecast. Earnings, valuation multiples and timing can change. See each report for its assumptions.',
'目标价采用各公司的基准情景。上涨空间为目标价除以所列股价再减一。季度间的变化反映同一份模型的目标价走势。盈利、估值倍数和业绩兑现时间都可能变化，具体假设见两份研究报告。')}</p></details></section>`;
}
function shell(template,slug,title,description,zh,extra,alternate){
    const url=site+local(slug,zh), lang=langs[+zh];
    const head=template.match(/<script type="application\/ld\+json">(.*?)<\/script>/);
    check(head,'structured data');
    const old=JSON.parse(head[1]);
    const crumb=old.breadcrumb.itemListElement;
    if(slug!==home) crumb.push({'@type':'ListItem',position:crumb.length+1,name:title,item:url});
    delete old.mainEntity;
    const doc={...old,'@type':'WebPage','@id':url+'#page',name:title,description,url,inLanguage:lang,...extra};
    let html=replace(template,/<script type="application\/ld\+json">.*?<\/script>/,
        `<script type="application/ld+json">${json(doc)}</script>`+(alternate?`\n<link rel="alternate" type="application/json" href="${alternate}">`:''));
    html=replace(html,/<title>.*?<\/title>/,'<title>'+esc(title)+'</title>');
    html=html.replace(/(<meta (?:property|name)="(?:description|og:description|twitter:description)" content=")[^"]*/g,(_,s)=>s+esc(description))
        .replace(/(<meta (?:property|name)="(?:og:title|twitter:title)" content=")[^"]*/g,(_,s)=>s+esc(title))
        .replace(/(<link rel="canonical" href="|<meta property="og:url" content=")[^"]*/g,(_,s)=>s+url)
        .replace(/(<(?:link|a) [^>]*?hreflang="(en|zh-CN|x-default)"[^>]*?href=")[^"]*/g,(_,s,l)=>s+(s.startsWith('<a')?'':site)+local(slug,l==='zh-CN'));
    return html;
}
function build(root,feed){
    const file=f=>path.join(root,f);
    const read=f=>fs.readFileSync(file(f),'utf8');
    const put=(f,s)=>{fs.mkdirSync(path.dirname(file(f)),{recursive:true});fs.writeFileSync(file(f),s)};
    const catalog=JSON.parse(read('/research/catalog.json'));
    const original=catalog.featured_comparisons.map(r=>r.tickers);
    const available=new Set(catalog.companies.map(c=>c.ticker));
    const groups=create(data('sp500-industries.js'),data('sp500-data.js').companies.map(row=>row[0]));
    const rows=groups.comparisons(available,original);
    const paths=new Set(), bySymbol=new Map(), companies=new Map();
    const templates=langs.map((_,i)=>read(local(home,i)+'index.html'));
    const focus=templates[0].match(/Upside compares the (Q[1-4] \d{4}) target/)?.[1];
    check(focus,'missing comparison horizon');
    const meta=stamp(feed);
    for (const row of rows){
        check([row.a,row.b].every(x=>/^[A-Z0-9][A-Z0-9.-]*$/.test(x)),'ticker');
        row.path=home+row.a.toLowerCase()+'-vs-'+row.b.toLowerCase()+'/';
        check(!paths.has(row.path),'duplicate path '+row.path);
        paths.add(row.path);
        for (const symbol of [row.a,row.b]){
            if(!bySymbol.has(symbol)) bySymbol.set(symbol,[]);
            bySymbol.get(symbol).push(row);
        }
    }
    check(rows.length>=original.length && paths.size<20000,'unexpected number of pairs');
    const unpaired=[...available].filter(s=>!bySymbol.has(s));
    if(unpaired.length) console.info('Custom picker only, check for peer matches:',unpaired.join(' '));
    for(const [ticker,related] of bySymbol){
        const profile=JSON.parse(read('/research/stocks/'+ticker.toLowerCase()+'.json'));
        check(profile.ticker===ticker,'missing public profile '+ticker);
        const panels=[];
        let recordEN;
        for(const [i,l] of langs.entries()){
            const f=local('/r/'+ticker+'/',i)+'index.html';
            const html=read(f);
            const panel=html.match(/<template id="peer">([\s\S]+?)<\/template>/)?.[1];
            check(panel,'missing comparison template '+ticker);
            const row=record(profile,panel,feed,focus);
            if(!i)recordEN=row;
            else check(row.target===recordEN.target && row.price===recordEN.price,'translations '+ticker);
            panels.push(card(panel,row));
            const links=related.map(r=>link(r,i)).filter(s=>!html.includes(s)).slice(0,5);
            if(links.length)put(f,replace(html,/<template id="peer">/,
                `<section class="related-pairs"><h2>${i?'同业对比':'Peer comparisons'}</h2><div class="pair-links">${links.join('')}</div></section><template id="peer">`));
        }
        companies.set(ticker,{profile:recordEN,panels});
    }
    for(const collection of catalog.collections){
        const set=new Set(collection.tickers);
        const matching=rows.filter(r=>set.has(r.a)&&set.has(r.b));
        for(const [i,l] of langs.entries()){
            const f=new URL(collection.pages[l]).pathname+'index.html';
            let html=read(f);
            const extra=matching.map(r=>link(r,i)).filter(s=>!html.includes(s));
            if(!extra.length)continue;
            const related=`<details class="sector-pairs"><summary>${i?'更多同业对比':'More peer comparisons'} (${extra.length})</summary><div class="pair-links">${extra.join('')}</div></details>`;
            put(f,replace(html,/<div class="sector-list">/,related+'<div class="sector-list">'));
        }
    }

    // Hydrate shared picker choices from a single cacheable resource. All
    // company data, links, names and analysis are present in the HTML itself.
    const directory={rows,originals:original,companies:catalog.companies.map(({ticker,names})=>[ticker,names.en,names['zh-CN']])};
    put(home+'directory.js','window.ComparisonDirectory='+json(directory)+';\n');
    const shells=templates.map(t=>{
        const html=replace(t,/<script src="\/research-compare.js" defer><\/script>/,
            '<script src="/comparison-facts.js" defer></script><script src="/research/compare/directory.js" defer></script><script src="/research-compare.js" defer></script>');
        return html.replace(/(<option value="">[^<]*<\/option>)(?:<option value="[^"]+">[^<]*<\/option>)+/g,'$1');
    });
    const indexed=[];
    const pagePath=n=>n===1?home:home+'page/'+n+'/';
    const total=Math.ceil(rows.length/60);
    for(const [i,l] of langs.entries()){
        const t=(en,cn)=>i?cn:en;
        for(let n=1;n<=total;++n){
            const slug=pagePath(n),slice=rows.slice((n-1)*60,n*60);
            const navigation=(p,label)=>`<a href="${local(pagePath(p),i)}">${label}</a>`;
            const links=slice.map(r=>link(r,i)).join('');
            const nav=`<nav class="pair-pages">${n>1?navigation(n-1,t('Previous','上一页')):''}<span>${n} / ${total}</span>${n<total?navigation(n+1,t('Next','下一页')):''}</nav>`;
            const title=t('Stock comparisons','股票对比')+(n>1?' · '+n:'')+' | 1amInvesting';
            const desc=t(`Browse ${rows.length.toLocaleString('en-US')} stock pairs by business, model upside and relative strength against QQQ.`,`浏览 ${rows.length.toLocaleString('en-US')} 组股票的业务、模型上涨空间和相对 QQQ 的强弱表现。`);
            let html=shell(shells[i],slug,title,desc,i,{'@type':'CollectionPage',mainEntity:{'@type':'ItemList',numberOfItems:slice.length,
                itemListElement:slice.map((r,j)=>({'@type':'ListItem',position:j+1,name:r.a+t(' vs ',' 对比 ')+r.b,url:site+local(r.path,i)}))}});
            html=replace(html,/<div class="pair-links" id="pairs">.*?<\/div>/,`<div class="pair-links" id="pairs" data-page="${n}">${links}</div>${nav}`);
            put(local(slug,i)+'index.html',html);
            if(n>1)indexed.push(local(slug,i));
        }
    }

    catalog.featured_comparisons=rows.map(r=>{
        const {path:slug,groups}=r, pair=[companies.get(r.a),companies.get(r.b)];
        const stocks=pair.map(c=>c.profile);
        const pages=both(slug),data=site+slug+'data.json';
        const analysis={};
        for(const [i,l] of langs.entries()){
            const t=(en,cn)=>i?cn:en;
            const summary=analysis[l]=synopsis(...stocks,focus,i);
            const head=r.a+t(' vs ',' 对比 ')+r.b;
            const title=stocks.map(c=>c.names[l]+' ('+c.ticker+')').join(t(' vs ',' 对比 '))+' | 1amInvesting';
            const desc=head+' · '+summary.upside+' '+(summary.month||summary.timing);
            const names=stocks.map(c=>({'@type':'Corporation',tickerSymbol:c.ticker,name:c.names[l],url:c.pages[l]}));
            let html=shell(shells[i],slug,title,desc,i,{about:names,citation:stocks.map(c=>c.pdf),isBasedOn:stocks.map(c=>c.pages[l])},data);
            html=replace(html,/<h1>.*?<\/h1><p class="lead">.*?<\/p>/,'<h1>'+esc(head)+'</h1>');
            html=html.replace(/<select name="([ab])" required>.*?<\/select>/g,(_,k)=>{
                const c=stocks[k==='a'?0:1];
                return `<select name="${k}" required><option value="${c.ticker}">${c.ticker} · ${esc(c.names[l])}</option></select>`;
            });
            const stamps=[
                ['strength',meta.rs_as_of,'RS · '],
                ['quotes',meta.quote_feed_at,t('Quote feed · ','行情更新 · ')],
                ['index',meta.index_as_of,t('Index data · ','指数数据 · ')]
            ].filter(([,value])=>value);
            html=replace(html,/<div id="feed-dates"><\/div><div class="pair"><\/div>/,
                `<div id="feed-dates">${stamps.map(([kind,value,label])=>'<span data-snapshot="'+kind+'">'+esc(label+value)+'</span>').join('')}</div>${brief(summary,focus,i)}<div class="pair">${pair.map(c=>c.panels[i]).join('')}</div>`);
            const adjacent=[...new Set([r.a,r.b].flatMap(x=>bySymbol.get(x).filter(y=>y!==r).slice(0,4)))];
            html=replace(html,/<div class="pair-links" id="pairs">.*?<\/div>/,
                `<div class="pair-links" id="pairs">${adjacent.map(p=>link(p,i)).join('')}</div>`);
            html=replace(html,/<div id="pair-context">/,`<div id="pair-context"><a class="pair-data" href="${slug}data.json">${t('Comparison data (JSON)','对比数据（JSON）')}</a>`);
            check(!html.includes('href="undefined') && html.includes('href="'+pages[l]+'"'),'invalid HTML '+slug);
            put(local(slug,i)+'index.html',html);
            indexed.push(local(slug,i));
        }
        const method={
            en:'Published base-case targets in each listing currency. Upside (%) = 100 × (target / displayed price − 1). Relative strength is the percentage change in the USD stock-to-QQQ price ratio across 5 and 21 QQQ sessions. Values are snapshots as of the dates shown. Null means unavailable.',
            'zh-CN':'基准情景目标价按各自上市币种列示。上涨空间（%）= 100 ×（目标价 ÷ 所列股价 − 1）。相对强度为股票与 QQQ 的美元价格比在 5 个和 21 个 QQQ 交易日内的百分比变化。数据以所列日期为准，null 表示暂无数据。'};
        put(slug+'data.json',json({schema:'1amInvesting.comparison.v1',pages,groups,focus,method,as_of:meta,feeds,
            percentage_fields:['upside','week','month','day'],stocks,analysis})+'\n');
        return {tickers:[r.a,r.b],pages,data};
    });
    put('research/catalog.json',json(catalog)+'\n');
    put('comparison-sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
        indexed.map(p=>'<url><loc>'+site+p+'</loc></url>').join('\n')+'\n</urlset>\n');
    console.log('Comparison pages',rows.length*2,'listings',companies.size,'focus',focus,'RS',meta.rs_as_of,'quotes',meta.quote_feed_at);
}
module.exports={build,record,marketFeeds,synopsis,timing};
if(require.main===module){
    const root=path.resolve(process.argv[2]||'.');
    check(process.env.NETLIFY==='true'||root!==path.resolve(__dirname,'..'),'use a disposable public site copy for local builds');
    marketFeeds().then(feed=>build(root,feed)).catch(e=>{console.error(e);process.exitCode=1});
}
