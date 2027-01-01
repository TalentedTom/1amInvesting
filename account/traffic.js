// Load the dashboard renderer only on an authorized account's request.
const languages={
    en:{
        back:'← Back',filter:'Explore by source',all:'All crawlers & referrals',title:'AI traffic',period:'Reporting period',days:['Today','7 days','30 days'],
        refresh:'Refresh',wait:'Loading traffic…',error:'Couldn’t load traffic. Try refreshing.',time:'Toronto time',
        bots:'Crawler requests',refs:'AI referrals',search:'Search bots',trend:'Daily requests',
        companies:'Companies',pages:'Research & pages',sources:'Referring assistants',agents:'AI & data crawlers',
        engines:'Search crawlers',empty:'No requests recorded',none:'No matching requests yet for this period.',
        note:'Counts begin when tracking goes live. Bot names come from request headers. Referrals use a recognized assistant domain or source tag. Both can be missing or misidentified. Counts include repeat requests.',
        detail:'Search bots are separate. Company and page totals include crawler requests and AI referrals. Comparisons count toward both companies.',
        cats:{home:'Website & tools',library:'Research library',weekly:'Weekly updates',profile:'Company pages',comparison:'Comparisons',pairdata:'Comparison data',compare:'Compare directory',
            json:'Company data',pdf:'PDF reports',sector:'Sectors',feed:'RSS feeds',catalog:'Research catalog',guide:'llms.txt',sitemap:'Sitemap'}
    },
    'zh-CN':{
        back:'← 返回',filter:'按来源查看',all:'全部爬虫及引荐访问',title:'AI 流量',period:'统计时段',days:['今天','7 天','30 天'],
        refresh:'刷新',wait:'正在加载流量数据…',error:'未能加载流量数据，请刷新重试。',time:'多伦多时间',
        bots:'爬虫请求',refs:'AI 引荐访问',search:'搜索引擎爬虫',trend:'每日请求量',
        companies:'公司',pages:'研究与页面',sources:'引荐访问来源',agents:'AI 与数据爬虫',engines:'搜索引擎爬虫',
        empty:'暂无记录',none:'所选时段暂无相关请求。',
        note:'数据从统计功能上线时开始记录。爬虫名称根据请求头识别，AI 引荐访问根据来源域名或标记识别，两者都可能漏计或误判。重复请求会计入总数。',
        detail:'搜索引擎爬虫单独统计。公司和页面数据包括 AI 与数据爬虫请求以及 AI 引荐访问。对比页的请求会分别计入两家公司。',
        cats:{home:'主页与工具',library:'研究库',weekly:'每周更新',profile:'公司页面',comparison:'公司对比',pairdata:'对比数据',compare:'对比目录',json:'公司数据',
            pdf:'PDF 研究报告',sector:'行业',feed:'RSS 订阅',catalog:'研究目录',guide:'llms.txt',sitemap:'站点地图'}
    }
};
function create(tag,cls='',text=''){
    const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
function button(text,action){
    const b=create('button','',text);b.type='button';b.onclick=action;return b;
}
const keys=['bots','refs','search'];
export function openTraffic(panel,lang,request,close){
    let current=0,days=7,report,failed=false;
    function render(){
        const t=languages[lang],fmt=n=>n.toLocaleString(lang);
        const controls=create('div','traffic-controls'),period=create('div','traffic-period');
        period.setAttribute('role','group');period.setAttribute('aria-label',t.period);
        const back=button(t.back,()=>close(false)),reload=button('↻ '+t.refresh,()=>load(days,true));
        [1,7,30].forEach((d,i)=>{
            const b=button(t.days[i],()=>load(d,true));b.setAttribute('aria-pressed',String(d===days));
            period.append(b);
        });
        controls.append(back,period,reload);
        panel.replaceChildren(controls,create('h2','traffic-title',t.title));
        if(!report){
            const message=create('p','traffic-note',failed?t.error:t.wait);
            message.setAttribute('role','status');panel.append(message);return;
        }
        const {daily,totals}=report;
        const date=daily[0].date+(days>1?' – '+daily.at(-1).date:'');
        panel.append(create('p','traffic-note',date+' · '+t.time));
        const stats=create('div','traffic-stats');
        for(const k of keys){
            const box=create('div','traffic-stat '+k);
            box.append(create('span','',t[k]),create('strong','',fmt(totals[k])));stats.append(box);
        }
        panel.append(stats);
        citationBlock(panel,lang,report.citations,async data=>{
            const active=current;
            const res=await request('citations=1',data);
            if(active!==current)return;
            if([401,403].includes(res.status))return close(true);
            if(!res.ok)throw Error();
            const snapshot=await res.json();
            if(active!==current)return;
            report.citations=snapshot;
            render();
        });
        if(!keys.some(k=>totals[k]))panel.append(create('p','traffic-empty',t.none));
        else {
            if(days>1){
                const chart=create('div','traffic-trend'),bars=create('div','traffic-bars');
                chart.append(create('h3','',t.trend),bars);
                const peak=Math.max(...daily.map(row=>keys.reduce((s,k)=>s+row[k],0)));
                const caption=create('output','traffic-date');
                for(const day of daily){
                    const label=day.date+' · '+keys.map(k=>t[k]+' '+fmt(day[k])).join(' · ');
                    const show=()=>{caption.textContent=label};
                    const bar=button('',show);bar.onpointerenter=bar.onfocus=show;bar.setAttribute('aria-label',label);
                    for(const k of keys){
                        const part=create('span',k);part.style.height=(100*day[k]/peak)+'%';bar.append(part);
                    }
                    bars.append(bar);show();
                }
                chart.append(caption);panel.append(chart);
            }
            const grid=create('div','traffic-grid'),breakdown=create('div','traffic-grid');
            function list(title,values,kind,target=grid){
                const block=create('section','traffic-list');
                block.append(create('h3','',title));
                const items=Object.entries(values);
                const num=value=>kind==='companies'?value.bots+value.refs:value;
                items.sort(([a,x],[b,y])=>num(y)-num(x)||a.localeCompare(b));
                const rows=create('div','traffic-rows');
                if(!items.length)rows.append(create('p','traffic-note',t.empty));
                for(const [key,value] of items){
                    const item=create('div','traffic-row');
                    const name=kind==='pages'?t.cats[key]||key:key;
                    const desc=create('div','traffic-name',name);
                    if(kind==='companies'){
                        desc.append(create('small','',t.bots+' '+fmt(value.bots)+' · '+t.refs+' '+fmt(value.refs)));
                    }
                    const fill=create('span','traffic-line '+kind);
                    fill.style.width=(100*num(value)/num(items[0][1]))+'%';
                    item.append(desc,create('strong','',fmt(num(value))),fill);rows.append(item);
                }
                block.append(rows);target.append(block);
            }
            const label=create('label','traffic-filter',t.filter),select=create('select');
            select.append(new Option(t.all,''));
            for(const name of Object.keys(report.bySource).sort())select.append(new Option(name,name));
            select.onchange=()=>{
                const source=report.bySource[select.value]||report;
                breakdown.replaceChildren();
                list(t.companies,source.companies,'companies',breakdown);
                list(t.pages,source.pages,'pages',breakdown);
            };
            select.onchange();label.append(select);panel.append(label,breakdown);
            list(t.agents,report.bots,'bots');list(t.sources,report.refs,'refs');
            if(totals.search)list(t.engines,report.search,'search');
            panel.append(grid);
        }
        panel.append(create('p','traffic-note',t.note+' '+t.detail));
    }
    async function load(period,focus=false){
        days=period;report=null;failed=false;
        const run=++current;
        render();
        const focusButton=()=>panel.querySelector(focus?'[aria-pressed=true]':'button')?.focus({preventScroll:true});
        focusButton();
        try {
            const res=await request('days='+period);
            if(run!==current)return;
            if([401,403].includes(res.status))return close(true);
            if(!res.ok)throw Error();
            const data=await res.json();
            if(run!==current)return;
            report=data;
        } catch {if(run!==current)return;failed=true;}
        const refocus=panel.contains(document.activeElement);
        render();if(refocus)focusButton();
    }
    load(days);
    return {dispose(){current++;report=null;panel.replaceChildren();},language(next){lang=next;render();}};
}


function citationBlock(panel, lang, data, save) {
    const zh=lang==='zh-CN', t=(en,cn)=>zh?cn:en;
    const box=create('section','traffic-citations');
    box.append(create('h3','',t('AI citations','AI 引用')));
    if (data) {
        box.append(create('strong','',data.total.toLocaleString(lang)+t(' page citations',' 次页面引用')),
            create('p','traffic-note',`Bing AI Performance · ${data.start} – ${data.end} · ${data.pages}${t(' pages',' 个页面')}`));
        const ranking=create('details');
        ranking.append(create('summary','',t('Most cited pages','引用次数最多的页面')));
        for (const [path,n] of data.top) {
            const row=create('div','citation-row'),link=create('a','',path);
            link.href='https://www.1aminvesting.com'+path;
            link.target='_blank';link.rel='noopener noreferrer';
            row.append(link,create('strong','',n.toLocaleString(lang)));
            ranking.append(row);
        }
        box.append(ranking);
    } else box.append(create('p','traffic-note',t('No Bing citation report imported yet.','尚未导入必应引用报告。')));
    box.append(create('p','traffic-note',t('Counts come from the latest Bing Pages export for its own date range. One answer can cite several pages.','引用次数来自最新导入的必应页面报告，按报告日期单独统计。一个回答可引用多个页面。')));
    const upload=create('details');
    upload.append(create('summary','',t('Import Bing citations','导入必应引用报告')));
    const help=create('a','',t('Bing Webmaster Tools ↗','必应网站管理员工具 ↗'));
    help.href='https://www.bing.com/webmasters/';help.target='_blank';help.rel='noreferrer noopener';
    upload.append(help,create('p','traffic-note',t('Export AI Performance → Pages as CSV. Enter the export dates. Saving replaces the displayed report.','请导出 AI 性能报告中“页面”的 CSV 文件，填写报告日期。保存后将替换当前显示的报告。')));
    const form=create('form','citation-form');
    const input=(text,type)=>{
        const label=create('label','',text),el=create('input');
        el.type=type; el.required=true;
        if(type==='date') el.max=new Date().toISOString().slice(0,10);
        label.append(el);form.append(label);return el;
    };
    const start=input(t('Start date','开始日期'),'date'),end=input(t('End date','结束日期'),'date');
    const file=input(t('Pages CSV','页面 CSV 文件'),'file');file.accept='.csv,text/csv';
    const submit=create('button','',t('Save report','保存报告'));
    const status=create('p','traffic-note');status.setAttribute('role','status');
    form.append(submit,status);
    form.onsubmit=async e=>{
        e.preventDefault();submit.disabled=true;
        status.textContent=t('Checking report…','正在检查报告…');
        try {
            const f=file.files[0];
            if(!f || f.size>1500000 || start.value>end.value)throw Error();
            await save({start:start.value,end:end.value,csv:await f.text()});
        } catch {
            status.textContent=t('Could not save. Check the dates, site and Pages CSV with URL and Citations columns.','保存失败，请检查日期、网站和页面 CSV 中的网址与引用次数列。');
            submit.disabled=false;
        }
    };
    upload.append(form);box.append(upload);panel.append(box);
}
