import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {serve,trusted} from '../netlify/lib/screen-mail.mjs';
import worker from '../scripts/screen-email.cjs';
const route='https://www.1aminvesting.com/.netlify/functions/screen-mail';
const env={ACCOUNT_PROJECT_URL:'https://example.supabase.co',ACCOUNT_PUBLIC_KEY:'sb_publishable_test',
    ACCOUNT_EMAIL_ENABLED:'true',ACCOUNT_SERVICE_KEY:'sb_secret_test',RESEND_API_KEY:'test',ACCOUNT_FROM:'from@example.invalid'};
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto'}).format(Date.now());
const now=new Date(day+'T18:00Z');
function setup(){
    const db=new Map(),out=[],state={fail:false,lookups:0};
    const user={id:randomUUID(),email:'reader@example.invalid',email_confirmed_at:new Date().toISOString()};
    const store={
        getWithMetadata:async k=>structuredClone(db.get(k)||null),
        list:async({prefix})=>({blobs:[...db.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),
        setJSON:async(k,data,opts)=>{
            const old=db.get(k);
            if(old ? old.etag!==opts.onlyIfMatch : !opts.onlyIfNew)return {modified:false};
            db.set(k,{data:structuredClone(data),etag:randomUUID()});
            return {modified:true};
        }
    };
    const raw=(body,person=user,token='a.b.c')=>serve(new Request(route,{method:'POST',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)}),
        env,store,async t=>t==='x.y.z',async()=>Response.json(person));
    const subscribe=(params={})=>raw({op:'subscribe',consent:true,locale:'en',id:randomUUID(),
        rules:[['base','ge',70]],current:['A'],...params});
    const call=async(op,props)=>{
        const response=await raw({op,worker:true,...props},user,'x.y.z');
        if(response.status===409)return null;
        assert.equal(response.status,200);
        return response.json();
    };
    const request=async(url,opts)=>{
        if(String(url).includes('/admin/users/')){
            state.lookups++;await state.onVerify?.();return Response.json(user);
        }
        assert.equal(url,'https://api.resend.com/emails');
        out.push({id:opts.headers['Idempotency-Key'],...JSON.parse(opts.body)});
        return Response.json({id:'test'},{status:state.fail?503:200});
    };
    const run=(metrics=[{ticker:'A',base:80},{ticker:'B',base:75,week:5},{ticker:'C',base:null}])=>
        worker.run(env,{now,call,request,read:async()=>({metrics,horizon:'Q1 2028'}),sleep:async()=>{}});
    return {user,state,subscribe,call,raw,db,run,out,store};
}
test('Only scheduled or manually dispatched production workflow can access subscribers',()=>{
    const claims={repository_id:'1222122319',repository_owner_id:'42409782',
        workflow_ref:'TalentedTom/1amInvesting/.github/workflows/watchlist-email.yml@refs/heads/main',
        ref:'refs/heads/main',event_name:'schedule'};
    assert(trusted(claims,false));
    for(const key of Object.keys(claims))assert(!trusted({...claims,[key]:'wrong'},false));
    assert(trusted({...claims,event_name:'push'},true));
    assert(!trusted({...claims,event_name:'push'},false));
});
test('Guest, unconfirmed, invalid, duplicate and implicit subscriptions are rejected',async()=>{
    const {raw,subscribe,user,db,run}=setup();
    assert.equal((await raw({op:'state'},user,'')).status,401);
    assert.equal((await raw({worker:true,op:'list'})).status,403);
    assert.equal((await subscribe({consent:false})).status,400);
    assert.equal((await subscribe({rules:[]})).status,400);
    assert.equal((await subscribe({current:['unsafe\nheader']})).status,400);
    user.email_confirmed_at=null;
    assert.equal((await subscribe()).status,403);
    assert.equal(db.size,0);assert.equal(await run(),0);
    user.email_confirmed_at='verified';
    assert.equal((await subscribe()).status,200);
    assert.equal((await subscribe()).status,422);
    assert.deepEqual((await (await raw({op:'state'},{...user,id:randomUUID()})).json()).screens,[]);
    assert(!JSON.stringify([...db.values()]).includes(user.email));
});
test('Dated digest in Mandarin groups two screens and excludes initial and unknown matches',async()=>{
    const {subscribe,out,run,user}=setup();
    await subscribe();await subscribe({locale:'zh-CN',rules:[['week','gt',1]],current:[]});
    assert.equal(await run(),1);
    assert.equal(await run(),0);
    assert.deepEqual(out[0].to,[user.email]);assert.match(out[0].subject,/选股/);
    assert.equal(out[0].text.match(/（1）  B/g).length,2);
    assert(!out[0].text.includes('  A'));
    assert.equal(out[0].headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click');
});
test('No changes means no address lookup or send, missing readings preserve old membership',async()=>{
    const {subscribe,run,state,db}=setup();
    await subscribe();assert.equal(await run([{ticker:'A',base:null}]),0);
    assert.equal(state.lookups,0);assert.deepEqual([...db.values()][0].data.screens[0].current,['A']);
});
test('A retry uses the same immutable message and Resend key, even if rankings move',async()=>{
    const {subscribe,run,state,out}=setup();await subscribe();state.fail=true;
    await assert.rejects(run(),/incomplete/);
    state.fail=false;assert.equal(await run([]),1);assert.equal(await run(),0);
    assert.equal(out.length,2);assert.deepEqual(out[0],out[1]);
    assert.match(out[0].subject,/New screener matches/);
});
test('Removing consent during account verification cancels delivery and a changed address is never emailed',async()=>{
    const a=setup(),id=randomUUID();
    await a.subscribe({id});a.state.onVerify=()=>a.raw({op:'remove',id});
    assert.equal(await a.run(),0);assert.equal(a.out.length,0);
    const b=setup();await b.subscribe();b.user.email='other@example.invalid';
    assert.equal(await b.run(),0);assert.equal(b.out.length,0);
    assert.deepEqual((await (await b.raw({op:'state'})).json()).screens,[]);
});
test('GET is safe for scanners, one-click POST stops this subscription only, stale links cannot cancel a new subscription',async()=>{
    const {subscribe,run,out,store,raw,call}=setup();
    await subscribe();await run();
    const link=out[0].headers['List-Unsubscribe'].slice(1,-1);
    const stop=()=>serve(new Request(link,{method:'POST',body:new URLSearchParams({'List-Unsubscribe':'One-Click'})}),env,store);
    const count=async()=>(await (await raw({op:'state'})).json()).screens.length;
    assert.equal((await serve(new Request(link),env,store)).status,200);assert.equal(await count(),1);
    const [key]=await call('list'),prior=await call('read',{key});
    assert.equal((await stop()).status,200);assert.equal(await count(),0);
    await subscribe();await stop();assert.equal(await count(),1);
    assert.equal(await call('retire',{key,etag:prior.etag}),null);
    assert.equal(await count(),1);
});
