// Portfolio, saved screens and feed status share the site's unfiltered roster.
(() => {
    'use strict';
    const rules=window.ScreenRules, esc=window.CompanyCards.escape, finite=Number.isFinite;
    const txt={
        base:['Base score','基础分'], upside:['Upside','上涨空间'], cap:['Market cap · USD bn','市值（十亿美元）'],
        adr:['Signed ADR multiple','ADR 偏离倍数'],week:['1W RS vs QQQ','1周 RS 对比 QQQ'],
        month:['1M RS vs QQQ','1月 RS 对比 QQQ'],day:['Daily change','当日涨跌幅'],
        screen:['Stock screener','股票筛选器'], portfolio:['My portfolio','我的持仓'], compare:['Compare','对比'],
        info:['Data & dates','数据与日期'], holding:['Portfolio','持仓'], watch:['Watchlist','自选'],
        all:['All starred','全部星标'], save:['Save screen','保存筛选'], reset:['Reset','重置'],
        close:['Close','关闭'], empty:['No matches. Try removing a condition.','暂无匹配结果，请尝试减少筛选条件。'],
        pending:['Checking data…','正在获取数据…'], load:['Show more','显示更多'], none:['Unavailable','暂无数据'],
        dated:['Research reference price','研究参考价'], quotes:['Quote feed','行情更新'], rs:['Relative strength','相对强度'],
        charts:['Daily charts','日线图'], revision:['Latest target revision','最近一次目标价调整'],
        unknown:['Unclassified','未分类'], event:['Next earnings','下次财报'], add:['Add condition','添加条件'],
        compareHint:['Select two to five companies','请选择 2 至 5 家公司']
    };
    const sectorNames={'Communication Services':'通信服务','Consumer Discretionary':'可选消费','Consumer Staples':'必需消费',
        Energy:'能源',Financials:'金融','Health Care':'医疗保健',Industrials:'工业','Information Technology':'信息技术',
        Materials:'原材料','Real Estate':'房地产',Utilities:'公用事业'};
    const op={gt:'>',ge:'≥',lt:'<',le:'≤'};
    const sectors=new Map();
    for(const [symbols,,sector] of window.SP500_DATA.companies) for(const symbol of symbols) sectors.set(symbol,sector);
    for(const [ticker,row] of Object.entries(window.NASDAQ100_DATA.extra)) if(row[1]) sectors.set(ticker,row[1]);
    const example=()=>[['base','gt',75],['upside','gt',50],['adr','lt',-3],['month','gt',0],['cap','gt',10]];
    const icon={
        screen:'M3 5h18M6 12h12M10 19h4',portfolio:'M3 8h18v12H3zM8 8V4h8v4M3 13q9 4 18 0M12 13v3',
        compare:'M4 20V10h5v10zM15 20V4h5v16z',info:'M12 11v5M12 7v.4M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0'
    };
    const svg=k=>'<svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+icon[k]+'"/></svg>';
    function reason(row,horizon,zh) {
        if(!row || rules.parse(row[horizon])!=null) return '';
        if(row.Ticker==='688010.SH' && String(row['Artifact Updated']).startsWith('2026-11-25')) return zh?'模型预计资金不足':'Funding shortfall';
        if(row.Base==null || row.Base==='')return zh?'暂无已发布的估值':'No published valuation';
        return zh?'该季度暂无目标价':'No target for this quarter';
    }
    function create(site) {
        const bar=document.getElementById('investor-bar');
        const modal=document.createElement('dialog');
        modal.className='investor-dialog'; modal.setAttribute('aria-labelledby','investor-title');
        document.body.append(modal);
        const $=s=>modal.querySelector(s);
        const zh=()=>site.lang()==='zh-CN', t=(en,cn)=>zh()?cn:en, l=k=>txt[k][+zh()];
        const fmt=(value,d=1)=>Number(value.toFixed(d)).toLocaleString(zh()?'zh-CN':'en-US',{maximumFractionDigits:d});
        const date=value=>value && finite(Date.parse(value))?String(value).slice(0,10):l('none');
        const et=v=>v&&finite(new Date(v).getTime())?new Date(v).toLocaleString(site.lang(),{timeZone:'America/Toronto',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+' ET':l('none');
        const q=()=>zh()?Mandarin.quarter(site.horizon):site.horizon;
        const btn=(action,label,cl='',attrs='')=>'<button type="button" data-do="'+action+'" class="'+cl+'" '+attrs+'>'+label+'</button>';
        const option=(v,s,k)=>'<option value="'+esc(v)+'"'+(v===k?' selected':'')+'>'+esc(s)+'</option>';
        let view='',symbol='',filters=[['base','ge',70]],screenName='',filterId='',saved=[],scope='all',sort='upside',descending=true;
        let selected=new Set(),page=40,chartStatus='',indicators=new Map(),chartDate='',feed,stamp=0,owner;
        let matches=new Set(), loaded=true;
        const localKey=()=> 'investor-screens-v1:'+ (site.owner()||'guest');
        const active=()=>view==='portfolio'||view==='screen';
        function toolbar() {
            bar.innerHTML=['screen','portfolio','compare','info'].map(k=>{
                const label=k==='screen'?t('Screener','选股'):l(k);
                const html=svg(k)+'<span>'+label+'</span>';
                return k==='compare'?'<a href="'+compareUrl([])+'">'+html+'</a>':btn(k,html,'','aria-label="'+l(k)+'" aria-haspopup="dialog"');
            }).join('');
        }
        function compareUrl(tickers) {
            const args=new URLSearchParams(tickers.map((v,i)=>['abcde'[i],v]));
            return '/research/compare/'+(zh()?'zh/':'')+(args.size?'?'+args:'');
        }
        const more=(k,text)=>'<div><small>'+esc(k)+'</small><strong>'+esc(text)+'</strong></div>';
        function statusLine() {
            const clock=site.time();
            return '<div class="it-dates">'+more(l('quotes'),et(clock.live))+more(l('charts'),date(chartDate))+more(l('rs'),date(feed?.asOf))+'</div>'+
                (clock.index?'<small>'+t('Index changes · ','指数成分股涨跌幅 · ')+date(clock.index)+'</small>':'');
        }
        function refresh() {
            site.scores();
            if (chartStatus==='loading' || Date.now()-stamp<240000) return;
            chartStatus='loading';
            fetch('/.netlify/functions/tradingview-charts',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(14000)})
                .then(r=>{if(!r.ok)throw Error();return r.json()})
                .then(d=>{indicators=rules.indicators(d);chartDate=d.date;chartStatus='ok';stamp=Date.now();})
                .catch(()=>{chartStatus='failed';chartDate='';indicators.clear()})
                .finally(update);
        }
        // Model history is authoritative. For newer listings without an archive,
        // compare like-for-like research targets observed on this device.
        let localRevisions={};
        function rememberTargets(){
            const key='it-targets-v1:'+site.horizon+':'+(site.owner()||'guest');
            const saved={};
            localRevisions={};
            try {
                const before=JSON.parse(localStorage.getItem(key)||'{}');
                for(const r of site.rows()){
                    if(!r._research||!site.stars('all').has(r.Ticker))continue;
                    const value=rules.parse(r[site.horizon]),currency=r._currency,at=r['Artifact Updated'];
                    if(!finite(value)||!currency||!at)continue;
                    const old=before[r.Ticker];
                    let rev=null;
                    if(old?.currency===currency&&old.at<=at&&old.value>0){
                        if(old.value===value)rev=old.rev||null;
                        else rev={at,pct:(value/old.value-1)*100,observed:true};
                    }
                    saved[r.Ticker]={value,currency,at,rev};
                    if(rev&&finite(rev.pct))localRevisions[r.Ticker]=rev;
                }
                localStorage.setItem(key,JSON.stringify(saved));
            }catch{}
        }
        function latest(ticker) {
            const series=window.MODEL_SNAPSHOTS?.[ticker] || [];
            for(let i=series.length-1;i>=1;i--) {
                const {inputs:b,at,quarterBaseline}=series[i],a=series[i-1].inputs;
                if(!quarterBaseline && a?.quarter===b?.quarter && b?.quarter===site.horizon && a.currency===b.currency &&
                    finite(a.target)&&a.target>0&&finite(b.target)&&a.target!==b.target) return {pct:(b.target/a.target-1)*100,at};
            }
        }
        function stocks() {
            return site.rows().map(r=>{
                const ticker=r.Ticker, read=indicators.get(ticker);
                const rev=latest(ticker)||localRevisions[ticker];
                const next=r['Earnings Date']||r.earningsDate||window.CONFIRMED_EARNINGS?.[ticker]||dates[ticker];
                const event=/^\d{4}-\d\d-\d\d$/.test(next)&&next>=today ? next : '';
                return {...rules.metrics(r,site.horizon,site.cap(r),feed?.scores?.get(ticker),read),
                    raw:r,name:site.name(r),sector:r.Sector||sectors.get(ticker),event,rev,revision:rev?.pct,
                    ref:r._referenceDate,why:reason(r,site.horizon,zh())};
            });
        }
        let today, dates={};
        const dateKey=()=> 'earnings-v1:'+(site.owner()||'guest');
        const editableDates=()=>[...site.stars(scope)].sort().map(k=>option(k,k,'')).join('');
        function calendar() {
            return '<details class="it-calendar"><summary>'+t('My earnings dates','我的财报日历')+'</summary>'+
                '<p class="it-note">'+t('Add dates from the issuer’s calendar. Your entries stay on this device.','可根据公司公告添加财报日期，仅保存在本设备上。')+'</p>'+
                '<select aria-label="'+t('Ticker','代码')+'">'+editableDates()+'</select>'+
                '<input aria-label="'+l('event')+'" type="date" min="'+today+'">'+btn('date',t('Save','保存'),'it-outline')+
                btn('removeDate',t('Remove','移除'),'it-link')+'</details>';
        }
        function detail() {
            const x=stocks().find(x=>x.ticker===symbol);
            const info=t('Each source has its own update time. A dagger (†) marks a research reference price used for upside. A dash means the corresponding figure is unavailable.','各项数据的更新时间不同。† 表示按研究参考价计算上涨空间，横线表示该项暂无数据。');
            const notes=[];
            let head='';
            if(x) {
                const row=x.raw,read=indicators.get(symbol);
                head='<h3>'+esc(symbol)+' · '+esc(x.name)+'</h3><div class="it-dates">'+
                    more(t('Model','模型日期'),date(String(row['Artifact Updated']||'').match(/\d{4}-\d\d-\d\d/)?.[0]))+
                    more(x.ref?l('dated'):t('Price','股价'),x.ref?date(x.ref):site.quoted(symbol)?et(site.time().live):t('Saved price','已保存价格'))+
                    more(t('Chart capture','图表截取时间'),et(read?.at))+'</div>';
                if(x.why)notes.push(q()+' · '+x.why+t('. ','。')+(symbol==='688010.SH'&&String(row['Artifact Updated']).startsWith('2026-11-25')
                    ?t('The model projects cash below its required reserve in Q2 2028. Each target requires four funded quarters. See report page 5.','模型预计 2028 年第二季度的现金将低于所需储备。估值要求连续四个季度资金充足，详见报告第 5 页。'):''));
                if(!x.why && !finite(x.upside)) notes.push(t('Upside requires a positive target and price.','目标价和股价均为正时才计算上涨空间。'));
                if(!finite(x.adr)&&chartStatus!=='loading')notes.push(t('No verified ADR reading for this listing.','该证券暂无通过核验的 ADR 数据。'));
                if(!finite(x.month)||!finite(x.week))notes.push(feed?t('A matching QQQ comparison is missing for one or both periods.','部分时段暂无对应的 QQQ 对比数据。'):t('Relative strength feed unavailable.','相对强度数据暂不可用。'));
                if(!finite(x.day))notes.push(t('Daily change unavailable for this listing.','该证券暂无当日涨跌幅。'));
            }
            return head+'<div class="it-notes">'+notes.map(s=>'<p>'+esc(s)+'</p>').join('')+'</div>'+statusLine()+
                '<p class="it-note">'+info+'</p><p class="it-note">'+t('Signed ADR shows distance from the 50-day moving average in average daily ranges. Relative strength compares 5 and 21 sessions against QQQ.','ADR 偏离倍数表示股价与 50 日均线的距离，以日均波幅为单位。相对强度对比个股与 QQQ 在 5 个和 21 个交易日内的表现。')+'</p>'+
                btn('refresh',t('Refresh data','刷新数据'),'it-outline');
        }
        function condition([k,o,v],i) {
            const signed=!['base','cap'].includes(k);
            const suffix=k==='adr'?'×':k==='cap'?'$B':k==='base'?'pts':'%';
            return '<div class="it-rule"><select aria-label="'+t('Metric','指标')+' '+(i+1)+'" data-key="field">'+
                rules.fields.map(key=>option(key,l(key),k)).join('')+'</select>'+
                '<select data-key="op" aria-label="'+t('Operator','比较符')+'">'+Object.keys(op).map(key=>option(key,op[key],o)).join('')+
                '</select><label><input inputmode="decimal" data-key="number" aria-label="'+esc(l(k))+'" type="number" step="any" value="'+esc(v??'')+'"><small>'+t(suffix,suffix==='pts'?'分':suffix==='$B'?'十亿':suffix)+'</small></label>'+
                (signed?btn('sign','±','it-sign','aria-label="'+t('Reverse sign','切换正负号')+'" data-i="'+i+'"'):'')+
                btn('drop','×','','aria-label="'+t('Remove condition','删除条件')+' '+(i+1)+'" data-i="'+i+'"')+'</div>';
        }
        function picker() {
            return '<div class="it-actions">'+btn('add','＋ '+l('add'),'it-outline',filters.length>=14?'disabled':'')+
                btn('example',t('Try five factors','试用五项条件'),'it-link')+btn('reset',l('reset'),'it-link')+'</div>'+
                '<p class="it-note">'+q()+t(' · Published Base and unscaled targets across all listings. Enter −3 to screen below the average by 3 ADR. Missing readings are excluded for selected conditions.',' · 全部证券按已发布的基础分和原始目标价筛选。输入 −3 表示低于均线 3 倍日均波幅。所选指标缺失时，该证券不参与筛选。')+'</p>';
        }
        function controls() {
            if(view==='portfolio')return '<div class="it-tabs">'+['all','holding','watch'].map(k=>btn('scope',l(k)+' <b>'+site.stars(k).size+'</b>','','aria-pressed="'+(scope===k)+'" data-set="'+k+'"')).join('')+'</div>';
            return '<div class="it-rules">'+filters.map(condition).join('')+'</div>'+picker()+
                '<div class="it-saved"></div>';
        }
        // Local screen names, guest searches and portfolio stars never enter an email subscription.
        let mail=null,mailBusy=false,mailError='',mailRequest=0;
        const mailEnabled=()=>window.PORTFOLIO_ACCOUNTS?.email && window.WebsiteAccounts?.screenMail;
        const sameRules=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
        function renderMail() {
            const host=$('.it-mail');
            if(!host || view!=='screen'||!mailEnabled())return;
            const screen=saved.find(s=>s.id===filterId);
            const message=html=>'<div class="it-mail-status" role="status">'+html+'</div>';
            if(!owner){
                host.innerHTML=btn('mail-login',t('Sign in for daily screener emails','登录后订阅每日选股邮件'),'it-link');
                return;
            }
            if(mailBusy){host.innerHTML=message(l('pending'));return}
            if(!mail){
                host.innerHTML=message(mailError)+btn('mail-retry',t('Check email settings','重新查看邮件设置'),'it-link');
                return;
            }
            const active=mail.screens.find(s=>s.id===filterId);
            const remove=id=>btn('mail-remove',t('Turn off','关闭邮件'),'it-outline','data-id="'+esc(id)+'"');
            let html='';
            if(active){
                html='<div class="it-mail-row"><strong>'+t('Daily emails on','已开启每日邮件')+'</strong>'+remove(active.id)+'</div>';
            }else if(screen){
                html='<div class="it-mail-row">'+btn('mail-on',t('Email me new matches','订阅新增匹配邮件'),'it-outline')+
                    '<small>'+t('One daily email if new stocks qualify. Resend receives your verified address, criteria and new tickers.',
                    '仅当有新增匹配时，每天汇总发送一封邮件。Resend 会收到你已验证的邮箱、筛选条件及新增股票代码。')+'</small></div>';
            }else html='<small>'+t('Save or select a screen to get daily email alerts.','保存或选择筛选方案后即可订阅每日邮件。')+'</small>';
            if(mail.screens.length){
                const operators={gt:'>',lt:'<',ge:'≥',le:'≤'};
                const items=mail.screens.map(s=>{
                    const name=saved.find(v=>v.id===s.id)?.name;
                    const summary=s.rules.map(([key,op,value])=>l(key)+' '+operators[op]+' '+value+
                        (['base','cap'].includes(key)?'':key==='adr'?'×':'%')).join(' · ');
                    return '<div class="it-mail-row"><span>'+(name?'<b>'+esc(name)+'</b><br>':'')+esc(summary)+'</span>'+remove(s.id)+'</div>';
                }).join('');
                html+='<details><summary>'+t('Manage screener emails','管理选股邮件')+' ('+mail.screens.length+') · '+
                    (mail.locale==='zh-CN'?'简体中文':'English')+'</summary>'+items+
                    btn('mail-off',t('Turn off all screener emails','关闭所有选股邮件'),'it-link')+'</details>';
            }
            host.innerHTML=html+message(esc(mailError));
        }
        async function changeMail(op,params={}) {
            if(!mailEnabled()||!owner||view!=='screen'||owner!==site.owner())return;
            const version=++mailRequest,uid=owner;
            const current=()=>version===mailRequest && uid===site.owner() && view==='screen';
            mailBusy=true;mailError='';renderMail();
            try{
                const state=await WebsiteAccounts.screenMail(uid,{op,...params});
                if(!current())return;
                mail=state;
                if(op!=='state')mailError=op==='subscribe'?t('Subscribed. Only new matches will be emailed.','订阅成功。仅在新增匹配时发送邮件。'):
                    t('Subscription cancelled.','已取消订阅。');
            }catch(e){
                if(!current())return;
                mailError=e.status===403?t('Verify your account email first.','请先验证账户邮箱。'):
                    e.status===422?t('You already receive alerts for these conditions.','这些条件已订阅。'):
                    e.status===409?t('Refresh settings and check your subscriptions. Limit 10.','请刷新设置并检查订阅，最多 10 个。'):
                    t('Could not confirm email settings. Please retry.','无法确认邮件设置，请重试。');
                if(![403,422].includes(e.status))mail=null;
            }finally{if(current()){mailBusy=false;renderMail()}}
        }
        function subscribe(){
            const s=saved.find(item=>item.id===filterId);
            const warn=(en,cn)=>{mailError=t(en,cn);renderMail()};
            if(!s||!sameRules(s.rules,filters))return warn('Save your latest conditions first.','请先保存最新筛选条件。');
            const list=stocks();
            if(!list.some(row=>filters.every(([key])=>finite(row[key])) ) ||
                (filters.some(([key])=>key==='adr') && chartStatus!=='ok') ||
                (filters.some(([key])=>key==='week'||key==='month') && !feed?.scores) ||
                (filters.some(([key])=>['cap','day','upside'].includes(key)) && !site.time().live))
                return warn('Waiting for the latest readings. Please try again shortly.','正在等待最新数据，请稍后重试。');
            if(!confirm(t('Turn on daily emails for “'+s.name+'”? Your combined screener digest will be in English. You can unsubscribe anytime.',
                '确认订阅“'+s.name+'”的每日邮件？所有选股订阅将以简体中文汇总发送，可随时退订。')))return;
            changeMail('subscribe',{id:s.id,consent:true,locale:zh()?'zh-CN':'en',rules:s.rules,
                current:rules.advance(list,s.rules,null).current});
        }
        function savedControls() {
            if(view!=='screen'||!$('.it-saved'))return;
            const current=saved.find(s=>s.id===filterId);
            const names=saved.map(s=>btn('choose',esc(s.name),'it-outline','data-id="'+esc(s.id)+'" aria-pressed="'+(s===current)+'"')).join('');
            $('.it-saved').innerHTML='<div class="it-saved-row"><input maxlength="48" class="it-name" aria-label="'+t('Screen name','筛选名称')+'" placeholder="'+t('Name this screen','输入筛选名称')+'" value="'+esc(screenName)+'">'+
                btn('save',current?t('Update','更新'):l('save'),'it-primary')+
                (current?btn('delete',t('Delete','删除'),'it-link'):'')+'</div>'+
                '<small class="it-note">'+t('Saved on this device. Reopen a saved screen to see new matches since your last check.','筛选方案保存在本设备上。再次打开已保存的方案，可查看上次检查后新增的股票。')+'</small>'+
                '<div class="it-chips">'+names+'</div><div class="it-message" role="status"></div><div class="it-mail"></div>';
            renderMail();
        }
        function loadSaved() {
            saved=[];owner=site.owner();loaded=true;
            try {
                const data=JSON.parse(localStorage.getItem(localKey())||'[]');
                saved=data.filter(s=>typeof s.name==='string'&&typeof s.id==='string'&&rules.validate(s.rules)&&Array.isArray(s.current));
            } catch {loaded=false}
            savedControls();
        }
        function save(remove) {
            const say=v=>{if($('.it-message'))$('.it-message').textContent=v};
            if(!loaded)return say(t('Device storage unavailable.','无法访问本设备存储空间。'));
            const name=$('.it-name').value.trim();
            if(!remove&&(!name||!filters.length||!rules.validate(filters)))return say(t('Enter a name and valid conditions.','请填写名称和有效的筛选条件。'));
            if(owner&&filterId&&mailEnabled()){
                if(!mail||mailBusy)return say(t('Check your email settings first.','请先查看邮件设置。'));
                const alert=mail.screens.find(s=>s.id===filterId);
                if(alert&&(remove||!sameRules(filters,alert.rules)))
                    return say(t('Turn off emails for this screen before changing its conditions or deleting it.',
                        '修改此方案的筛选条件或删除方案前，请先关闭该方案的邮件。'));
            }
            if(remove&&!confirm(t('Delete this screen?','删除该筛选吗？')))return;
            const id=filterId||crypto.randomUUID();
            const next=saved.filter(s=>s.id!==id);
            if(!remove){
                const list=stocks();
                if(!list.some(r=>filters.every(([k])=>finite(r[k]))))return say(t('Waiting for readings for these conditions.','所选条件暂无可用数据。'));
                next.push({id,name,rules:filters.map(a=>a.slice()),current:rules.advance(list,filters,null).current});
            }
            if(next.length>10)return say(t('You can save up to 10 screens.','最多可保存 10 个筛选。'));
            try {
                localStorage.setItem(localKey(),JSON.stringify(next));
                saved=next;screenName=remove?'':name;filterId=remove?'':id;matches.clear();
                savedControls();update();say(remove?t('Screen deleted','筛选已删除'):t('Screen saved','筛选已保存'));
            } catch {say(t('Device storage unavailable.','无法访问本设备存储空间。'))}
        }
        function checkMatches(rows){
            const s=saved.find(z=>z.id===filterId);
            if(!s||JSON.stringify(s.rules)!==JSON.stringify(filters))return;
            const {current,added}=rules.advance(rows,filters,s.current);
            added.forEach(k=>matches.add(k));
            if(JSON.stringify(current)!==JSON.stringify(s.current)) {
                try{
                    const disk=JSON.parse(localStorage.getItem(localKey())||'[]');
                    const record=disk.find(x=>x.id===s.id);
                    if(record&&JSON.stringify(record.rules)===JSON.stringify(filters)){
                        s.current=record.current=current;
                        localStorage.setItem(localKey(),JSON.stringify(disk));
                    }
                }catch{}
            }
        }
        function pct(v) {
            return !finite(v)?'—':(v>0?'+':'')+fmt(v,2)+'%';
        }
        const tone=n=>n>0?'it-up':n<0?'it-down':'';
        let priorRS={},sortByAbs=false;
        function rememberRS() {
            if(view!=='portfolio'||!feed?.scores)return;
            const key='it-rs:'+(site.owner()||'guest');
            try {
                const before=JSON.parse(localStorage.getItem(key)||'{}');
                priorRS=before.date===feed.asOf ? before.prior||{} : before.date<feed.asOf ? before.rows||{} : {};
                const rows={};
                for(const symbol of site.stars('all')) {
                    const r=feed.scores.get(symbol);
                    if(r)rows[symbol]={...r,at:feed.asOf};
                }
                localStorage.setItem(key,JSON.stringify({date:feed.asOf,rows,prior:priorRS}));
            } catch {priorRS={}}
        }
        function changes(x,key) {
            const old=priorRS[x.ticker];
            if(!finite(old?.[key])||!finite(x[key]))return '';
            const delta=x[key]-old[key];
            return '<small class="'+tone(delta)+'">'+(delta>0?'+':'')+fmt(delta,2)+t(' pp vs ',' 个百分点，对比 ')+date(old.at)+'</small>';
        }
        function summary(list) {
            const buckets=new Map(),available=new Set(site.rows().map(r=>r.Ticker));
            for(const x of list) {
                const group=!x.sector&&window.SimilarStocks?.match(x.ticker,available);
                const sector=group?(zh()?group.zh:group.en):x.sector?(zh()?sectorNames[x.sector]||x.sector:x.sector):l('unknown');
                buckets.set(sector,(buckets.get(sector)||0)+1);
            }
            const mover=list.filter(x=>finite(x.day)).sort((a,b)=>Math.abs(b.day)-Math.abs(a.day))[0];
            const signal=n=>list.filter(x=>finite(x.adr)&&x.adr*n>=3).length;
            const event=list.filter(x=>x.event).sort((a,b)=>a.event.localeCompare(b.event));
            const revisions=list.filter(x=>x.rev).sort((a,b)=>Date.parse(b.rev.at)-Date.parse(a.rev.at)).slice(0,4);
            return '<div class="it-highlights">'+btn('sort', '<small>'+t('Biggest move','当日波动最大')+'</small><b>'+(mover?esc(mover.ticker)+' '+pct(mover.day):'—')+'</b>','','data-sort="day" data-abs')+
                btn('sort','<small>'+t('Oversold','超卖')+' ≤ −3×</small><b>'+signal(-1)+'</b>','','data-sort="adr" data-asc')+
                btn('sort','<small>'+t('Overbought','超买')+' ≥ 3×</small><b>'+signal(1)+'</b>','','data-sort="adr"')+'</div>'+
                '<div class="it-summary"><div><h3>'+t('Sectors & industries by stock count','行业占比（按股票数量）')+'</h3>'+
                [...buckets].sort((a,b)=>b[1]-a[1]).map(([s,n])=>'<div class="it-sector"><span>'+esc(s)+'</span><i><em style="width:'+n/list.length*100+'%"></em></i><b>'+fmt(n/list.length*100)+'%</b></div>').join('')+
                '</div><div><h3>'+t('Latest revisions','近期目标价调整')+' · '+q()+'</h3>'+
                (revisions.map(x=>btn(x.rev.observed?'company':'history',esc(x.ticker)+(x.rev.observed?'*':'')+' <b class="'+tone(x.revision)+'">'+pct(x.revision)+'</b> · '+date(x.rev.at),'it-link','data-symbol="'+esc(x.ticker)+'"')).join('')||
                '<small>'+t('No comparable revisions recorded.','暂无同一季度的可比调整。')+'</small>')+
                (revisions.some(x=>x.rev.observed)?'<small>'+t('* Change since the previous model seen on this device.','* 与本设备上次记录的模型相比。')+'</small>':'')+
                '<h3>'+l('event')+'</h3>'+(event.map(x=>'<div>'+esc(x.ticker)+' · '+esc(x.event)+(dates[x.ticker]===x.event?t(' (mine)','（自填）'):'')+'</div>').join('')||'<small>'+t('No confirmed dates available.','暂无已确认的财报日期。')+'</small>')+calendar()+'</div></div>'+
                '<p class="it-note">'+t('RS changes compare your last saved snapshot on this device in percentage points.','相对强度变化与本设备上次保存的数据比较，单位为百分点。')+'</p>';
        }
        function grid(list) {
            const names={ticker:t('Stock','股票'),base:t('Base','基础分'),upside:l('upside'),day:t('Day','当日'),adr:'ADR',week:t('1W RS','1周 RS'),month:t('1M RS','1月 RS'),cap:t('Cap','市值')};
            const cols=Object.keys(names);
            const head=cols.map(k=>btn('sort',names[k]+(sort===k?(descending?' ↓':' ↑'):'')+(sort===k&&sortByAbs?' |%|':''),'','data-sort="'+k+'"')).join('');
            list.sort((a,b)=>{
                const A=a[sort],B=b[sort];
                if(sort==='ticker')return A.localeCompare(B)*(descending?-1:1);
                if(!finite(A)||!finite(B))return Number(finite(B))-Number(finite(A));
                return ((sortByAbs?Math.abs(A)-Math.abs(B):A-B)*(descending?-1:1))||a.ticker.localeCompare(b.ticker);
            });
            const rows=list.slice(0,page).map(x=>{
                const key=esc(x.ticker),attr='data-symbol="'+key+'"',holding=site.stars('holding').has(x.ticker);
                const part=(k,v)=>'<div class="it-value '+(['base','cap'].includes(k)?'':tone(x[k]))+'"><small>'+names[k]+'</small>'+v+
                    (view==='portfolio'&&['week','month'].includes(k)?changes(x,k):'')+'</div>';
                return '<div class="it-stock"><div class="it-identity"><input aria-label="'+l('compare')+' '+key+'" type="checkbox" data-choose="'+key+'"'+(site.comparable(x.ticker)?'':' disabled title="'+t('Comparison requires a report','对比需要研究报告')+'"')+(selected.has(x.ticker)?' checked':'')+'>'+
                    btn('company','<strong>'+key+'</strong><small>'+esc(x.name)+'</small>','it-company',attr)+
                    btn('star',site.stars('all').has(x.ticker)?'★':'☆','it-star '+(holding?'red':site.stars('all').has(x.ticker)?'gold':''),attr+' aria-label="'+esc(site.starAction(x.ticker))+' '+key+'"')+'</div>'+
                    part('base',finite(x.base)?fmt(x.base):'—')+
                    part('upside',x.why?btn('detail',esc(x.why),'it-explain',attr):pct(x.upside)+(x.ref?'†':''))+
                    part('day',pct(x.day))+part('adr',finite(x.adr)?fmt(x.adr,2)+'×':'—')+
                    part('week',pct(x.week))+part('month',pct(x.month))+part('cap',finite(x.cap)?'$'+MarketCaps.shortUsd(x.cap*1e9):'—')+
                    btn('detail',svg('info'),'it-info',attr+' aria-label="'+key+' '+l('info')+'"')+'</div>';
            }).join('');
            return '<div class="it-table"><div class="it-head">'+head+'</div>'+rows+'</div>'+
                (list.length>page?btn('more',l('load')+' · '+page+' / '+list.length,'it-outline'):'');
        }
        const selectedLink=()=>'<a class="it-compare" '+(selected.size>=2?'href="'+compareUrl([...selected])+'"':'aria-disabled="true"')+'>'+l('compare')+' '+selected.size+' / 5</a>';
        function update() {
            if(!modal.open)return;
            if($('.it-calendar[open]')?.contains(document.activeElement))return;
            if(view==='info'){$('.it-output').innerHTML=detail();return;}
            const ok=rules.validate(filters);
            const included=site.stars(scope);
            const rows=stocks();
            if(view==='screen'&&ok)checkMatches(rows);
            let list=rows.filter(x=>view==='portfolio'?included.has(x.ticker):ok&&rules.matches(x,filters));
            const states=chartStatus==='loading'||feed===undefined?l('pending'):'';
            const warning=[chartStatus==='failed'&&l('charts'),feed===false&&l('rs')].filter(Boolean).join(' · ');
            const msg=states||(warning?warning+' · '+l('none'):'');
            const first=view==='portfolio';
            const empty=first?t('Click a star once for your watchlist and twice for your portfolio.','点一次星标加入自选，再点一次加入持仓。'):!ok?t('Check for missing numbers or duplicate conditions.','请检查空白数值或重复条件。'):l('empty');
            const added=first?[]:list.filter(r=>matches.has(r.ticker));
            const sortOptions=['upside','base','day','adr','week','month','cap'].map(k=>option(k,l(k),sort)).join('');
            $('.it-output').innerHTML=(first?'<p class="it-note">'+t('Red stars mark holdings on this device. Gold stars are on your watchlist.','红星表示本设备上的持仓，金星表示自选股。')+'</p>'+(list.length?summary(list):''):'')+
                '<div class="it-result-head"><strong aria-live="polite">'+list.length+t(' results',' 个结果')+'</strong>'+
                '<select aria-label="'+t('Sort by','排序依据')+'" class="it-sort">'+sortOptions+'</select>'+
                btn('order',descending?'↓':'↑','it-outline','aria-label="'+t('Reverse order','反向排序')+'"')+
                '<span class="it-selection">'+selectedLink()+'</span></div>'+
                (list.length?'<small class="it-note">'+l('compareHint')+t(' with reports using the checkboxes.','，勾选有研究报告的股票即可对比。')+'</small>':'')+
                (msg?'<div class="it-note">'+esc(msg)+' '+(!states?btn('refresh',t('Retry','重试'),'it-link'):'')+'</div>':'')+
                (added.length?'<div class="it-new">'+t('New matches','新增匹配')+' · '+added.map(r=>btn('company',esc(r.ticker),'it-link','data-symbol="'+esc(r.ticker)+'"')).join('')+'</div>':'')+
                (list.length?grid(list):'<p class="it-empty">'+empty+'</p>')+
                '<small class="it-note">† '+l('dated')+' · '+q()+t(' model upside · USD market caps',' 模型上涨空间 · 市值以美元计')+'</small>'+statusLine();
        }
        function open(next,ticker='') {
            view=next;symbol=ticker;page=40;matches.clear();selected.clear();scope='all';sort='upside';descending=true;sortByAbs=false;
            today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto'}).format(Date.now());
            if(owner!==site.owner()) {screenName=filterId='';filters=[['base','ge',70]];saved=[];priorRS={}}
            owner=site.owner();
            try{dates=JSON.parse(localStorage.getItem(dateKey())||'{}')||{}}catch{dates={}}
            modal.innerHTML='<div class="it-title">'+svg(view)+'<h2 id="investor-title">'+l(view)+'</h2>'+btn('close','×','','aria-label="'+l('close')+'"')+'</div><section class="it-body">'+
                (active()?'<div class="it-controls">'+controls()+'</div>':'')+'<div class="it-output"></div></section>';
            modal.showModal();modal.scrollTop=0;
            mail=null;mailBusy=false;mailError='';mailRequest++;
            if(view==='screen'){loadSaved();changeMail('state')}
            if(view==='portfolio')rememberTargets();
            refresh();rememberRS();update();
        }
        function redraw() {
            $('.it-controls').innerHTML=controls();savedControls();update();
        }
        modal.addEventListener('input',e=>{
            const target=e.target;
            if(target.matches('.it-name')){screenName=target.value;return}
            if(!target.dataset.key)return;
            const i=[...modal.querySelectorAll('.it-rule')].indexOf(target.closest('.it-rule'));
            const k=target.dataset.key;
            filters[i][k==='number'?2:k==='op'?1:0]=k==='number'?(finite(target.valueAsNumber)?target.valueAsNumber:null):target.value;
            if(k==='field')target.closest('.it-rule').outerHTML=condition(filters[i],i);
            matches.clear();selected.clear();page=40;update();
        });
        modal.addEventListener('change',e=>{
            const el=e.target, ticker=el.dataset.choose;
            if(ticker){
                if(el.checked&&selected.size>=5){el.checked=false;return}
                if(el.checked)selected.add(ticker);else selected.delete(ticker);
                $('.it-selection').innerHTML=selectedLink();
            }
            if(el.matches('.it-calendar select'))$('.it-calendar input').value=dates[el.value]||'';
            if(el.matches('.it-sort')){sort=el.value;sortByAbs=false;descending=true;update()}
        });
        modal.addEventListener('click',e=>{
            const b=e.target.closest('button[data-do]');
            if(!b)return;
            const {do:act,symbol:k}=b.dataset;
            switch(act) {
            case 'close':modal.close();return;
            case 'refresh':stamp=0;refresh();return;
            case 'removeDate':case 'date':{
                const input=$('.it-calendar input'),stock=$('.it-calendar select').value;
                if(act==='date' && (!input.value||!input.reportValidity())){input.focus();return}
                if(act==='date')dates[stock]=input.value;else delete dates[stock];
                try {localStorage.setItem(dateKey(),JSON.stringify(dates))}catch{}
                $('.it-calendar').open=false;
                update();return;
            }
            case 'mail-login':modal.close();document.getElementById('account-link')?.click();return;
            case 'mail-retry':changeMail('state');return;
            case 'mail-on':subscribe();return;
            case 'mail-remove':changeMail('remove',{id:b.dataset.id});return;
            case 'mail-off':if(confirm(t('Turn off all screener emails?','关闭所有选股邮件？')))changeMail('clear');return;
            case 'save':case 'delete':save(act==='delete');return;
            case 'company':site.company(k,b);return;
            case 'history':site.history(k,b);return;
            case 'detail':openInfo(k);return;
            case 'star':site.star(k);return;
            case 'sort':descending=b.hasAttribute('data-asc')?false:b.hasAttribute('data-abs')?true:sort===b.dataset.sort?!descending:true;
                sort=b.dataset.sort;sortByAbs=b.hasAttribute('data-abs');update();return;
            case 'order':descending=!descending;update();return;
            case 'more':page+=40;update();return;
            case 'scope':scope=b.dataset.set;break;
            case 'add':if(filters.length<14)filters.push([rules.fields.find(k=>!filters.some(([key])=>key===k))||'base','gt',0]);break;
            case 'sign':{
                const r=filters[+b.dataset.i];
                if(finite(r[2]))r[2]=-r[2];
                break;
            }
            case 'drop':filters.splice(+b.dataset.i,1);break;
            case 'reset':case 'example':filterId=screenName='';filters=act==='reset'?[]:example();break;
            case 'choose':{
                const s=saved.find(a=>a.id===b.dataset.id);
                if(!s)return;
                filterId=s.id;screenName=s.name;filters=s.rules.map(rule=>rule.slice());break;
            }
            default:return;
            }
            mailError="";matches.clear();selected.clear();page=40;redraw();
        });
        function openInfo(key) {
            if(!modal.open)return open('info',key);
            symbol=key;
            const info=document.createElement('dialog');info.className='investor-dialog it-overlay';
            info.setAttribute('aria-label',l('info'));
            info.innerHTML='<div class="it-title"><h2>'+l('info')+'</h2><button type="button" aria-label="'+l('close')+'">×</button></div><div class="it-body">'+detail()+'</div>';
            info.onclick=e=>{if(e.target.closest('button')){if(e.target.closest('[data-do=refresh]')){stamp=0;refresh()}info.close()}};
            info.onclose=()=>info.remove();document.body.append(info);info.showModal();
        }
        bar.onclick=e=>{const b=e.target.closest('button');if(b)open(b.dataset.do)};
        document.addEventListener('click',e=>{
            const el=e.target.closest('[data-stock-info]');
            if(el){e.stopPropagation();e.preventDefault();openInfo(el.dataset.stockInfo)}
        },true);
        document.addEventListener('portfolio:languagechange',toolbar);
        modal.addEventListener('click',e=>{if(e.target===modal&&e.clientX!==0){
            const b=modal.getBoundingClientRect();
            if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)modal.close();
        }});
        toolbar();
        const entry=new URLSearchParams(location.search).get('tools');
        if(entry==='screen'||entry==='portfolio')setTimeout(()=>open(entry),300);
        return {update(){
            if(owner!==site.owner() && modal.open && active()) {open(view);return}
            if(modal.open&&$('.it-calendar[open]')?.contains(document.activeElement))return;
            if(view==='portfolio' && modal.open) {rememberTargets();rememberRS();$('.it-controls').innerHTML=controls()}
            update();
        },scores(next){feed=next||false;if(modal.open){rememberRS();update()}},visible:()=>modal.open};
    }
    window.InvestorTools={create,reason};
})();
