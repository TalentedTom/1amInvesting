// Preserve device-only stars for guests. Signed-in mutations affect one symbol at a time.
(() => {
    function googlePicture(user) {
        const identity = user?.identities?.find(item => item.provider === 'google');
        if (!identity && user?.app_metadata?.provider !== 'google') return '';
        const profile = identity?.identity_data;
        const source = profile?.picture || profile?.avatar_url || user.user_metadata?.picture || user.user_metadata?.avatar_url;
        if (!source) return '';
        try {
            const url = new URL(source);
            if (url.protocol === 'https:' && !url.username && !url.password &&
                /^(?:[a-z0-9-]+\.)*(?:googleusercontent\.com|ggpht\.com)$/i.test(url.hostname)) return url.href;
        } catch { /* A missing or unusable photo leaves the profile icon visible. */ }
        return '';
    }

    window.connectAccountWatchlist = function({replace, language, cycle}) {
        const link=document.getElementById('account-link'), notice=document.getElementById('account-feedback');
        const c=window.PORTFOLIO_ACCOUNTS;
        if(!c)return null;
        let uid=null, phase='loading', revision=0, saving=false, sdk, message='';
        // Replay fast taps against the confirmed list after the pending account write.
        const taps=[];
        const avatar = link.querySelector('.account-avatar');
        const label = link.querySelector('.account-label');
        let picture = '';
        function updatePicture(user) {
            const next = googlePicture(user);
            if (next === picture) return;
            picture = next;
            avatar.querySelector('img')?.remove();
            if (!next) return;
            const image = new Image();
            image.alt = '';
            image.referrerPolicy = 'no-referrer';
            image.hidden = true;
            image.onload = () => { image.hidden = false; };
            image.onerror = () => { image.remove(); };
            avatar.append(image);
            image.src = next;
        }
        function labels() {
            const zh=language()==='zh-CN';
            label.textContent=zh?'我的账户':'My account';
            link.title=uid?label.textContent:(zh?'登录我的账户':'Sign in to my account');
            link.setAttribute('aria-label',uid?label.textContent:label.textContent+(zh?'，登录':', sign in'));
            link.href='/account/?lang='+language();link.hidden=!uid && !c.providers.length;
            const words=zh?{error:'自选股同步失败，点击重试。',wait:'正在同步自选股…'}:{error:'Star sync failed. Tap to retry.',wait:'Syncing your stars…'};
            notice.textContent=words[message] || '';notice.hidden=!message;
        }
        function feedback(key){message=key;labels();}
        async function apply(user,force=false) {
            const next=user?.id || null;
            updatePicture(user);
            if(!force && next===uid && (phase==='member'||phase==='guest'))return;
            const current=++revision,changed=next!==uid;
            uid=next;phase='loading';saving=false;taps.length=0;
            labels();
            if(!uid){replace(WebsiteAccounts.guestStars());phase='guest';feedback('');return;}
            if(changed)replace([]);
            try {
                const state=await WebsiteAccounts.rpc('watch_account',{},next);
                if(current!==revision)return;
                replace(state.stars,uid);phase='member';feedback('');
            } catch {if(current===revision){phase='error';feedback('error');}}
        }
        let subscribed=false;
        async function start(){
            try {
                sdk=await WebsiteAccounts.client();
                if(!subscribed){
                    sdk.auth.onAuthStateChange((_event,s)=>{setTimeout(()=>apply(s?.user),0);});
                    subscribed=true;
                }
                const {data,error}=await sdk.auth.getSession();if(error)throw error;
                await apply(data.session?.user,true);
            } catch {phase='error';feedback('error');}
        }
        notice.onclick=()=>{if(!saving)start();};
        document.addEventListener('portfolio:starsimported',({detail})=>{
            if(detail.id===uid) replace(detail.stars,uid);
        });
        document.addEventListener('portfolio:languagechange',labels);
        window.addEventListener('pageshow',e=>{if(e.persisted)start();});
        labels();start();
        return {
            isGuest:()=>phase==='guest',
            toggle(ticker,starred){
                if(phase==='guest')return false;
                if(phase!=='member'){feedback(phase==='error'?'error':'wait');return true;}
                if(saving){taps.push(ticker);return true;}
                if(starred===null)return false; // Only the local color changes.
                const current=revision;saving=true;feedback('wait');
                WebsiteAccounts.rpc('watch_stars',{symbols:[ticker],starred},uid).then(state=>{
                    if(current!==revision)return;
                    replace(state.stars,uid);feedback('');
                }).catch(()=>{if(current===revision){phase='error';feedback('error');}})
                  .finally(()=>{
                      if(current!==revision)return;
                      saving=false;
                      while(taps.length && !saving && phase==='member') cycle(taps.shift());
                  });
                return true;
            }
        };
    };
})();
