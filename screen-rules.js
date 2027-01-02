// Evaluate each screen against the same published base case, independently of personal overrides.
// Unknown inputs never pass a threshold, including negative thresholds.
(function (root) {
    'use strict';
    const fields = ['base','upside','cap','adr','week','month','day'];
    function parse(value) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (typeof value !== 'string') return null;
        const text = value.trim().replace('−','-').replace(/[,\s]/g,'')
            .replace(/^(?:GBp|[A-Z]{1,3})?[$£€¥₩₪₹]?/,'').replace(/[%p]$/,'');
        return /^[+-]?\d+(?:\.\d+)?$/.test(text) && Number.isFinite(+text) ? +text : null;
    }
    function validate(rules) {
        if (!Array.isArray(rules) || rules.length>14) return false;
        const seen = new Set();
        for (const rule of rules) {
            if (!Array.isArray(rule) || rule.length!==3) return false;
            const [key,op,value]=rule;
            if (!fields.includes(key) || !['gt','lt','ge','le'].includes(op) ||
                !Number.isFinite(value) || Math.abs(value)>1e9 || seen.has(key+op) ||
                (key==='base' && (value<0 || value>100)) || (key==='cap' && value<0)) return false;
            seen.add(key+op);
        }
        return true;
    }
    function matches(row,rules) {
        return rules.every(([k,op,n]) => Number.isFinite(row[k]) &&
            (op==='gt'?row[k]>n:op==='lt'?row[k]<n:op==='ge'?row[k]>=n:op==='le'&&row[k]<=n));
    }
    function metrics(row,horizon,amount,strength,reading) {
        const price=parse(row['Current Price']), target=parse(row[horizon]);
        return {ticker:row.Ticker, base:parse(row._sourceBase ?? row.Base),
            upside:price>0 && target>0?(target/price-1)*100:null,
            cap:amount>0 ? amount/1e9 : null, day:parse(row['Change %']),
            adr:reading?.signed, week:strength?.week, month:strength?.month};
    }
    function indicators(feed,now=Date.now()) {
        const stamp=Date.parse(feed?.date), out=new Map();
        if (feed?.version!==1 || !Number.isFinite(stamp) || stamp>now || now-stamp>8*86400000 ||
            !Array.isArray(feed.charts) || feed.charts.length>2000) throw Error('Chart data unavailable');
        const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit'});
        for(const {ticker,adr100,at,hash} of feed.charts) {
            if (!/^[A-Z0-9.-]{1,24}$/.test(ticker) || out.has(ticker) || !/^[a-f0-9]{64}$/.test(hash) ||
                !Number.isSafeInteger(at) || date.format(at)!==feed.date) throw Error('Invalid chart entry');
            out.set(ticker,{at,signed:Number.isSafeInteger(adr100)&&Math.abs(adr100)<=9999?adr100/100:null});
        }
        return out;
    }
    // Preserve the prior membership of listings that temporarily lose a required reading.
    function advance(rows,rules,previous) {
        const next=[], added=[], old=new Set(previous);
        for(const row of rows) {
            if (!rules.every(([key])=>Number.isFinite(row[key]))) {
                if (old.has(row.ticker)) next.push(row.ticker);
            } else if (matches(row,rules)) {
                next.push(row.ticker);
                if (previous && !old.has(row.ticker)) added.push(row.ticker);
            }
        }
        return {current:next.sort(),added:added.sort()};
    }
    const api={fields,parse,validate,matches,metrics,indicators,advance};
    if(typeof module!=='undefined')module.exports=api;
    else root.ScreenRules=api;
})(globalThis);
