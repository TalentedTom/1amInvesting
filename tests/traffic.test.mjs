import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyWith, record, report } from '../netlify/lib/traffic.mjs';
import { isOwner, serve } from '../netlify/lib/owner-traffic.mjs';

const catalog=JSON.parse(readFileSync(new URL('../research/catalog.json',import.meta.url)));
const classify=classifyWith(catalog);
const site='https://www.1aminvesting.com';
const visit=(path,ua='OAI-SearchBot/1.0',ref='',other={})=>classify(new Request(site+path,{
    headers:{'user-agent':ua,referer:ref,...other}
}));
test('recognized public research only, no arbitrary fields or double counting',()=>{
    for(const {ticker} of catalog.companies){
        assert.deepEqual(visit('/r/'+ticker.toLowerCase()+'/zh/').symbols,[ticker]);
        assert.equal(visit('/research/stocks/'+ticker.toLowerCase()+'.json').page,'json');
        assert.equal(visit('/deep-dives/'+ticker+'.pdf?v=private').page,'pdf');
    }
    const pair=catalog.featured_comparisons[0];
    assert.deepEqual(visit(new URL(pair.pages['zh-CN']).pathname).symbols,pair.tickers);
    assert.deepEqual(visit('/r/nvda/?x=private','Browser','https://chatgpt.com/c/private'),{
        group:'refs',name:'ChatGPT',page:'profile',symbols:['NVDA']
    });
    assert.equal(visit('/?market=NVDA&utm_source=chatgpt.com','Browser').name,'ChatGPT');
    assert.equal(visit('/llms.txt','Mozilla/5.0 (compatible; GPTBot/1.0)','https://claude.ai/').group,'bots');
    assert.equal(visit('/research/catalog.json','Googlebot/2.1').group,'search');
    assert.equal(visit('/','Browser','https://chatgpt.com.evil.test'),undefined);
    assert.equal(visit('/','Browser','https://fakeclaude.ai'),undefined);
    assert.equal(visit('/','Browser','https://www.1aminvesting.com/'),undefined);
    assert.equal(visit('/','ClaudeBot','',{purpose:'prefetch'}),undefined);
    for(const path of ['/account/','/.netlify/functions/ai-traffic','/r/unknown/','/weekly/private','/research/other','/deep-dives/index.json'])
        assert.equal(visit(path),undefined);
    assert.equal(classify(new Request('https://preview.test/r/nvda/',{headers:{'user-agent':'ClaudeBot'}})),undefined);
});

function memory(){
    const rows=new Map();
    return {rows,async get(key){return structuredClone(rows.get(key)?.data||null)},
        async getWithMetadata(key){return structuredClone(rows.get(key)||null)},
        async setJSON(key,data,opt){
            const old=rows.get(key);
            if(old?old.etag!==opt.onlyIfMatch:!opt.onlyIfNew)return {modified:false};
            rows.set(key,{data,etag:String(Number(old?.etag||0)+1)});return {modified:true};
        }};
}

test('Toronto midnight, simultaneous visits, source filter and 30-day slot reuse',async()=>{
    const db=memory(), at=Date.parse('2026-12-04T05:00:00Z');
    await record(db,visit('/?rs=AMD','Browser','https://perplexity.ai/'),at-1);
    await Promise.all([
        record(db,visit('/r/nvda/'),at),
        record(db,visit('/?market=NVDA','Browser','https://chatgpt.com/'),at),
        record(db,visit('/r/amd/','Googlebot'),at)
    ]);
    const day=await report(db,1,at);
    assert.deepEqual(day.totals,{bots:1,refs:1,search:1});
    assert.deepEqual(day.companies,{NVDA:{bots:1,refs:1}});
    assert.deepEqual(day.bySource.ChatGPT.companies,{NVDA:{bots:0,refs:1}});
    assert.deepEqual(day.bySource['OAI-SearchBot'].pages,{profile:1});
    assert.deepEqual((await report(db,7,at)).totals,{bots:1,refs:2,search:1});
    const later=at+30*86400000;
    assert.deepEqual((await report(db,30,later)).totals,{bots:0,refs:0,search:0});
    await record(db,visit('/weekly/','ClaudeBot'),later);
    await record(db,visit('/r/nvda/'),at);
    assert.deepEqual((await report(db,1,later)).bots,{ClaudeBot:1});
    assert.equal(db.rows.size,2);
});

const email='admin@example.invalid';
const identity={provider:'google',user_id:'abc',identity_data:{email,email_verified:true}};
const owner={id:'abc',email,email_confirmed_at:'2026-01-01',identities:[identity]};
const match=x=>x===email;
const env={ACCOUNT_PROJECT_URL:'https://test.supabase.co',ACCOUNT_PUBLIC_KEY:'sb_publishable_test'};
const api=(query='',authorization='Bearer test.mock.token',method='GET')=>new Request(site+'/.netlify/functions/ai-traffic'+query,{method,headers:{authorization}});
test('server denies guests, tampering, unverified or different accounts before accessing storage',async()=>{
    let reads=0;
    const store=()=>{reads++;return memory()};
    for(const [r,status,auth] of [
        [api('',''),401],[api('','Bearer fake'),401],[api('','','POST'),405],
        [api(),401,async()=>new Response(null,{status:401})],
        [api(),503,async()=>{throw Error('offline')}],
        [api('?check=1'),403,async()=>Response.json({...owner,identities:[],user_metadata:{email,admin:true}})],
        [api('?email=admin&role=owner'),403,async()=>Response.json({...owner,email:'other@example.invalid'})],
        [api('?days=500'),400,async()=>Response.json(owner)]
    ]){
        const res=await serve(r,env,store,auth,match);
        assert.equal(res.status,status);
        assert.match(res.headers.get('Cache-Control'),/no-store/);
        assert.equal(await res.text(),'');
    }
    assert.equal(reads,0);
    assert(!isOwner(owner,'different-id',match));
    assert(!isOwner({...owner,email_confirmed_at:null},null,match));
    assert(!isOwner({...owner,is_anonymous:true},null,match));
    for(const i of [{...identity,user_id:'other'},{...identity,provider:'email'},
        {...identity,identity_data:{email,email_verified:false}}]){
        assert(!isOwner({...owner,identities:[i]},null,match));
    }
    assert(!isOwner(owner)); // test fixture cannot match the deployed pin
});
test('both probes and dashboard reads check the current Supabase user',async()=>{
    let calls=0;
    const check=async(url,init)=>{
        assert.equal(url.href,env.ACCOUNT_PROJECT_URL+'/auth/v1/user');
        assert.equal(init.headers.Authorization,'Bearer test.mock.token');
        assert.equal(init.redirect,'error');calls++;
        return Response.json(owner);
    };
    assert.equal((await serve(api('?check=1'),env,memory,check,match)).status,204);
    const res=await serve(api('?days=30'),env,memory,check,match);
    assert.equal(calls,2);assert.equal(res.status,200);assert.match(res.headers.get('Cache-Control'),/private/);
    assert.equal(res.headers.get('Vary'),'Authorization');
    assert.equal(res.headers.get('Access-Control-Allow-Origin'),null);
    assert.equal((await res.json()).daily.length,30);
    assert.equal((await serve(api(),env,()=>{throw Error()},check,match)).status,503);
});

test('comparison records count both symbols without keeping URL arguments',()=>{
    const pair=catalog.featured_comparisons[0];
    const result=visit(new URL(pair.pages.en).pathname+'data.json?private=1');
    assert.deepEqual(result.symbols,pair.tickers);
    assert.equal(result.page,'pairdata');
    assert(!JSON.stringify(result).includes('private'));
    assert.equal(visit('/research/compare/zh/').page,'compare');
    assert.equal(visit('/comparison-sitemap.xml').page,'sitemap');
});
test('citation imports require the verified owner, strip queries and stay separate from traffic',async()=>{
    const store=memory(),login=async()=>Response.json(owner);
    store.setJSON=async(key,data)=>store.rows.set(key,{data});
    const send=(csv,auth=login,token='Bearer test.mock.token')=>serve(
        new Request(site+'/.netlify/functions/ai-traffic?citations=1',{method:'POST',
            headers:{authorization:token,'content-type':'application/json'},
            body:JSON.stringify({csv,start:'2025-01-01',end:'2025-01-15'})}),env,()=>store,auth,match);
    const csv='\uFEFFPage URL,Citations\n"'+site+'/r/v/?source=private","1,000"\n'+site+'/research/compare/v-vs-axp/zh/,5';
    assert.equal((await send(csv,login,'')).status,401);
    assert.equal((await send(csv,async()=>Response.json({...owner,identities:[]}))).status,403);
    for (const bad of [csv.replace(site,'https://example.org'),csv.replace('Page URL','Query'),
        csv.replace('/r/v/','/account/'),csv.replace('1,000','-1'),csv+'\n'+site+'/r/v/?source=private,1']){
        assert.equal((await send(bad)).status,400);
    }
    assert.equal(store.rows.size,0);
    assert.equal((await send(csv)).status,200);
    const report=await (await serve(api(),env,()=>store,login,match)).json();
    assert.equal(report.citations.total,1005);
    assert.deepEqual(report.citations.top[0],['/r/v/',1000]);
    assert(!JSON.stringify(report).includes('private'));
    assert.equal(report.totals.refs,0);
    assert.equal(report.totals.bots,0);
    assert.equal((await (await send('页面,引用次数\n'+site+'/r/v/zh/,32')).json()).total,32);
    assert.equal(store.rows.size,1);
});
