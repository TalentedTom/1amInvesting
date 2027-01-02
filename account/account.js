(() => {
    'use strict';
    const dialog = document.getElementById('account-dialog');
    const root = dialog || document.querySelector('.account-page main');
    const panel = root.querySelector('.account-panel');
    const el = id => root.querySelector('#' + id);
    const query = new URL(location.href), config = window.PORTFOLIO_ACCOUNTS;
    const returnKey = 'portfolio-account-return';
    panel.innerHTML = `
<p id="status" role="status" aria-live="polite"></p>
<section id="login" hidden><p data-copy="intro"></p><div id="providers"></div></section>
<section id="member" hidden><p id="address"></p><h2 data-copy="stars"></h2><p id="symbols"></p>
<button id="import" hidden></button><form id="settings" hidden><h2 data-copy="updates"></h2>
<label class="check"><input type="checkbox" id="enabled"><span data-copy="subscribe"></span></label><label class="field"><span data-copy="mailLanguage"></span>
<select id="mail-language"><option value="en">English</option><option value="zh-CN">简体中文</option></select></label>
<button class="primary" id="save" data-copy="save"></button></form>
<p id="screen-settings" hidden><a id="screen-manage" data-copy="screenLink"></a></p>
<div class="session"><button id="logout" data-copy="logout"></button><button id="delete" data-copy="delete"></button></div></section>
<section id="stop" hidden><p data-copy="stopIntro"></p><button id="stop-confirm" data-copy="stop"></button></section>
<details id="privacy"><summary data-copy="privacy"></summary><p data-copy="privacyBody"></p></details>
    `;
    const copy={
        en:{title:'Account',intro:'Sign in to save starred companies across devices. Your first sign-in creates your account.',via:'Continue with ',
            stars:'Starred companies',empty:'Star a company on the website to follow it.',import:'Add stars from this browser',updates:'Email updates',
            subscribe:'Email me a daily summary when research or model forecasts change for my starred companies.',mailLanguage:'Email language',
            save:'Save email preference',saved:'Email preference saved.',logout:'Sign out',delete:'Delete account',confirm:'Delete your account, saved stars and all email subscriptions?',
            stopIntro:'Turn off starred-company emails for this subscription.',stop:'Unsubscribe',stopped:'You’re unsubscribed.',deleted:'Your account was deleted.',
            screenLink:'Manage daily screener emails →',privacy:'Account data and privacy',privacyBody:'1amInvesting uses Supabase for sign-in and stores your account email, starred companies and email preference there. If you subscribe, Resend receives the delivery address and the updates for your stars. If you enable screener emails separately, Netlify stores your selected conditions and match history for daily comparisons. Resend receives your verified address, criteria and newly matching tickers. You can unsubscribe from any email or delete the account and its saved preferences here. Gold and red stars both count toward updates. Red portfolio markers stay in this browser. We count crawler requests and visits from AI assistants by day, source and public content. These totals are separate from your account.',
            wait:'Loading account…',unavailable:'Visitor accounts are awaiting activation.',error:'Couldn’t complete that action. Please try again.',retry:'Try again',
            imported:'Stars added to your account.',confirmed:'Email updates require a confirmed email from your sign-in provider.',badLink:'This unsubscribe link is incomplete.',
            declined:'Sign-in was interrupted. You can try again.'},
        'zh-CN':{title:'账户',intro:'登录即可在不同设备上查看自选股。首次登录时会自动创建账户。',via:'使用',
            stars:'自选股',empty:'在网站上给公司加星，即可关注。',import:'导入此浏览器的自选股',updates:'邮件更新',
            subscribe:'自选公司的研究或模型预测发生变化时，通过邮件向我发送每日摘要。',mailLanguage:'邮件语言',
            save:'保存邮件偏好',saved:'已保存邮件偏好。',logout:'退出登录',delete:'删除账户',confirm:'确定删除账户、自选股和邮件订阅吗？',
            stopIntro:'关闭此订阅的自选股更新邮件。',stop:'取消订阅',stopped:'已取消订阅。',deleted:'账户已删除。',
            screenLink:'管理每日选股邮件 →',privacy:'账户数据与隐私',privacyBody:'1amInvesting 使用 Supabase 提供登录服务，并在其中保存账户邮箱、自选股及邮件偏好。订阅后，Resend 会收到收件地址及自选股更新内容，用于发送邮件。如果您另行订阅选股邮件，Netlify 会保存筛选条件和匹配记录，用于每日比较。Resend 会收到已验证的邮箱、筛选条件及新增股票代码。您可以通过邮件中的链接取消订阅，也可以在此删除账户及已保存的偏好。金星自选股和红星持仓股均可接收更新。红星持仓标记仅保存在此浏览器中。我们按日期、来源和公开内容汇总爬虫请求及 AI 助手引荐的访问量，这些统计数据与账户信息分开保存。',
            wait:'正在加载账户…',unavailable:'访客账户功能尚待启用。',error:'操作未完成，请重试。',retry:'重试',
            imported:'已将自选股添加到账户。',confirmed:'接收更新需要登录服务商提供已验证的邮箱。',badLink:'退订链接不完整。',
            declined:'登录已中断，可以重试。'}
    };
    let locale=query.searchParams.get('lang'), theme;
    try {locale=locale || localStorage.getItem('currentLang');theme=localStorage.getItem('theme');}catch{}
    locale=locale==='zh-CN'?'zh-CN':'en';
    if (!dialog) document.documentElement.classList.toggle('dark',theme==='dark');
    const token=!dialog && new URLSearchParams(location.hash.slice(1)).get('unsubscribe');
    if (!dialog) window.addEventListener('hashchange',()=>{
        if(new URLSearchParams(location.hash.slice(1)).get('unsubscribe')!==token) location.reload();
    });
    if(!dialog && location.hash==='#privacy')el('privacy').open=true;
    let authError=dialog ? query.searchParams.get('account')==='interrupted' :
        query.searchParams.has('error') || new URLSearchParams(location.hash.slice(1)).has('error');
    let subscribed=false;
    let user=null, prefs=null, sdk, status='', busy=false, generation=0, identity;
    const traffic=document.createElement('section'),entry=document.createElement('button');
    traffic.id='traffic';traffic.hidden=true;entry.type='button';entry.id='traffic-open';
    el('member').after(traffic);
    let dashboard,check=0;
    function closeTraffic(reset=true) {
        if (reset) {check++;entry.remove();}
        dashboard?.dispose();dashboard=null;traffic.hidden=true;
        root.classList.remove('traffic-active');
        if (!reset) entry.focus();
    }
    async function checkTraffic(id){
        if (dialog && !dialog.open) return;
        const run=++check;
        async function request(params,upload){
            const {data,error}=await sdk.auth.getSession();
            if(error || !data.session?.access_token || data.session.user.id!==id || run!==check) return new Response(null,{status:401});
            return fetch('/.netlify/functions/ai-traffic?'+params,{
                method:upload?'POST':'GET',body:upload?JSON.stringify(upload):undefined,
                headers:{Authorization:'Bearer '+data.session.access_token,...(upload?{'Content-Type':'application/json'}:{})},credentials:'omit',
                redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)
            });
        }
        try {
            const res=await request('check=1');
            if(run!==check || res.status!==204)return;
            el('address').after(entry);
            entry.onclick=async()=>{
                entry.disabled=true;
                try {
                    const {openTraffic}=await import('/account/traffic.js');
                    if(run!==check)return;
                    root.classList.add('traffic-active');traffic.hidden=false;
                    if(dialog)dialog.scrollTop=0;
                    dashboard=openTraffic(traffic,locale,request,closeTraffic);
                } catch {closeTraffic(false);status='error';render();}
                finally {entry.disabled=false;}
            };
        } catch { /* Analytics is optional. The account stays usable if it is offline. */ }
    }
    window.addEventListener('pagehide',()=>closeTraffic());
    window.addEventListener('pageshow',e=>{if(e.persisted && (!dialog || dialog.open)) refresh();});
    function render(){
        entry.textContent=locale==='en'?'AI traffic →':'AI 流量 →';
        dashboard?.language(locale);
        const t=copy[locale];
        if (dialog) {
            el('account-heading').textContent=locale==='zh-CN'?'我的账户':'My account';
            el('account-close').setAttribute('aria-label',locale==='zh-CN'?'关闭':'Close');
        } else {
            document.documentElement.lang=locale;document.title=t.title+' · 1amInvesting';el('title').textContent=t.title;
            el('language').textContent=locale==='en'?'简体中文':'English';el('back').href='/?lang='+locale;
        }
        panel.querySelectorAll('[data-copy]').forEach(n=>n.textContent=t[n.dataset.copy]);
        el('status').textContent=t[status] || '';
        el('stop').hidden=!token || !config || status==='stopped' || status==='badLink';
        el('login').hidden=!config?.providers.length || !!token || !!user || !sdk;
        el('member').hidden=!user || !prefs || !!token;
        el('providers').replaceChildren(...(config?.providers || []).map(provider=>{
            const b=document.createElement('button');b.dataset.provider=provider;
            b.textContent=t.via+({google:'Google',apple:'Apple',facebook:'Facebook'})[provider]+(locale==='zh-CN'?'登录':'');return b;
        }));
        if (user && prefs) {
            el('screen-settings').hidden=!config.email;
            el('screen-manage').href='/?tools=screen&lang='+locale;
            el('address').textContent=user.email || '';el('symbols').textContent=prefs.stars.join(' · ') || t.empty;
            const local=WebsiteAccounts.guestStars().filter(s=>!prefs.stars.includes(s));
            el('import').textContent=t.import+' ('+local.length+')';el('import').hidden=!local.length;
            el('settings').hidden=!config.email && !prefs.enabled;el('enabled').checked=prefs.enabled;
            el('mail-language').value=prefs.enabled?prefs.locale:locale;
        }
        panel.querySelectorAll('button,input,select').forEach(b=>b.disabled=busy);
        el('retry').hidden=status!=='error';
    }
    async function action(fn) {
        if(busy)return;
        busy=true;status='';render();
        try {await fn();}catch {status='error';}finally{busy=false;render();}
    }
    async function sessionState(next,force=false){
        if (!force && identity===next?.id && (prefs || !next)) return;
        closeTraffic();
        identity=next?.id;user=next;prefs=null;const current=++generation;
        if(!next){render();return;}
        status='wait';render();
        try {
            const result=await WebsiteAccounts.rpc('watch_account',{},next.id);
            if(current!==generation)return;
            prefs=result;status='';
            checkTraffic(next.id);
        }catch{if(current===generation)status='error';}
        render();
    }
    const retry=document.createElement('button');retry.id='retry';retry.dataset.copy='retry';retry.hidden=true;
    el('status').after(retry);retry.onclick=()=>refresh();
    if (!dialog) el('language').onclick=()=>{locale=locale==='en'?'zh-CN':'en';try{localStorage.setItem('currentLang',locale);}catch{}render();};
    el('providers').onclick=e=>{
        const provider=e.target.closest('[data-provider]')?.dataset.provider;
        if(!config.providers.includes(provider))return;
        action(async()=>{
            const redirectTo=location.origin+'/account/?lang='+locale;
            try {
                if (dialog) sessionStorage.setItem(returnKey,location.href);
                else sessionStorage.removeItem(returnKey);
            } catch {}
            const {error}=await sdk.auth.signInWithOAuth({provider,options:{redirectTo,scopes:provider==='facebook'?'email':undefined}});
            if(error)throw error;
        });
    };
    el('import').onclick=()=>action(async()=>{
        const id=user.id;
        const symbols=WebsiteAccounts.guestStars();
        const imported=new Set(symbols.filter(s=>!prefs.stars.includes(s)));
        const result=await WebsiteAccounts.rpc('watch_stars',{symbols,starred:true},id);
        if (user?.id!==id) return;
        const red=WebsiteAccounts.portfolioStars(id,new Set(result.stars));
        for(const ticker of WebsiteAccounts.portfolioStars(null,imported)) red.add(ticker);
        WebsiteAccounts.savePortfolioStars(id,red);
        prefs=result;status='imported';
        if (dialog) document.dispatchEvent(new CustomEvent('portfolio:starsimported',{detail:{id,stars:prefs.stars}}));
    });
    el('settings').onsubmit=e=>{
        e.preventDefault();const subscribe=el('enabled').checked,language_code=el('mail-language').value;
        action(async()=>{
            if(subscribe && (!user.email_confirmed_at || !user.email)){status='confirmed';return;}
            prefs=await WebsiteAccounts.rpc('watch_mail',{subscribe,language_code},user.id);status='saved';
        });
    };
    el('logout').onclick=()=>action(async()=>{const {error}=await sdk.auth.signOut({scope:'local'});if(error)throw error;await sessionState(null,true);});
    el('delete').onclick=()=>{if(confirm(copy[locale].confirm))action(async()=>{
        const id=user.id;
        if(config.email && WebsiteAccounts.screenMail)await WebsiteAccounts.screenMail(id,{op:'clear'});
        await WebsiteAccounts.rpc('watch_delete_account',{},id);
        WebsiteAccounts.savePortfolioStars(id,new Set());
        await sdk.auth.signOut({scope:'local'});await sessionState(null,true);status='deleted';
    });};
    el('stop-confirm').onclick=()=>action(async()=>{await WebsiteAccounts.rpc('watch_unsubscribe',{token});status='stopped';history.replaceState(null,'','?lang='+locale);});
    function returnFromProvider(session) {
        if (dialog || token || !(query.searchParams.has('code') || authError)) return false;
        try {
            const saved=sessionStorage.getItem(returnKey);
            if (!saved) return false;
            sessionStorage.removeItem(returnKey);
            const home=new URL(saved);
            if (home.origin!==location.origin || !['/','/index.html'].includes(home.pathname)) return false;
            home.searchParams.set('account',session && !authError?'open':'interrupted');
            location.replace(home.href);
            return true;
        } catch { return false; }
    }
    async function start(){
        if(!config){status='unavailable';render();return;}
        if(token){
            status=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token)?'':'badLink';
            render();return;
        }
        prefs=null;status='wait';render();sdk=await WebsiteAccounts.client();
        const {data,error}=await sdk.auth.getSession();if(error)throw error;
        if (returnFromProvider(data.session)) return;
        status=authError?'declined':!config.providers.length && !data.session?'unavailable':'';
        await sessionState(data.session?.user || null,true);
        if (!subscribed) {
            sdk.auth.onAuthStateChange((_event,s)=>{setTimeout(()=>sessionState(s?.user || null),0);});
            subscribed=true;
        }
    }
    function refresh() {
        if (!busy) start().catch(()=>{status='error';render();});
    }
    if (dialog) {
        const trigger=document.getElementById('account-link');
        function openAccount() {
            if (dialog.open) return;
            locale=document.documentElement.lang==='zh-CN'?'zh-CN':'en';
            render();
            dialog.showModal();
            refresh();
        }
        trigger.addEventListener('click',event=>{
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !dialog.showModal) return;
            event.preventDefault();
            openAccount();
        });
        el('account-close').onclick=()=>dialog.close();
        dialog.addEventListener('click',event=>{
            if (event.target!==dialog) return;
            const r=dialog.getBoundingClientRect();
            if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) dialog.close();
        });
        dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
        dialog.addEventListener('close',()=>{
            closeTraffic();
            authError=false;
            trigger.focus({preventScroll:true});
        });
        if (config && ['open','interrupted'].includes(query.searchParams.get('account'))) {
            window.addEventListener('pageshow',()=>{
                const home=new URL(location.href);
                home.searchParams.delete('account');
                history.replaceState(history.state,'',home.href);
                openAccount();
            },{once:true});
        }
    } else refresh();
})();
