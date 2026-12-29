const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {create} = require('../research-roster.js');
const read = file => {
    const source = fs.readFileSync(path.join(__dirname, '..', file + '.js'), 'utf8');
    return JSON.parse(source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1));
};

test('all public tickers appear once per language with their own units and quarterly data', () => {
    const index = read('sp500-data'), ndx = read('nasdaq100-data'), world = read('global-data');
    const roster = create(index, ndx, world);
    const data = read('data');
    const expected = new Set([...data.en.map(r=>r.Ticker), ...index.companies.map(c=>c[0][0]),
        ...Object.keys(ndx.caps), ...Object.keys(index.results), ...Object.keys(world.results)]);
    for (const lang of ['en','zh-CN']) {
        const rows = roster.extend(data[lang]);
        assert.equal(rows.length, expected.size);
        assert.deepEqual(new Set(rows.map(r=>r.Ticker)), expected);
        for (const row of rows.filter(r=>r._research)) {
            const t = row.Ticker;
            const source = world.results[t] && (!index.results[t] || world.results[t].date >= index.results[t].date) ? world : index;
            const model = source.results[t];
            assert.ok(row.Name);
            if (!model) { assert.equal(row['Current Price'], undefined); continue; }
            assert.equal(row._currency, model.currency || 'USD');
            assert.equal(row['Current Price'], model.reference);
            assert.equal(row.Base, model.score);
            assert.equal(row._referenceDate, model.priceDate || model.date);
            assert.deepEqual((model.quarters || source.quarters).map(q=>row[q]), model.targets);
        }
    }
});

test('issuer-specific windows keep the same named target, price date and precision across views', () => {
    const model = {date:'2026-12-28', priceDate:'2026-12-24', reference:30.51,
        quarters:['Q3 2027','Q4 2027','Q1 2028'], targets:[20,22.4155,22.928263923484124]};
    const index = {companies:[[['TEST'], 'Test', 'Travel', 100]], quarters:['Q4 2027','Q1 2028'], results:{TEST:model}};
    const roster = create(index, {extra:{}});
    const [row] = roster.extend([]);
    const result = roster.indexResult('TEST');
    const target = result.targets[result.quarters.indexOf('Q1 2028')];
    assert.equal(row['Q1 2028'], target);
    assert.equal(row._referenceDate, model.priceDate);
    assert.equal(row['Artifact Updated'], model.date);
    assert.equal(roster.dollars(target), '22.93');
    // Rounding the target to cents first would give -24.8%.
    assert.equal(roster.upsideText((target / row['Current Price'] - 1) * 100), '-24.9%');
    assert.equal(roster.upsideText(3.63), '+3.6%');
    assert.equal(roster.upsideText(-0.01), '0%');
    assert.equal(roster.upsideText(undefined), '—');
});

test('a new international stock joins automatically and a master listing takes precedence', () => {
    const index = {companies:[[['A'], 'Alpha', 'Health', 100]], quarters:['Q1 2028'],
        results:{A:{date:'2026-01-01',targets:[3],reference:2}}};
    const master = [Object.freeze({Ticker:'A', Name:'Alpha', 'Current Price':5})];
    const world = {quarters:['Q4 2027','Q1 2028'],results:{
        'TEST.L':{name:'Test',date:'2026-11-01',currency:'GBX',reference:104,targets:[50,120],cap:900},
        'A':{name:'Alpha',currency:'USD',date:'2026-11-01',targets:[3,6]}
    }};
    const roster = create(index, {extra:{},caps:{}}, world);
    const rows = roster.extend(master, {changes:{'TEST.L':0},caps:{'TEST.L':1000}});
    assert.equal(rows.length, 2);
    assert.equal(rows[0], master[0]);
    assert.equal(rows[1]['Change %'],'0.00%');
    assert.equal(rows[1]._cap,1000);
    assert.equal(rows[1]['Q1 2028'],120);
    assert.deepEqual(roster.indexResult('A').targets,[6]);
    assert.equal(roster.extend(master)[1]['Change %'],'');
    assert.equal(master.length,1);
});
