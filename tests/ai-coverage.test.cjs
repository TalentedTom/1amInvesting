const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
function load(coverage) {
    const env = vm.createContext({
        SP500_DATA:{companies:[[['XYZ'],'Public company']],results:{}},
        NASDAQ100_DATA:{extra:{}}, GLOBAL_DATA:{results:{}}
    });
    env.window=env;
    if (coverage) env.AI_COVERAGE = coverage;
    else vm.runInContext(read('ai-coverage.js'),env);
    for (const file of ['market-caps.js','research-roster.js']) vm.runInContext(read(file),env);
    return env;
}

test('AI coverage is available before the shared filters and contains only public identities',()=>{
    const html=read('index.html');
    const pos=html.indexOf('src="ai-coverage.js"');
    assert(pos>=0 && ['market-caps.js','research-roster.js'].every(f=>pos<html.indexOf('src="'+f+'"')));
    const {AI_COVERAGE:coverage,MarketCaps:caps,ResearchRoster:roster}=load();
    assert.deepEqual(Object.keys(coverage).sort(),['listings','symbols']);
    for (const t of ['LITE','COHR','MRVL','6777.T']) assert(coverage.symbols.includes(t));
    const rows=roster.extend([]);
    for (const [symbol,identity] of Object.entries(coverage.listings)) {
        assert.deepEqual(Object.keys(identity).sort(),['currency','name']);
        assert(coverage.symbols.includes(symbol));
        assert.equal(rows.filter(r=>r.Ticker===symbol).length,1);
    }
    for (const t of coverage.symbols) {
        assert(caps.matchesGroup(t,'ai'));
        assert(!caps.matchesGroup(t,'other'));
    }
    assert.equal(rows.find(r=>r.Ticker==='6777.T')._currency,'JPY');
});
test('new labels preserve the original list and all existing company data',()=>{
    const env=load({symbols:['NEW','XYZ','NEW.L'],listings:{
        NEW:{name:'New company',currency:'CAD'},XYZ:{name:'Another name',currency:'JPY'}
    }});
    const rows=env.ResearchRoster.extend([]);
    const caps=env.MarketCaps;
    for(const t of ['DRAM','NVDA','NEW','XYZ','NEW.L'])assert(caps.matchesGroup(t,'ai'));
    assert(caps.matchesGroup('PENDING','other'));
    assert.equal(rows.find(r=>r.Ticker==='XYZ').Name,'Public company');
    const fresh=rows.find(r=>r.Ticker==='NEW');
    assert.equal(fresh.Base,undefined);
    assert.equal(fresh._currency,'CAD');
    const master=Object.freeze({Ticker:'NEW',Name:'Current master',Base:84});
    assert.deepEqual(Array.from(env.ResearchRoster.extend([master])).filter(r=>r.Ticker==='NEW'),[master]);
});
