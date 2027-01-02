const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../research-roster');
const {advance,metrics,indicators,matches,parse,validate}=require('../screen-rules');
const q='Q1 2028';
const five=[['base','gt',75],['upside','gt',50],['adr','lt',-3],['month','gt',0],['cap','gt',10]];
const stock={Ticker:'TEST',Base:20,_sourceBase:'80','Current Price':'HKD 100',[q]:175,'Change %':'−2.1%'};
const row=metrics(stock,q,11e9,{week:0,month:4.3},{signed:-3.1});
test('thresholds use the published Base, native target, signed ADR and USD billions',()=>{
    assert(validate(five));assert(matches(row,five));assert.equal(row.day,-2.1);
    for(const [key,op,n] of five){
        assert(!matches({...row,[key]:n},five));
        assert(!matches({...row,[key]:null},five));
        assert(!matches({...row,[key]:NaN},five));
        assert(matches({...row,[key]:n},[[key,op==='gt'?'ge':'le',n]]));
    }
    assert.equal(parse('GBp 1,540.00'),1540);
    assert.equal(parse(''),null);
    assert.equal(parse('neg'),null);
    assert.equal(parse('0'),0);
    assert.equal(metrics({...stock,[q]:-15},q).upside,null);
    assert.equal(metrics({...stock,'Current Price':0},q).upside,null);
    assert(!validate([['base','gt',110]]));assert(!validate([five[0],five[0]]));
});
test('saved screens compare each fresh roster, retaining membership through a missing reading',()=>{
    const first=advance([row],five,null);
    assert.deepEqual(first,{current:['TEST'],added:[]});
    const gap=advance([{...row,adr:null}],five,first.current);
    assert.deepEqual(gap,first);
    const more={...row,ticker:'NEW'};
    assert.deepEqual(advance([row,more],five,gap.current),{current:['NEW','TEST'],added:['NEW']});
    assert.deepEqual(advance([row],five,[]).added,['TEST']);
    assert.deepEqual(advance([{...row,adr:3}],five,first.current).current,[]);
});
test('new supplemental listings enter on the next roster extension',()=>{
    const sp={companies:[],results:{}},nasdaq={extra:{}};
    const data={quarters:[q],results:{NEW:{name:'New issuer',score:80,reference:100,targets:[175],cap:11e9,currency:'USD'}}};
    const newRow=create(sp,nasdaq,data).extend([]).find(r=>r.Ticker==='NEW');
    const x=metrics(newRow,q,newRow._cap,{month:2},{signed:-4});
    assert(matches(x,five));assert.deepEqual(advance([x],five,['TEST']).added,['NEW']);
});
test('accept only validated, dated public chart readings, treating missing ADR as unknown',()=>{
    const at=Date.parse('2027-01-01T15:00:00Z');
    const chart={ticker:'NEW',at,hash:'a'.repeat(64),adr100:-314};
    const feed={version:1,date:'2027-01-01',charts:[chart]};
    assert.equal(indicators(feed,at).get('NEW').signed,-3.14);
    assert.throws(()=>indicators(feed,at+9*86400000));
    assert.throws(()=>indicators({...feed,charts:[chart,chart]},at));
    assert.equal(indicators({...feed,charts:[{...chart,adr100:null}]},at).get('NEW').signed,null);
});
