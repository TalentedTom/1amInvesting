// Index treemap. Only market cap controls area. Color follows the selected metric.
(function (root) {
    'use strict';
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
    const metrics = ['upside', 'week', 'month', 'day'];
    const thresholds = {upside:[10,25,50], week:[2,5,10], month:[5,10,20], day:[1,2,3]};
    const colors = ['#db263f','#bc3349','#8b394c','#5f394a','#374254','#21554e','#11705a','#00835b','#009958'];
    function shade(n, key, zh) {
        if (!Number.isFinite(n)) return '';
        const step = n === 0 ? 0 : 1 + thresholds[key].filter(limit => Math.abs(n) >= limit).length;
        return colors[4 + (zh ? -1 : 1) * Math.sign(n) * step];
    }
    function change(value) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (typeof value !== 'string' || !/^[+−-]?\d+(\.\d+)?%$/.test(value.trim())) return null;
        return parseFloat(value.trim().replace('−','-'));
    }

    function dailySnapshot(feed) {
        if (!feed?.changes || typeof feed.changes!=='object' || Array.isArray(feed.changes) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(feed.asOf) || !Number.isFinite(Date.parse(feed.asOf))) return null;
        return feed;
    }
    function indexWeights(items, feed, baselineDate) {
        // Never mix partially loaded market caps with the stored index weights.
        if (!dailySnapshot(feed) || feed.asOf < baselineDate || !feed.caps ||
            !items.every(({issuer}) => Number.isFinite(feed.caps[issuer]) && feed.caps[issuer] > 0 &&
                Number.isFinite(feed.changes[issuer]))) return null;
        return feed.caps;
    }
    function dailyMove(state,row) {
        // Keep a dated batch internally consistent even if one listing has no regular trade yet.
        if (state.indexDay) {
            const value=state.indexDay.changes[row.ticker];
            return Number.isFinite(value) ? value : null;
        }
        return change(state.quotes?.[row.ticker]?.change_pct ?? state.quotes?.[row.issuer]?.change_pct);
    }

    // Squarify successive strips along the shorter side. Keep subpixel boundaries
    // so a very small constituent never loses its share to rounding.
    function layout(items, x, y, w, h) {
        if (!items.length || w <= 0 || h <= 0) return [];
        const sorted = items.slice().sort((a,b) => b.cap - a.cap);
        const ratio = w * h / sorted.reduce((sum, item) => sum + item.cap, 0);
        const result = [];
        for (let i=0; i<sorted.length;) {
            const vertical = w >= h, side = vertical ? h : w;
            const max = sorted[i].cap * ratio;
            let j=i, area=0, worst=Infinity;
            while (j < sorted.length) {
                const min = sorted[j].cap * ratio, next = area + min;
                const depth2 = (next / side) ** 2;
                const quality = Math.max(max / depth2, depth2 / min);
                if (quality > worst) break;
                area = next;
                worst = quality;
                j++;
            }
            const d = area / side;
            let offset=0;
            for (; i<j; i++) {
                const item=sorted[i], length=item.cap * ratio / d;
                result.push(vertical ? {item,x,y:y+offset,w:d,h:length} : {item,x:x+offset,y,w:length,h:d});
                offset += length;
            }
            if (vertical) { x+=d; w-=d; } else { y+=d; h-=d; }
        }
        return result;
    }
    const industries = new Map();
    for (const [en,zh,syms] of root.SP500_INDUSTRIES || []) {
        for (const sym of syms.split(' ')) industries.set(sym, {en,zh});
    }
    for (const [sym,[,,en,zh]] of Object.entries(root.NASDAQ100_DATA?.extra || {})) {
        industries.set(sym, {en,zh});
    }
    const paths={
        back:'M20 12H4m7-7-7 7 7 7', minus:'M5 12h14', plus:'M5 12h14M12 5v14',
        home:'M4 10a8 8 0 1 1 2 8M4 4v6h6',
        select:'M9 3H3v6m12-6h6v6M3 15v6h6m4-8 8 3-4 1-1 4z',
        pan:'M12 2v20M2 12h20M8 6l4-4 4 4m-8 12 4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4',
        full:'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6',
        exit:'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6',
        info:'M12 11v6m0-10v.3M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0'
    };
    const icon = id => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[id]+'"/></svg>';
    function shareLink(origin, state, detail) {
        const url=new URL('/',origin);
        const p=url.searchParams;
        p.set('heatmap',state.nasdaq?'nasdaq100':'1');
        p.set('metric',detail.metric);
        if(detail.sector) p.set('sector',detail.sector);
        if(detail.industry) p.set('industry',detail.industry);
        if(detail.onlyData) p.set('covered','1');
        p.set('lang',state.language);
        return url.href;
    }
    function create(host, actions) {
        const esc = root.CompanyCards.escape;
        let state, scores, rows=[], visible=[], metric='upside', sector='', industry='', onlyData=false;
        const initial=new URLSearchParams(location.search);
        if(initial.has('heatmap')) {
            if(metrics.includes(initial.get('metric'))) metric=initial.get('metric');
            sector=initial.get('sector')||'';
            industry=initial.get('industry')||'';
            onlyData=initial.get('covered')==='1';
        }
        let expanded=false, pan=false, zoom=1, dx=0, dy=0, width=0, height=0;
        let groups=[], cells=[], frame=0, focusKey='', lastFilter;
        const t = (en,cn) => state.language==='zh-CN' ? cn : en;
        const name = r => industries.get(r.issuer)?.en || 'Other';
        const localIndustry = r => industries.get(r.issuer)?.[t('en','zh')] || t('Other','其他');
        const labels = () => [t('Upside %','上涨空间'),t('1W RS','1周 RS'),t('1M RS','1月 RS'),t('Today %','今日涨跌')];
        function value(r,k=metric) {
            if (k==='upside') return r.upside;
            if (k==='day') return dailyMove(state,r);
            return scores?.scores?.get(r.ticker)?.[k];
        }
        function fmt(v,k=metric) {
            if (!Number.isFinite(v)) return '—';
            if (k==='week'||k==='month') return root.RelativeStrength.formatMove(v);
            if (k==='upside') return root.ResearchRoster.upsideText(v);
            const amount = +Math.abs(v).toFixed(2);
            return (amount ? v>0?'+':'−' : '') + amount + '%';
        }
        const targetLabel = r => r?.target && r.target!=='—'
            ? actions.quarter(state.horizon)+t(' target','目标价')+' $'+r.target : '';
        const one = selector => host.querySelector(selector);
        const btn = key => '<button type="button" data-map="'+key+'">'+icon(key)+'</button>';
        host.innerHTML = `<div class="hm-toolbar">
            <div class="hm-index" role="group">
                <button type="button" data-index="sp500"></button>
                <button type="button" data-index="nasdaq100"></button>
            </div>
            <div class="hm-path">
                ${btn('back')}
                <div class="hm-scope"><select></select><span aria-hidden="true">⌄</span></div>
                <strong class="hm-branch"></strong>
            </div>
            <div class="hm-metrics" role="group">${metrics.map(k=>'<button type="button" data-metric="'+k+'"></button>').join('')}</div>
            <div class="hm-tools">${btn('select')}${btn('pan')}<i></i>${btn('minus')}
                <button type="button" data-map="home"></button>${btn('plus')}<i></i>${btn('full')}${btn('info')}</div>
        </div>
        <div class="hm-context">
            <span class="hm-desc"></span>
            <button type="button" data-map="share"></button>
            <button type="button" class="hm-coverage" data-map="coverage"></button>
        </div>
        <div class="hm-help" hidden></div>
        <div class="hm-frame" tabindex="0" role="group">
            <div class="hm-layer"></div><div class="hm-box" hidden></div>
            <div class="hm-tip" role="tooltip" hidden></div>
        </div>
        <div class="hm-footer"><div class="hm-caption"></div><div class="hm-scale"></div></div>`;
        const viewport=one('.hm-frame'), layer=one('.hm-layer'), tip=one('.hm-tip'), box=one('.hm-box');
        const tool = k => one('[data-map="'+k+'"]');
        const picker=one('select');
        const help=one('.hm-help');
        function toolbar() {
            const texts={
                back:t('Go back','返回上一级'), select:t('Drag a box to zoom','框选放大'),pan:t('Drag to pan','拖动平移'),
                minus:t('Zoom out','缩小'),plus:t('Zoom in','放大'),home:t('Reset zoom','重置缩放'),
                full:expanded?t('Exit full screen','退出全屏'):t('Full screen','全屏'),
                info:t('Map controls','操作说明')
            };
            for (const [k,text] of Object.entries(texts)) {
                const b=tool(k); b.title=text; b.setAttribute('aria-label',text);
            }
            tool('full').innerHTML=icon(expanded?'exit':'full');
            tool('back').hidden=!sector;
            tool('info').setAttribute('aria-expanded',String(!help.hidden));
            tool('select').setAttribute('aria-pressed',String(!pan));
            tool('pan').setAttribute('aria-pressed',String(pan));
            viewport.classList.toggle('hm-pan',pan);
            viewport.setAttribute('aria-label',t('Company heat map. Use arrow keys to move, Enter to open, plus and minus to zoom.','公司热力图。用方向键移动，回车键打开，加减键缩放。'));
            help.textContent=t('Select a sector to see its industries. Select an industry heading to focus, or a stock to open its overview. Scroll to zoom. Drag a box to enlarge it, or Shift-drag to pan. On touchscreens, pinch to zoom and drag to pan. Press Esc to step back.',
                '选择板块查看细分行业，点击行业标题放大，点击股票查看公司概况。滚轮缩放，拖框放大，按住 Shift 拖动平移。触屏上双指缩放，放大后单指拖动。按 Esc 返回。');
            one('.hm-index').setAttribute('aria-label',t('Index','指数'));
            const sp=one('[data-index=sp500]'), nd=one('[data-index=nasdaq100]');
            sp.textContent=t('S&P 500','标普500');
            nd.textContent=t('Nasdaq-100','纳斯达克100');
            sp.setAttribute('aria-pressed',String(!state.nasdaq));
            nd.setAttribute('aria-pressed',String(!!state.nasdaq));
            nd.disabled=!root.NASDAQ100_DATA;
            picker.setAttribute('aria-label',t('Choose a sector','选择板块'));
            picker.innerHTML='<option value="">'+t('All sectors','全部板块')+'</option>'+[...new Set(rows.map(r=>r.sector))].sort()
                .map(s=>'<option value="'+esc(s)+'">'+esc(actions.sectorName(s))+'</option>').join('');
            picker.value=sector;
            one('.hm-branch').textContent=industry&&visible.length?localIndustry(visible[0]):'';
            one('.hm-metrics').setAttribute('aria-label',t('Color by','着色指标'));
            metrics.forEach((k,i)=>{
                const b=one('[data-metric="'+k+'"]');
                b.textContent=labels()[i];
                b.setAttribute('aria-pressed',String(k===metric));
            });
            const subset=rows.filter(r=>(!sector||r.sector===sector)&&(!industry||name(r)===industry));
            const count=subset.filter(r=>Number.isFinite(value(r))).length;
            tool('share').textContent=t('Share','分享')+' ↗';
            const coverage=tool('coverage');
            coverage.textContent=(onlyData?'✓ ':'')+t('With data','有数据')+'  '+count+' / '+subset.length;
            coverage.title=t('Show only companies with data','仅显示有数据的公司');
            coverage.setAttribute('aria-pressed',String(onlyData));
            const stamp = state.quoteTime ? new Date(state.quoteTime).toLocaleString(t('en-US','zh-CN'),{
                timeZone:'America/Toronto',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET' : '—';
            const dayInfo = state.indexDay ?
                actions.date(state.indexDay.asOf)+t(' · Change from previous close',' · 较前一交易日收盘价涨跌') :
                t('Portfolio quotes · Updated ','自选股票行情 · 更新于 ')+stamp;
            const info = metric==='upside' ? actions.quarter(state.horizon)+t(' model targets',' 模型目标价')+
                (state.factor===1?'':' × '+state.factor)+t(' · Includes research reference prices',' · 含研究参考价')
                : metric==='day'?dayInfo :
                t('RS vs QQQ','相对 QQQ 强度')+' · '+(scores?actions.date(scores.asOf):scores===undefined?t('Loading…','加载中…'):t('Unavailable','暂无数据'));
            one('.hm-desc').textContent=info;
            one('.hm-caption').textContent=state.capDate ?
                t('Area by market cap · ','面积按市值加权 · ')+actions.date(state.capDate) :
                t('Area by market cap · Retrieved ','面积按市值加权 · 采集于 ')+actions.date(root.NASDAQ100_DATA.retrieved);
            const [a,b,c]=thresholds[metric];
            one('.hm-scale').innerHTML='<span>'+t('No data','暂无数据')+'</span>'+[-c,-b,-a,0,a,b,c].map(n=>
                '<b style="background:'+shade(n,metric,state.language==='zh-CN')+'">'+fmt(n)+'</b>').join('');
        }
        function reset() { zoom=1; dx=dy=0; }
        function zoomAt(z,x=width/2,y=height/2) {
            const next=clamp(z,1,24);
            dx=x-(x-dx)*next/zoom;
            dy=y-(y-dy)*next/zoom;
            zoom=next;
            schedule();
        }
        function schedule() {
            tip.hidden=true;
            if (!frame) frame=requestAnimationFrame(draw);
        }
        function draw() {
            frame=0;
            if (host.hidden) return;
            dx=clamp(dx,width*(1-zoom),0);
            dy=clamp(dy,height*(1-zoom),0);
            tool('home').textContent=Math.round(zoom*100)+'%';
            tool('minus').disabled=zoom<=1;
            tool('plus').disabled=zoom>=24;
            viewport.classList.toggle('hm-zoomed',zoom>1);
            for (const node of cells) {
                const {el,rect,heading}=node;
                const x=rect.x*zoom+dx, y=rect.y*zoom+dy, w=rect.w*zoom,h=rect.h*zoom;
                el.hidden=x+w<0 || y+h<0 || x>width || y>height;
                if (el.hidden) continue;
                const fs=heading?clamp(h*.6,9,16):clamp(Math.min(w/node.units,h*.43),0,40);
                el.style.cssText='transform:translate('+x+'px,'+y+'px);width:'+w+'px;height:'+h+
                    'px;font-size:'+fs+'px;'+(heading?'':'background-color:'+node.fill+';');
                if (heading) continue;
                const both=fs>=10 && h>25 && w>=node.numUnits*8.7;
                el.classList.toggle('hm-symbol',!both);
                el.classList.toggle('hm-small',Math.min(w/node.units,h*.68)<8.2);
                if (!both) el.style.fontSize=Math.min(w/node.units,h*.65,20)+'px';
                else el.lastElementChild.style.fontSize=Math.max(8.7,Math.min(w/node.numUnits,fs*.79))+'px';
            }
        }
        function populate() {
            const frag = document.createDocumentFragment();
            const active=layer.contains(document.activeElement);
            const zh=state.language==='zh-CN';
            const compact=width<650;
            cells=[];
            function add(rect, group, row) {
                const heading=!row;
                const el=document.createElement('button');
                el.type='button';
                el.tabIndex=-1;
                el.className=heading?'hm-heading':'hm-tile';
                const node={el,rect,heading,group,row};
                if (heading) {
                    el.dataset.scope=group.key;
                    el.innerHTML='<span>'+esc(group.title)+'</span><b>›</b>';
                    el.setAttribute('aria-label',group.title+' · '+group.rows.length);
                } else {
                    const val=value(row), text=fmt(val);
                    node.fill=shade(val,metric,zh);
                    node.units=Math.max(2.35,row.ticker.length*.79+.58);
                    node.numUnits=text.length*.62+.42;
                    el.dataset.issuer=row.ticker;
                    if(!node.fill) el.classList.add('hm-missing');
                    el.innerHTML='<strong>'+esc(row.ticker)+'</strong><span>'+text+'</span>';
                    el.setAttribute('aria-label',row.ticker+' · '+row.name+' · '+labels()[metrics.indexOf(metric)]+' '+text+
                        (targetLabel(row)?' · '+targetLabel(row):'')+
                        ' · '+(!sector?actions.sectorName(row.sector):localIndustry(row)));
                }
                el.dataset.node=cells.length;
                cells.push(node);
                frag.appendChild(el);
            }
            for (const rect of layout(groups,0,0,width,height)) {
                const g=rect.item;
                const inset=industry?0:compact ? .8 : 1.3;
                const head=industry?0:Math.min(rect.h*.27,compact?16:21);
                if(head) add({...rect,h:head},g);
                const tiles=layout(g.rows,rect.x+inset,rect.y+head,rect.w-inset*2,rect.h-head-inset);
                for(const r of tiles) add(r,g,r.item);
            }
            if (!cells.length) {
                const msg=document.createElement('p');
                msg.className='hm-empty';
                msg.textContent=onlyData?t('No values here. Turn off “With data” to see all matches.','暂无数据。关闭“有数据”即可查看所有匹配的公司。'):
                    t('No companies match these filters.','没有符合筛选条件的公司。');
                frag.appendChild(msg);
            }
            layer.replaceChildren(frag);
            if(frame) cancelAnimationFrame(frame);
            tip.hidden=true;
            draw();
            if (active) {
                const next=cells.find(c=>!c.el.hidden && (c.row?.ticker||c.group.key)===focusKey);
                (next?.el || viewport).focus({preventScroll:true});
            }
        }
        function measure() {
            const w=viewport.clientWidth,h=viewport.clientHeight;
            if(!w||!h||host.hidden) return;
            if(w!==width||h!==height) {
                dx*=w/(width||w);dy*=h/(height||h);
                width=w;height=h;
                populate();
            }
        }
        const observer=new ResizeObserver(measure);
        observer.observe(viewport);
        function render() {
            if (host.hidden) return;
            visible=rows.filter(r=>(!sector||r.sector===sector)&&(!industry||name(r)===industry)
                &&(!onlyData||Number.isFinite(value(r))));
            const byGroup=new Map();
            for(const r of visible) {
                const key=sector?name(r):r.sector;
                if(!byGroup.has(key))byGroup.set(key,{key,title:sector?localIndustry(r):actions.sectorName(key),cap:0,rows:[]});
                const group=byGroup.get(key);
                group.cap+=r.cap;
                group.rows.push(r);
            }
            groups=[...byGroup.values()];
            actions.reportOrder(visible.map(r=>r.ticker));
            state.resultCount(visible.length);
            toolbar();
            width=viewport.clientWidth;
            height=viewport.clientHeight;
            if(width&&height) populate();
        }
        // Suspend the current drill-down while searching. A query with no
        // matching tiles must not erase the visitor's sector or industry.
        let beforeSearch;
        function refresh(next,settings,feed) {
            if (settings.query && !beforeSearch) {
                beforeSearch = {sector, industry, onlyData, nasdaq:settings.nasdaq};
                sector = industry = '';
                onlyData = false;
            } else if (!settings.query && beforeSearch) {
                if (beforeSearch.nasdaq === settings.nasdaq) ({sector, industry} = beforeSearch);
                onlyData = beforeSearch.onlyData;
                beforeSearch = null;
            }
            state=settings;
            scores=feed;
            rows=next.filter(r=>Number.isFinite(r.cap)&&r.cap>0);
            const filter=rows.map(r=>r.ticker).join(',');
            if (filter!==lastFilter) {
                if (!rows.some(r=>r.sector===sector)) {sector='';industry='';}
                if (!rows.some(r=>r.sector===sector&&name(r)===industry)) industry='';
                reset();
            }
            lastFilter=filter;
            render();
        }
        function drill(s='',i='') {
            sector=s;industry=i;
            pan=false;
            reset();
            render();
        }
        function toggleFull() {
            expanded=!expanded;
            document.body.classList.toggle('hm-expanded',expanded);
            host.classList.toggle('hm-full',expanded);
            toolbar();
            measure();
            tool('full').focus({preventScroll:true});
        }
        function leave() {
            expanded=false;
            document.body.classList.remove('hm-expanded');
            host.classList.remove('hm-full');
            help.hidden=tip.hidden=box.hidden=true;
            pointers.clear();
            drag=null;
        }
        async function share() {
            const url=shareLink(location.origin,state,{metric,sector,industry,onlyData});
            try {
                if (navigator.share && matchMedia('(pointer: coarse)').matches) {
                    await navigator.share({title: '1amInvesting · '+labels()[metrics.indexOf(metric)],url});
                    return;
                }
                await navigator.clipboard.writeText(url);
                tool('share').textContent=t('Copied','已复制');
                setTimeout(()=>{tool('share').textContent=t('Share','分享')+' ↗';},2000);
            } catch (err) {
                if(err.name!=='AbortError') window.prompt(t('Copy this map link','复制热力图链接'),url);
            }
        }
        picker.onchange=()=>drill(picker.value);
        host.addEventListener('click',e=>{
            const b=e.target.closest('button');
            if(!b) return;
            if (b.dataset.index) {
                const nasdaq=b.dataset.index==='nasdaq100';
                if(nasdaq!==state.nasdaq) {
                    sector=industry='';
                    pan=false;
                    reset();
                    actions.selectIndex(nasdaq);
                }
                return;
            }
            if (b.dataset.metric) {
                metric=b.dataset.metric;
                if(onlyData) reset();
                render();
                return;
            }
            if (b.dataset.node!=null) {
                const node=cells[+b.dataset.node];
                if(!node || (e.detail && performance.now()<suppressUntil)) return;
                tip.hidden=true;
                if(!sector && (!node.row||zoom<1.5)) drill(node.group.key);
                else if(node.heading) drill(sector,node.group.key);
                else actions.open(node.row.ticker,b);
                return;
            }
            switch(b.dataset.map) {
                case 'back': drill(industry?sector:'');break;
                case 'home': reset();schedule();break;
                case 'minus': zoomAt(zoom/1.5);break;
                case 'plus': zoomAt(zoom*1.5);break;
                case 'full': toggleFull();break;
                case 'info': help.hidden=!help.hidden; toolbar();break;
                case 'share': share(); break;
                case 'coverage': onlyData=!onlyData;reset();render();break;
                case 'pan': case 'select': pan=b.dataset.map==='pan';toolbar();break;
            }
        });
        function hover(node,x,y) {
            if(!node||drag) {tip.hidden=true;return;}
            const r=node.row;
            const title=r?esc(r.ticker)+' · '+esc(r.name):esc(node.group.title);
            const subtitle=r?esc(localIndustry(r)):node.group.rows.length+t(' companies',' 家公司');
            const cap=root.MarketCaps.shortUsd(r?r.cap:node.group.cap);
            const prompt=!sector && (!r||zoom<1.5)?t('Explore ','查看')+actions.sectorName(node.group.key):
                !r?t('Zoom into industry','查看细分行业'):t('Open company','查看公司');
            tip.innerHTML='<strong>'+title+'</strong><span>'+subtitle+' · $'+esc(cap)+'</span>'+
                (targetLabel(r)?'<span>'+esc(targetLabel(r))+'</span>':'')+
                (r?'<div>'+metrics.map((k,i)=>'<span>'+labels()[i]+'<b>'+fmt(value(r,k),k)+'</b></span>').join('')+'</div>':'')+
                '<small>'+esc(prompt)+' →</small>';
            tip.hidden=false;
            tip.style.left=clamp(x+16+tip.offsetWidth>width?x-tip.offsetWidth-14:x+16,4,width-tip.offsetWidth-4)+'px';
            tip.style.top=clamp(y+14,4,height-tip.offsetHeight-4)+'px';
        }
        function focusNode(node) {
            if(!node) return;
            focusKey=node.row?.ticker||node.group.key;
            node.el.focus({preventScroll:true});
            const a=node.rect;
            hover(node,(a.x+a.w/2)*zoom+dx,(a.y+a.h/2)*zoom+dy);
        }
        viewport.addEventListener('focusout',()=>{tip.hidden=true;});
        viewport.addEventListener('pointerleave',()=>{tip.hidden=true;});
        viewport.addEventListener('keydown',e=>{
            if(e.ctrlKey||e.metaKey||e.altKey)return;
            const dir=['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].indexOf(e.key);
            if (dir>=0) {
                const cur=cells[+e.target.dataset.node];
                let best,dist=Infinity;
                for(const c of cells) {
                    if(c.el.hidden||c===cur)continue;
                    if(!cur){best=c;break;}
                    const vx=c.rect.x+c.rect.w/2-cur.rect.x-cur.rect.w/2;
                    const vy=c.rect.y+c.rect.h/2-cur.rect.y-cur.rect.h/2;
                    const ahead=(dir<2?1:-1)*(dir%2?vy:vx);
                    const side=Math.abs(dir%2?vx:vy);
                    if(ahead<=0)continue;
                    const score=ahead+side*3+side*side/ahead;
                    if(score<dist){dist=score;best=c;}
                }
                focusNode(best);
            } else if (e.key==='+'||e.key==='=') zoomAt(zoom*1.5);
            else if(e.key==='-') zoomAt(zoom/1.5);
            else if(e.key==='0'){reset();schedule();}
            else if(e.key==='Enter'&&e.target===viewport) focusNode(cells.find(c=>!c.el.hidden));
            else return;
            e.preventDefault();
            e.stopPropagation();
        });
        document.addEventListener('keydown',e=>{
            if(host.hidden||e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open]')||
                e.target.matches('input,select,textarea')||!one('.hm-frame'))return;
            if(drag){cancel();schedule();}
            else if(!help.hidden){help.hidden=true;toolbar();}
            else if(expanded) toggleFull();
            else if(zoom>1){reset();schedule();}
            else if(sector)drill(industry?sector:'');
            else return;
            e.preventDefault();
        });
        // Use the same map coordinates for desktop selection and multitouch.
        const pointers=new Map();
        let drag=null, suppressUntil=0;
        const point=e=>{
            const r=viewport.getBoundingClientRect();
            return {x:e.clientX-r.left,y:e.clientY-r.top};
        };
        function pinch() {
            const [a,b]=pointers.values();
            return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
        }
        function cancel() {
            drag=null;
            pointers.clear();
            box.hidden=true;
            suppressUntil=performance.now()+350;
        }
        viewport.addEventListener('wheel',e=>{
            if(e.deltaY===0 || (zoom===1&&e.deltaY>0&&!expanded&&!e.ctrlKey))return;
            e.preventDefault();
            const p=point(e);
            const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1);
            zoomAt(zoom*Math.exp(clamp(-delta*(e.ctrlKey ? .011 : .0025),-.65,.65)),p.x,p.y);
        },{passive:false});
        viewport.addEventListener('pointerdown',e=>{
            if(e.button!==0 && e.button!==1) return;
            if(pointers.size>=2)return;
            tip.hidden=true;
            const p=point(e);
            pointers.set(e.pointerId,p);
            const target=e.target.closest('button')||viewport;
            if(target.hasPointerCapture(e.pointerId)===false) target.setPointerCapture(e.pointerId);
            if(pointers.size===2) {
                box.hidden=true;
                drag={kind:'pinch',...pinch(),dx,dy,zoom,moved:true};
            } else {
                suppressUntil=0;
                const move=e.pointerType==='touch'||pan||e.shiftKey||e.button===1;
                drag={kind:move?'pan':'box',...p,dx,dy,moved:false};
                if(e.button===1)e.preventDefault();
            }
        });
        viewport.addEventListener('pointermove',e=>{
            const p=point(e);
            if(!drag) {
                if(e.pointerType==='mouse')hover(cells[+e.target.closest('button')?.dataset.node],p.x,p.y);
                return;
            }
            if(!pointers.has(e.pointerId))return;
            pointers.set(e.pointerId,p);
            if(drag.kind==='pinch') {
                const mid=pinch();
                zoom=clamp(drag.zoom*mid.d/drag.d,1,24);
                dx=mid.x-(drag.x-drag.dx)*zoom/drag.zoom;
                dy=mid.y-(drag.y-drag.dy)*zoom/drag.zoom;
                schedule();
                return;
            }
            const mx=p.x-drag.x,my=p.y-drag.y;
            if(!drag.moved&&Math.hypot(mx,my)<6)return;
            drag.moved=true;
            if(drag.kind==='pan'){
                dx=drag.dx+mx;dy=drag.dy+my;schedule();
            }else{
                box.hidden=false;
                box.style.cssText='left:'+Math.min(drag.x,p.x)+'px;top:'+Math.min(drag.y,p.y)+
                    'px;width:'+Math.abs(mx)+'px;height:'+Math.abs(my)+'px';
            }
        });
        viewport.addEventListener('pointerup',e=>{
            if(!drag||!pointers.delete(e.pointerId))return;
            if(pointers.size) {
                drag={kind:'pan',...pointers.values().next().value,dx,dy,moved:true};
                return;
            }
            if(drag.moved) {
                suppressUntil=performance.now()+350;
                if(drag.kind==='box'){
                    const p=point(e), x=clamp(p.x,0,width),y=clamp(p.y,0,height);
                    const w=Math.abs(x-drag.x),h=Math.abs(y-drag.y);
                    if(w>8&&h>8) {
                        const scale=Math.min(width/w,height/h,24/zoom);
                        dx=width/2-((x+drag.x)/2-dx)*scale;
                        dy=height/2-((y+drag.y)/2-dy)*scale;
                        zoom*=scale;
                        schedule();
                    }
                }
            }
            drag=null;
            box.hidden=true;
        });
        viewport.addEventListener('pointercancel',cancel);
        viewport.addEventListener('lostpointercapture',e=>{if(pointers.has(e.pointerId))cancel();});
        return {refresh,leave};
    }
    root.HeatMap={create,layout,shade,change,dailySnapshot,dailyMove,indexWeights,shareLink};
})(typeof window==='undefined'?module.exports:window);
