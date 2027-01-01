const test=require('node:test');
const assert=require('node:assert/strict');
const {summary,quote,upside}=require('../comparison-facts.js');
const {record,synopsis}=require('../scripts/build-comparisons.cjs');
const focus='Q1 2028';
const profile={ticker:'AAA',currency:'USD',summaries:{en:'Makes widgets.','zh-CN':'生产零件。'},
    targets:[{quarter:'Q4 2027',value:100},{quarter:focus,value:110}]};
const panel='<article data-ticker="AAA" data-unit="USD" data-target="110" data-reference=""><li data-quarter="Q4 2027"></li><li data-quarter="Q1 2028"></li></article>';
test('comparison ranges follow the visible window without trimming source history',()=>{
    const history=[{quarter:'Q4 2026',value:9},...profile.targets,{quarter:'Q3 2028',value:999}];
    const row=record({...profile,targets:history},panel,{},focus);
    assert.deepEqual(row.targets,profile.targets);
    assert.equal(history.length,4);
});
test('use matching quote units and the same reference price as the card',()=>{
    const feed={quotes:{ts:'2026-12-30T21:01:01Z',tickers:{AAA:{price:'$125.00',change_pct:'−1.24%'}}}};
    const live=record(profile,panel,feed,focus);
    assert.equal(live.upside,-12);
    assert.equal(live.day,-1.24);
    assert.equal(live.week,null);
    const ref=record(profile,panel.replace('reference=""','reference="100"'),feed,focus);
    assert.equal(ref.upside,10);
    assert.equal(ref.price_as_of,null);
    assert.equal(quote('GBp 1,234.5','GBX'),1234.5);
    assert.equal(quote('GBp 1,234.5','GBP'),null);
    assert.equal(quote('$50','EUR'),null);
    assert.equal(upside(0,5),-100);
    assert.equal(upside(null,10),null);
    assert.throws(()=>record(profile,panel.replace('110','115'),feed,focus),/target mismatch/);
});
test('compare the displayed precision and omit missing readings in both languages',()=>{
    const a={...profile,week:0.323,month:-1,upside:-18,target:110};
    const b={...a,ticker:'BBB',currency:'CAD',week:0.32,month:null,upside:3.5};
    for (const zh of [false,true]){
        const result=synopsis(a,b,focus,zh);
        assert.match(result.upside,/BBB.*\+3\.5%.*AAA|BBB.*\+3\.5%.*−18\.0%/);
        assert.match(result.week,zh?/相同/:/tied/);
        assert.equal(result.month,null);
        assert.equal(result.notes.length,1);
        assert.match(result.timing,zh?/2027年第4季度/:/Q4 2027/);
        assert.equal(result.ranges.length,2);
        assert.equal(summary([{ticker:'A'},{ticker:'B'}],focus,zh).week,null);
    }
});

test('adding a public report expands eligible pairs, both languages and discovery files on the next build',t=>{
    const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
    const {build}=require('../scripts/build-comparisons.cjs');
    const base=path.resolve(__dirname,'..');
    const temp=fs.realpathSync(os.tmpdir());
    const root=fs.mkdtempSync(path.join(temp,'comparison-test-'));
    t.after(()=>{
        if(path.dirname(fs.realpathSync(root))===temp && path.basename(root).startsWith('comparison-test-'))
            fs.rmSync(root,{recursive:true,force:true});
    });
    const copy=name=>{
        fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});
        fs.copyFileSync(path.join(base,name),path.join(root,name));
    };
    const read=name=>fs.readFileSync(path.join(root,name),'utf8');
    const catalog=JSON.parse(fs.readFileSync(path.join(base,'research/catalog.json'),'utf8'));
    function run(symbols) {
        for (const suffix of ['index.html','zh/index.html']){
            copy('research/compare/'+suffix);
            for (const symbol of symbols)copy('r/'+symbol+'/'+suffix);
        }
        for(const s of symbols)copy('research/stocks/'+s.toLowerCase()+'.json');
        const input={companies:catalog.companies.filter(c=>symbols.includes(c.ticker)),collections:[],
            featured_comparisons:[{tickers:['V','MA']}]};
        fs.writeFileSync(path.join(root,'research/catalog.json'),JSON.stringify(input));
        build(root,{});
        return JSON.parse(read('research/catalog.json')).featured_comparisons;
    }
    assert.equal(run(['V','MA']).length,1);
    const pairs=run(['V','MA','AXP']);
    assert.equal(pairs.length,3);
    for (const p of pairs) {
        const payload=JSON.parse(read(new URL(p.data).pathname));
        assert.equal(payload.as_of.rs_as_of,null);
        for (const [lang,url] of Object.entries(p.pages)){
            const body=read(new URL(url).pathname+'index.html');
            assert(body.includes('rel="canonical" href="'+url+'"'));
            assert(body.includes(payload.analysis[lang].timing));
            assert(body.includes('data-finding="week" hidden'));
            assert(read('comparison-sitemap.xml').includes('<loc>'+url+'</loc>'));
        }
    }
});
