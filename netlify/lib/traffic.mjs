// Keep only counts against a finite vocabulary of public resources and sources.
export const storage = {name:'owner-traffic-v1', consistency:'strong'};
const agents = [
    'OAI-SearchBot','ChatGPT-User','GPTBot','Claude-SearchBot','Claude-User','ClaudeBot',
    'Perplexity-User','PerplexityBot','MistralAI-User','Google-CloudVertexBot','DuckAssistBot',
    'Meta-ExternalAgent','Meta-ExternalFetcher','Amazonbot','Applebot','Bytespider',
    'CCBot','cohere-ai','YouBot','anthropic-ai'
];
const search = ['Googlebot','bingbot','Baiduspider','DuckDuckBot','YandexBot'];
const sources = [
    ['ChatGPT','chatgpt.com','chat.openai.com'],['Claude','claude.ai'],
    ['Perplexity','perplexity.ai'],['Gemini','gemini.google.com'],['Copilot','copilot.microsoft.com'],
    ['Grok','grok.com'],['DeepSeek','deepseek.com'],['Le Chat','chat.mistral.ai'],
    ['Poe','poe.com'],['You.com','you.com'],['Kimi','kimi.com','kimi.moonshot.cn'],
    ['Doubao','doubao.com'],['Qwen','qwen.ai']
];
const matchBot = new RegExp('\\b('+agents.concat(search).join('|')+')\\b','i');
const namedBots = new Map(agents.concat(search).map(name=>[name.toLowerCase(),name]));
function source(request,url){
    const ua = request.headers.get('user-agent') || '';
    const match = matchBot.exec(ua);
    if (match) {
        const name = namedBots.get(match[1].toLowerCase());
        return [search.includes(name)?'search':'bots', name];
    }
    if (/bot\b|crawler|spider|preview|facebookexternalhit/i.test(ua)) return;
    let host = '';
    try { host = new URL(request.headers.get('referer')).hostname.toLowerCase(); } catch {}
    const tag = !host && url.searchParams.get('utm_source')?.toLowerCase();
    for (const [name,...domains] of sources) {
        if (domains.some(d=>host===d || host.endsWith('.'+d) || tag===d)) return ['refs',name];
    }
}

export function classifyWith(catalog) {
    const tickers = new Set(catalog.companies.map(row=>row.ticker));
    const pairs = new Map(catalog.featured_comparisons.map(p=>[new URL(p.pages.en).pathname,p.tickers]));
    const sectors = new Set(catalog.collections.map(c=>new URL(c.pages.en).pathname));
    const pages = new Map([
        ['/research/compare/','compare'],['/comparison-sitemap.xml','sitemap'],
        ['/','home'],['/research/','library'],['/weekly/','weekly'],['/weekly/revisions.json','weekly'],
        ['/research/catalog.json','catalog'],['/llms.txt','guide'],['/sitemap.xml','sitemap'],
        ['/research/revisions.xml','feed'],['/research/zh/revisions.xml','feed']
    ]);
    return request=>{
        if (request.method!=='GET' || /prefetch/i.test([request.headers.get('purpose'),request.headers.get('sec-purpose')].join(' '))) return;
        const url = new URL(request.url);
        if (url.hostname!=='www.1aminvesting.com') return;
        const result = source(request,url);
        if (!result) return;
        const [group,name] = result;
        const path = url.pathname.replace(/\/index\.html$/,'/').replace(/\/zh\/$/,'/');
        const event = {group,name,page:pages.get(path),symbols:[]};
        if (event.page==='home') {
            for (const param of ['market','rs','report','stock']) {
                const ticker=url.searchParams.get(param)?.toUpperCase();
                if (tickers.has(ticker)) { event.symbols=[ticker]; break; }
            }
        } else if (path.endsWith('/data.json') && pairs.has(path.slice(0,-9))) {
            event.page='pairdata';
            event.symbols=pairs.get(path.slice(0,-9));
        } else if (pairs.has(path)) {
            event.page='comparison';
            event.symbols=pairs.get(path);
        } else if (sectors.has(path)) {
            event.page='sector';
        } else if (!event.page) {
            const found = /^\/r\/([\w.-]+)\/$|^\/research\/stocks\/([\w.-]+)\.json$|^\/deep-dives\/([\w.-]+)\.pdf$/.exec(path);
            if (!found) return;
            const symbol=(found[1]||found[2]||found[3]).toUpperCase();
            if (!tickers.has(symbol)) return;
            event.page=found[1]?'profile':found[2]?'json':'pdf';
            event.symbols=[symbol];
        }
        return event;
    };
}

const toronto = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit'});
const dayMs=86400000;
const slot=day=>'day/'+(Date.parse(day+'T00:00:00Z')/dayMs%30);
const blank=()=>({bots:{},refs:{},search:{},pages:{},companies:{},bySource:{}});
const add=(dict,key,n=1)=>{dict[key]=(dict[key]||0)+n};
const sum=dict=>Object.values(dict).reduce((a,b)=>a+b,0);
const totals=row=>({bots:sum(row.bots),refs:sum(row.refs),search:sum(row.search)});
function attribution(row,name) {
    return row.bySource[name] ||= {pages:{},companies:{}};
}
function addCompany(row,symbol,group,n=1) {
    const counts=row.companies[symbol] ||= {bots:0,refs:0};
    counts[group]+=n;
}

// One reusable slot per calendar day. Retry conflicting writes without overwriting a newer day.
export async function record(store,event,now=Date.now()) {
    const date=toronto.format(now), key=slot(date);
    for (let attempt=0;attempt<7;attempt++) {
        const prev=await store.getWithMetadata(key,{type:'json'});
        if (prev && prev.data.date>date) return;
        const row=prev?.data.date===date ? prev.data : {date,...blank()};
        add(row[event.group],event.name);
        if (event.group!=='search') {
            for (const target of [row,attribution(row,event.name)]) {
                add(target.pages,event.page);
                for (const symbol of event.symbols) addCompany(target,symbol,event.group);
            }
        }
        const result=await store.setJSON(key,row,prev?{onlyIfMatch:prev.etag}:{onlyIfNew:true});
        if (result.modified) return;
        await new Promise(resolve=>setTimeout(resolve,Math.random()*12*(attempt+1)));
    }
    throw Error('Traffic counter busy');
}

export async function report(store,days,now=Date.now()) {
    const today=Date.parse(toronto.format(now)+'T00:00:00Z');
    const dates=Array.from({length:days},(_,i)=>new Date(today-(days-1-i)*dayMs).toISOString().slice(0,10));
    const counts=blank(), daily=[];
    for (let i=0;i<days;i+=5) {
        const batch=dates.slice(i,i+5);
        const rows=await Promise.all(batch.map(date=>store.get(slot(date),{type:'json'})));
        rows.forEach((data,j)=>{
            const date=batch[j], row=data?.date===date?data:blank();
            daily.push({date,...totals(row)});
            for (const group of ['bots','refs','search','pages']) {
                for (const [key,n] of Object.entries(row[group])) add(counts[group],key,n);
            }
            for (const [source,countsForSource] of Object.entries(row.bySource)) {
                const to=attribution(counts,source);
                for (const [page,n] of Object.entries(countsForSource.pages)) add(to.pages,page,n);
                for (const [symbol,value] of Object.entries(countsForSource.companies)) {
                    for (const k of ['bots','refs']) addCompany(to,symbol,k,value[k]);
                }
            }
            for (const [symbol,value] of Object.entries(row.companies)) {
                for (const k of ['bots','refs']) addCompany(counts,symbol,k,value[k]);
            }
        });
    }
    return {daily,...counts,totals:totals(counts)};
}
