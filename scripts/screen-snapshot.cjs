// Only the public site's current datasets are read. Treat remote sources as data, never code.
const Rules=require('../screen-rules.js');
const {create}=require('../research-roster.js');
const {refresh}=require('../synthetic-portfolios.js');
const {impliedUsd}=require('../market-caps.js');
const {HeatMap}=require('../heatmap.js');
const {RelativeStrength}=require('../relative-strength.js');
const site='https://www.1aminvesting.com/';
function dataset(source,field) {
    const json=source.trim().replace(/;$/,'').split(/^\s*window\.(\w+)\s*=\s*/);
    if(json.length!==3 || json[1]!==field)throw Error('Invalid public data file');
    return JSON.parse(json[2]);
}
async function snapshot(request=fetch,now=Date.now()) {
    async function text(path) {
        const res=await request(new URL(path,site),{cache:'no-store',signal:AbortSignal.timeout(30000)});
        if(!res.ok)throw Error('Public data HTTP '+res.status);
        return res.text();
    }
    const object=async(path,field)=>dataset(await text(path),field);
    const json=async path=>JSON.parse(await text(path));
    const [main,sp,nasdaq,globalData,coverage,app,seed,live,rs,charts]=await Promise.all([
        object('data.js','PORTFOLIO_DATA'),object('sp500-data.js','SP500_DATA'),
        object('nasdaq100-data.js','NASDAQ100_DATA'),object('global-data.js','GLOBAL_DATA'),
        object('ai-coverage.js','AI_COVERAGE'),text('script.js'),json('market-caps.json'),
        json('https://raw.githubusercontent.com/TalentedTom/1amInvesting/refs/heads/live-prices/live.json'),
        json('.netlify/functions/relative-strength'),json('.netlify/functions/tradingview-charts')
    ]);
    const horizon=app.match(/const TARGET_QUARTER\s*=\s*["'](Q[1-4] 20\d\d)["']/)?.[1];
    const strength=RelativeStrength.scoreSet(rs), indicators=Rules.indicators(charts,now);
    const day=HeatMap.dailySnapshot(live.index_day);
    const fresh=date=>Date.parse(date)<=now+300000 && now-Date.parse(date)<8*86400000;
    if(!horizon || !day || !fresh(day.asOf)||!fresh(strength.asOf)||!fresh(live.ts) ||
       !live.tickers || !indicators.size || !main.en?.length) throw Error('Incomplete or stale public snapshot');
    const caps=[seed,live.market_caps].filter(v=>v?.schema_version===3 && v.currency==='USD' &&
        v.source===seed.source && v.tickers && Number.isFinite(Date.parse(v.retrieved_at)))
        .sort((a,b)=>Date.parse(b.retrieved_at)-Date.parse(a.retrieved_at))[0];
    if(!caps)throw Error('Market cap snapshot missing');
    const master=main.en.map(r=>{
        const quote=live.tickers[r.Ticker];
        if(quote?.price!==undefined)r['Current Price']=quote.price;
        if(quote?.change_pct!==undefined)r['Change %']=quote.change_pct;
        return r;
    });
    const before=globalThis.AI_COVERAGE;
    let rows;
    try{
        globalThis.AI_COVERAGE=coverage;
        rows=create(sp,nasdaq,globalData).extend(master,day);
    }finally{globalThis.AI_COVERAGE=before}
    refresh(rows,[horizon],Rules.parse,horizon);
    const metrics=rows.map(r=>{
        const k=r.Ticker;
        const cap=r._synthetic ? null : r._research ? r._cap : impliedUsd(caps.tickers[k],live.tickers[k]?.price);
        return Rules.metrics(r,horizon,cap,strength.scores.get(k),indicators.get(k));
    });
    if(new Set(metrics.map(r=>r.ticker)).size!==metrics.length || metrics.length<500 ||
       metrics.some(r=>!/^[A-Z0-9.-]{1,24}$/.test(r.ticker)) ||
       Rules.fields.some(k=>!metrics.some(r=>Number.isFinite(r[k]))))throw Error('Incomplete screener coverage');
    return {metrics,horizon};
}
module.exports={snapshot};
if(require.main===module)snapshot().then(({metrics,horizon})=>console.log(horizon,metrics.length,
    Object.fromEntries(Rules.fields.map(k=>[k,metrics.filter(r=>Number.isFinite(r[k])).length]))))
    .catch(e=>{console.error('Public snapshot error',e.name,e.message.slice(0,100));process.exitCode=1});
