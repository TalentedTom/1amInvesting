// Only the production email workflow can read delivery state. Browsers get their own criteria.
import { createHash, randomUUID } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import rules from '../../screen-rules.js';

const origin = 'https://www.1aminvesting.com';
const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'));
const workflow = 'TalentedTom/1amInvesting/.github/workflows/watchlist-email.yml@refs/heads/main';
const digest = input => createHash('sha256').update(input).digest('hex');
const headers = {'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow',
    'Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const reply = (status, data) => data === undefined ? new Response(null,{status,headers}) : Response.json(data,{status,headers});
const uuid = x => typeof x === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const keyOk = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const day = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto'}).format(new Date());
const tickers = xs => Array.isArray(xs) && xs.length<=5000 && new Set(xs).size===xs.length &&
    xs.every(x=>typeof x==='string' && /^[A-Z0-9.-]{1,24}$/.test(x));
export function trusted(payload,probe) {
    return payload.repository_id==='1222122319' && payload.repository_owner_id==='42409782' &&
        payload.workflow_ref===workflow && payload.ref==='refs/heads/main' &&
        (['schedule','workflow_dispatch'].includes(payload.event_name) || (probe && payload.event_name==='push'));
}
async function verify(token,probe) {
    const {payload}=await jwtVerify(token,keys,{issuer,audience:origin+'/screen-mail',algorithms:['RS256'],
        maxTokenAge:'6m',requiredClaims:['exp','sub','iat']});
    return trusted(payload,probe);
}
const empty = old => ({day:old?.day || null,screens:[]});
const info = record => ({locale:record.locale,screens:record.screens.map(({id,rules})=>({id,rules}))});
async function write(store,key,prev,record) {
    const result=await store.setJSON('member/'+key,record,prev?{onlyIfMatch:prev.etag}:{onlyIfNew:true});
    return result.modified;
}
const get=(store,key)=>store.getWithMetadata('member/'+key,{type:'json'});
async function unsubscribe(request,url,store) {
    const [key,stop,extra]=url.searchParams.get('stop').split('.');
    if(!keyOk(key)||!uuid(stop)||extra!==undefined)return reply(400);
    const zh=url.searchParams.get('lang')==='zh-CN';
    const page=text=>new Response('<!doctype html><html lang="'+(zh?'zh-CN':'en')+'"><meta charset="utf-8">'+
        '<meta name="viewport" content="width=device-width, initial-scale=1"><title>1amInvesting</title><h1>1amInvesting</h1>'+text+'</html>',
        {headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
    if(request.method==='GET')return page('<form method="post"><button name="confirm" value="yes">'+
        (zh?'取消所有选股邮件':'Unsubscribe from all screener emails')+'</button></form>');
    if(request.method!=='POST')return reply(405);
    const form=await request.formData();
    const one=form.get('List-Unsubscribe')==='One-Click';
    if(!one && form.get('confirm')!=='yes')return reply(400);
    const prior=await get(store,key);
    if(prior?.data.stop===stop && !await write(store,key,prior,empty(prior.data)))return reply(409);
    return one?reply(200):page('<p>'+(zh?'此订阅已取消。':'This subscription has been turned off.')+'</p>');
}
async function member(store,body,user,env) {
    const key=digest(user.id), prior=await get(store,key);
    const record=prior?.data||empty();
    const identity=user.email && digest(user.email.toLowerCase());
    if(body.op==='state')return reply(200,info(record));
    if(body.op==='clear'){
        if(!prior || !record.screens.length)return reply(200,info(empty()));
        return await write(store,key,prior,empty(record))?reply(200,info(empty())):reply(409);
    }
    if(!uuid(body.id))return reply(400);
    const screens=record.screens.filter(s=>s.id!==body.id);
    if(body.op==='subscribe'){
        if(env.ACCOUNT_EMAIL_ENABLED!=='true')return reply(503);
        if(!identity||!user.email_confirmed_at||user.is_anonymous)return reply(403);
        if(body.consent!==true||!['en','zh-CN'].includes(body.locale)||!rules.validate(body.rules)||
            !body.rules.length||!tickers(body.current))return reply(400);
        if(screens.length>=10 || (record.identity && record.identity!==identity))return reply(409);
        if(screens.some(s=>JSON.stringify(s.rules)===JSON.stringify(body.rules)))return reply(422);
        const existing=record.screens.find(s=>s.id===body.id);
        if(existing && JSON.stringify(existing.rules)===JSON.stringify(body.rules)&&record.locale===body.locale)
            return reply(200,info(record));
        screens.push({id:body.id,rules:body.rules,current:body.current,since:new Date().toISOString()});
        Object.assign(record,{uid:user.id,identity,locale:body.locale,stop:record.stop||randomUUID()});
    } else if(body.op==='remove'){
        if(screens.length===record.screens.length)return reply(200,info(record));
    } else return reply(400);
    // An opt-out or a criteria change invalidates any in-flight digest.
    const next=screens.length?{...record,screens,pending:null}:empty(record);
    return await write(store,key,prior,next)?reply(200,info(next)):reply(409);
}
async function worker(store,body) {
    if(body.op==='probe') {
        await store.list({prefix:'probe/'});
        return reply(200,{ok:true});
    }
    if(body.op==='list'){
        const {blobs}=await store.list({prefix:'member/'});
        return reply(200,blobs.map(b=>b.key.slice(7)).filter(keyOk));
    }
    if(!keyOk(body.key))return reply(400);
    const prior=await get(store,body.key);
    if(!prior?.data?.screens?.length)return reply(200,{inactive:true});
    const {data,etag}=prior;
    if(body.op==='read')return reply(200,{...data,etag});
    if(!etag||body.etag!==etag)return reply(409);
    let next;
    if(body.op==='retire')next=empty(data);
    else if(body.op==='delivered' && body.id && data.pending?.id===body.id)next={...data,pending:null};
    else if(body.op==='stage'){
        if(!/^Q[1-4] 20\d\d$/.test(body.horizon)||body.day!==day()||data.day>=body.day)return reply(409);
        const groups=[];
        const screens=data.screens.map(s=>{
            const current=body.matches?.[s.id];
            if(!tickers(current))throw Error('Invalid membership');
            const old=new Set(s.current), added=current.filter(k=>!old.has(k));
            if(added.length)groups.push({rules:s.rules,added});
            return {...s,current};
        });
        next={...data,day:body.day,screens,pending:groups.length?{id:randomUUID(),horizon:body.horizon,groups}:null};
    }else return reply(400);
    return await write(store,body.key,prior,next)?reply(200,{ok:true}):reply(409);
}
export async function serve(request,env,store,authorize=verify,authFetch=fetch) {
    const url=new URL(request.url);
    if(url.origin!==origin || (env.CONTEXT && env.CONTEXT!=='production'))return reply(404);
    try {
        if(+request.headers.get('content-length')>900000)return reply(413);
        if(url.searchParams.has('stop'))return await unsubscribe(request,url,store);
        if(request.method!=='POST')return reply(405);
        if(!request.headers.get('content-type')?.startsWith('application/json'))return reply(415);
        const bearer=request.headers.get('authorization')||'';
        if(bearer.length>16384 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(bearer))return reply(401);
        const body=await request.json().catch(()=>null);
        if(!body||typeof body.op!=='string')return reply(400);
        if(body.worker===true){
            if(!await authorize(bearer.slice(7),body.op==='probe').catch(()=>false))return reply(403);
            if(body.op==='probe'&&(!env.ACCOUNT_PUBLIC_KEY || !env.ACCOUNT_PROJECT_URL ||
                env.ACCOUNT_EMAIL_ENABLED!=='true'))return reply(503);
            return await worker(store,body);
        }
        const {ACCOUNT_PROJECT_URL:project,ACCOUNT_PUBLIC_KEY:apikey}=env;
        if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(project)||!/^sb_publishable_[\w-]+$/.test(apikey))return reply(503);
        const result=await authFetch(new URL('/auth/v1/user',project),{headers:{Authorization:bearer,apikey},
            redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
        if(!result.ok)return reply(result.status>=500?503:401);
        const user=await result.json();
        if(!uuid(user.id))return reply(401);
        return await member(store,body,user,env);
    }catch{return reply(503)}
}
