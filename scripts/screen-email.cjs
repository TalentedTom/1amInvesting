// One combined digest per verified subscription and Toronto day. No credentials or account data in logs.
const {createHash}=require('node:crypto');
const {snapshot}=require('./screen-snapshot.cjs');
const Rules=require('../screen-rules.js');
const site='https://www.1aminvesting.com', route=site+'/.netlify/functions/screen-mail';
const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit'});
const hour=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',hour:'2-digit',hourCycle:'h23'});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function remote(env,request) {
    let token,expires=0;
    return async(op,body={})=>{
        if(!token||Date.now()>expires){
            const url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
            if(url.protocol!=='https:'||!env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)throw Error('Workflow identity unavailable');
            url.searchParams.set('audience',site+'/screen-mail');
            const r=await request(url,{headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},
                redirect:'error',signal:AbortSignal.timeout(12000)});
            if(!r.ok)throw Error('Workflow identity failed');
            token=(await r.json()).value;
            if(!token)throw Error('No workflow identity');
            expires=Date.now()+180000;
        }
        const res=await request(route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
            redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),body:JSON.stringify({...body,op,worker:true})});
        if(res.status===409)return null;
        if(!res.ok)throw Error('Subscription service HTTP '+res.status);
        return res.json();
    };
}
async function confirmedAddress(env,record,request) {
    const project=new URL(env.ACCOUNT_PROJECT_URL);
    if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/$/.test(project.href)||!/^[0-9a-f-]{36}$/.test(record.uid))
        throw Error('Invalid account configuration');
    const key=env.ACCOUNT_SERVICE_KEY,headers={apikey:key};
    if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
    const res=await request(new URL('/auth/v1/admin/users/'+record.uid,project),{headers,
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(14000)});
    if(res.status===404){
        const detail=await res.json();
        if([detail.error_code,detail.code].includes('user_not_found'))return null;
    }
    if(!res.ok)throw Error('Address verification HTTP '+res.status);
    const user=await res.json();
    if(user.id!==record.uid)throw Error('Account verification mismatch');
    if(!user.email_confirmed_at || user.is_anonymous || user.deleted_at || !user.email ||
       createHash('sha256').update(user.email.toLowerCase()).digest('hex')!==record.identity)return null;
    if(Date.parse(user.banned_until)>Date.now())throw Error('Account suspended');
    return user.email;
}
function message(record,key,email,from) {
    const lang=record.locale, zh=lang==='zh-CN';
    const names=zh?{base:'基础分',upside:'上涨空间',day:'当日涨跌幅',cap:'市值',adr:'ADR 偏离倍数',week:'1周 RS',month:'1月 RS'}:
        {base:'Base',upside:'Upside',day:'Daily change',cap:'Market cap',adr:'Signed ADR',week:'1W RS',month:'1M RS'};
    const op={ge:'≥',le:'≤',gt:'>',lt:'<'};
    const criteria=([field,sign,n])=>names[field]+' '+op[sign]+' '+n+
        (field==='base'?'':field==='cap'?(zh?' 十亿美元':' billion USD'):field==='adr'?'×':'%');
    const stop=route+'?lang='+lang+'&stop='+key+'.'+record.stop;
    const visit=site+'/?tools=screen&lang='+lang;
    const parts=record.pending.groups.map(({rules,added})=>rules.map(criteria).join(' · ')+'\n'+
        (zh?'新增匹配（'+added.length+'）':'New matches ('+added.length+')')+'  '+added.join(', '));
    const q=record.pending.horizon;
    const note=zh?'上涨空间按'+q.replace(/Q(\d) (\d{4})/,'$2年第$1季度')+'模型目标价计算，部分股票使用研究参考价。相对强度以 QQQ 为基准。':
        'Upside uses '+q+' model targets and, for some stocks, research reference prices. RS compares each stock with QQQ.';
    return {from,to:[email],subject:(zh?'选股新增匹配':'New screener matches')+' · '+record.day,
        text:parts.join('\n\n')+'\n\n'+note+'\n\n'+(zh?'打开选股器':'Open screener')+'\n'+visit+'\n\n'+
            (zh?'你已在 1amInvesting 订阅选股邮件。取消所有选股邮件':'You subscribed to screener alerts on 1amInvesting. Unsubscribe from all screener emails')+'\n'+stop,
        headers:{'List-Unsubscribe':'<'+stop+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}};
}
async function run(env,{request=fetch,now=new Date(),call=remote(env,request),read=snapshot,sleep=pause}={}) {
    const day=local.format(now);
    if(+hour.format(now)<10)return 0;
    if(![env.ACCOUNT_PROJECT_URL,env.ACCOUNT_SERVICE_KEY,env.RESEND_API_KEY,env.ACCOUNT_FROM].every(Boolean))
        throw Error('Missing delivery configuration');
    const keys=await call('list');
    let data,total=0,failed=0;
    async function deliver(key) {
        let state=await call('read',{key});
        if(!state?.screens?.length || state.day>day)return;
        if(state.day!==day) {
            const {metrics,horizon}=await (data??=read(request,now.getTime()));
            const matches={};
            for(const s of state.screens){
                if(!s.rules.length||!Rules.validate(s.rules))throw Error('Invalid screen');
                matches[s.id]=Rules.advance(metrics,s.rules,s.current).current;
            }
            const result=await call('stage',{key,day,etag:state.etag,matches,horizon});
            if(!result?.ok)return;
            state=await call('read',{key});
        }
        if(!state?.pending || state.day!==day)return;
        const email=await confirmedAddress(env,state,request);
        if(!email){await call('retire',{key,etag:state.etag});return}
        const current=await call('read',{key});
        if(!current?.screens?.length || current.etag!==state.etag || current.pending?.id!==state.pending.id)return;
        const id=state.pending.id;
        const sent=await request('https://api.resend.com/emails',{method:'POST',headers:{
            'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY,'Idempotency-Key':'screen-'+id
        },redirect:'error',signal:AbortSignal.timeout(20000),body:JSON.stringify(message(state,key,email,env.ACCOUNT_FROM))});
        if(!sent.ok || !(await sent.json()).id)throw Error('Delivery HTTP '+sent.status);
        await call('delivered',{key,id,etag:state.etag});
        total++;
        await sleep(600);
    }
    for(const key of keys) {
        try{await deliver(key)}catch(e){
            failed++;
            if(failed===1)console.error('Screener delivery check failed',/^(Delivery|Subscription service|Address verification) HTTP \d{3}$/.test(e.message)?e.message:'Check delivery settings and public data');
        }
    }
    if(failed)throw Error('Screener delivery incomplete');
    return total;
}
async function probe(env) {
    const call=remote(env,fetch);
    for(let i=0;i<30;i++){
        try{if((await call('probe'))?.ok){console.log('Screener workflow identity and private store verified');return}}
        catch(e){
            if(i%5===0||i===29)console.log(/^Subscription service HTTP [0-9]{3}$/.test(e.message)?e.message:'Waiting for workflow identity');
            if(i===29)throw e;
        }
        await pause(15000);
    }
    throw Error('Probe failed');
}
module.exports={message,remote,run};
if(require.main===module)(process.argv.includes('--probe')?probe(process.env):run(process.env)
    .then(n=>console.log(n+' screener digests accepted'))).catch(()=>{console.error('Screener workflow incomplete');process.exitCode=1});
