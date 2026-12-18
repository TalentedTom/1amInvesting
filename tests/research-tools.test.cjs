const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const {visit, topRevisions, matchingDriver} = require('../research-tools.js');

const now = Date.parse('2026-12-17T20:00:00-05:00');
const hour = 3600000;
const quarter = 'Q3 2027';
function snapshot(hoursAgo, target, fields = {}) {
    return {at:new Date(now - hoursAgo * hour).toISOString(), inputs:{quarter, currency:'USD', base:80, target, ...fields}};
}

test('48-hour ranking uses the prior published target, nets changes and expires on a rolling clock', () => {
    const history = {
        A:[snapshot(90,20),snapshot(48,50),snapshot(47,80),snapshot(3,60),snapshot(1,60,{base:40})],
        B:[snapshot(60,100),snapshot(24,72),snapshot(-1,999)],
        C:[snapshot(50,90),snapshot(48,95)],
        D:[snapshot(60,10),snapshot(8,15),snapshot(2,10)]
    };
    const {rows,expires} = topRevisions(history,quarter,now);
    assert.deepEqual(rows.map(r=>[r.ticker,r.before,r.after,r.count]), [['B',100,72,1],['A',50,60,2]]);
    assert.ok(Math.abs(rows[0].change + 28) < 1e-10);
    assert.equal(rows[1].change,20);
    assert.equal(rows[1].at,history.A[3].at);
    assert.equal(rows[1].direction,'negative');
    assert.equal(expires,now+hour);
    assert.equal(topRevisions(history,quarter,expires).rows[1].change,-25);
    assert.deepEqual(topRevisions(history,quarter,now+50*hour).rows,[]);
});

test('skip new baselines, missing targets, currency or quarter changes, flat targets, and synthetic weights', () => {
    const first = snapshot(70,10);
    const history = {
        NEW:[snapshot(2,100)], BASE:[first,snapshot(3,10,{base:95})],
        UNIT:[first,snapshot(2,1000,{currency:'JPY'})], ROLL:[snapshot(88,5,{quarter:'Q2 2027'}),first,snapshot(5,100,{quarter:'Q4 2027'})],
        GAP:[first,snapshot(5,null),snapshot(1,30)], ZERO:[snapshot(62,0),snapshot(3,1)],
        NEG:[snapshot(62,-1),snapshot(2,1)], ETF:[first,{at:snapshot(2).at,inputs:{weights:{A:1}}}]
    };
    assert.deepEqual(topRevisions(history,quarter,now).rows,[]);
    assert.deepEqual(topRevisions(history,'Q4 2027',now).rows,[]);
});

test('largest absolute percentages win across listings, with ties by ticker and ten slots at most', () => {
    const history = Object.fromEntries(Array.from({length:14}, (_,i)=>['X'+i,[snapshot(90,100),snapshot(4,100+i)]]));
    history.Z = [snapshot(90,100),snapshot(2,87)];
    history.Y = [snapshot(90,100),snapshot(2,86.999)];
    const rows = topRevisions(history,quarter,now).rows;
    assert.equal(rows.length,10);
    assert.deepEqual(rows.slice(0,3).map(r=>r.ticker),['Y','X13','Z']);
    assert.equal(rows.at(-1).ticker,'X6');
});

test('associate only a same-direction driver near the latest target change', () => {
    const move = {at:snapshot(7).at, direction:'positive'};
    const note = {brief:'New orders lifted the forecast.',direction:'positive',posted:snapshot(6.9).at};
    const unrelated = [{...note,posted:snapshot(24).at}, {...note,direction:'negative'}, {...note,brief:''}];
    assert.equal(matchingDriver(unrelated,move),undefined);
    assert.equal(matchingDriver([...unrelated,{...note,posted:snapshot(6.2).at},note],move),note);
});

function storage() {
    const values = new Map();
    return {getItem:key => values.get(key), setItem:(key,value) => values.set(key,value)};
}

test('a return visit detects new articles and preserves unread status on reload', () => {
    const local = storage(), firstTab = storage(), nextTab = storage();
    const first = visit(['archive'],local,firstTab,100);
    assert.equal(first.first,true);
    assert.equal(first.isNew('archive'),false);
    const newer = visit(['revision','archive'],local,nextTab,200);
    assert.equal(newer.isNew('revision'),true);
    const reload = visit(['revision','archive'],local,nextTab,300);
    assert.equal(reload.isNew('revision'),true);
    reload.markRead();
    assert.equal(visit(['revision','archive'],local,nextTab,400).isNew('revision'),false);
});

test('an idle tab starts a fresh visit and recognizes a late-posted bulletin', () => {
    const local = storage(), session = storage();
    visit(['original'],local,session,100);
    const later = visit(['original','late'],local,session,31 * 60000);
    assert.equal(later.isNew('original'),false);
    assert.equal(later.isNew('late'),true);
});

function readPublicData(file) {
    const script = fs.readFileSync(path.join(__dirname,'..',file),'utf8');
    return JSON.parse(script.slice(script.indexOf('{'),script.lastIndexOf('}')+1));
}

test('every listing has one short sentence in each language and a public model baseline', () => {
    const companies = readPublicData('data.js').en.filter(row => row.Ticker);
    const profiles = readPublicData('company-descriptions.js');
    const history = readPublicData('model-snapshots.js');
    for (const row of companies) {
        const [english,mandarin] = profiles[row.Ticker];
        assert.match(english,/^[^.!?]+[.]$/,row.Ticker);
        assert.match(mandarin,/^[^。！？]+。$/u,row.Ticker);
        assert.ok(english.split(/\s+/).length<=25 && mandarin.length<=65,row.Ticker);
        const records = history[row.Ticker];
        assert.ok(records.length>0 && records.every(record => Number.isFinite(Date.parse(record.at))),row.Ticker);
        const latest = records.at(-1).inputs;
        if (row._synthetic) assert.ok(latest.weights,row.Ticker);
        else if (latest.target !== null) assert.equal(latest.target,Number(row[latest.quarter]),row.Ticker);
    }
});
