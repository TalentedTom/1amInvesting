// Same rounding, currency checks and model comparisons in static pages and live cards.
(function (root) {
    'use strict';
    const finite = Number.isFinite;
    const round = n => finite(n) ? Number(n.toFixed(1)) : null;
    const percent = n => !finite(n) ? '—' : (n>0?'+':n<0?'−':'')+Math.abs(n).toFixed(1)+'%';
    const upside = (target,price) => finite(target) && price>0 ? round((target/price-1)*100) : null;
    function quote(raw,unit) {
        if(typeof raw!=='string') return null;
        const m=raw.match(/^(\$|[A-Za-z]{3} )(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/);
        if(!m) return null;
        const code=m[1]==='$'?'USD':m[1]==='GBp '?'GBX':m[1].trim();
        const price=Number(m[2].replaceAll(',','')+'.'+(m[3]||'0'));
        return unit===code && finite(price) && price>0 ? price : null;
    }

    function summary([a,b],focus,zh) {
        const t=(en,cn)=>zh?cn:en;
        const q=zh?focus.replace(/Q(\d) (\d+)/,'$2年第$1季度'):focus;
        const result={};
        const fmt=(x,key)=>percent(round(x[key]));
        function line(key,en,cn) {
            const x=round(a[key]),y=round(b[key]);
            if(x===null || y===null) return null;
            const [high,low]=x>=y?[a,b]:[b,a];
            const explanation = x===y ? t('are tied at','相同，均为') :
                t(key==='upside' ? 'has the higher estimate at' : 'leads at', '较高，为');
            if (x===y) return t(`${en} · ${a.ticker} and ${b.ticker} ${explanation} ${fmt(a,key)}.`,
                                `${cn}，${a.ticker} 和 ${b.ticker} ${explanation}${fmt(a,key)}。`);
            return t(`${en} · ${high.ticker} ${explanation} ${fmt(high,key)}, compared with ${fmt(low,key)} for ${low.ticker}.`,
                     `${cn}，${high.ticker} ${explanation}${fmt(high,key)}，${low.ticker} 为 ${fmt(low,key)}。`);
        }
        result.upside=line('upside',q+' upside',q+'上涨空间') ||
            t('A comparable price and model target are needed for both stocks to compare upside.',
              '两家公司均需有同币种股价和模型目标价，才能比较上涨空间。');
        result.week=line('week','1W vs QQQ','相对 QQQ 的一周表现');
        result.month=line('month','1M vs QQQ','相对 QQQ 的一个月表现');
        return result;
    }
    const api={round,percent,upside,quote,summary};
    if(typeof module!=='undefined' && module.exports) module.exports=api;
    else root.ComparisonFacts=api;
})(globalThis);
