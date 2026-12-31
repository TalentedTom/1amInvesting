const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {create, lines} = require('../similar-stocks.js');
const {create: roster} = require('../research-roster.js');
const source = name => {
    const file = fs.readFileSync(path.join(__dirname, '..', name + '.js'), 'utf8');
    return JSON.parse(file.slice(file.indexOf('=')+1).trim().replace(/;$/, ''));
};
const sp = source('sp500-data');
const industry = source('sp500-industries');
const available = new Set(roster(sp, source('nasdaq100-data'), source('global-data'))
    .extend(source('data').en).map(row => row.Ticker));
const groups = create(industry, sp.companies.map(row => row[0]));
const match = symbol => groups.match(symbol, available);
test('card networks span the payment processors and consumer finance industries', () => {
    assert.deepEqual(match('V').peers, ['MA','AXP']);
    assert.deepEqual(match('MA').peers, ['V','AXP']);
    assert.deepEqual(match('AXP').peers, ['V','MA']);
    assert.deepEqual(groups.match('V', new Set(['V','AXP'])).peers, ['AXP']);
    assert.equal(groups.match('V', new Set(['V'])), null);
});
test('narrow businesses come first and dual-listed issuers never compete with themselves', () => {
    assert.deepEqual(match('RCL').peers, ['CCL','NCLH','VIK']);
    assert.deepEqual(match('CDNS').peers, ['SNPS']);
    assert.ok(match('MU').peers.includes('SKHY'));
    assert.ok(!match('MU').peers.includes('000660.KS'));
    for (const [a,b] of [['SKHY','000660.KS'],['603986.SH','3986.HK']]) {
        assert.ok(!match(a).peers.includes(b));
        assert.ok(!match(b).peers.includes(a));
    }
    assert.ok(match('DAL').peers.includes('UAL'));
    assert.equal(match('DRAM'), null);
    assert.equal(match('UNKNOWN'), null);
});
test('group names are bilingual and suggestions always refer to covered, distinct listings', () => {
    for (const [en,zh,members] of lines) {
        assert.ok(en && /[\u4e00-\u9fff]/.test(zh), en);
        const names = members.split(' ');
        assert.ok(names.length >= 2 && names.length === new Set(names).size, en);
    }
    for (const ticker of available) {
        const group = match(ticker);
        if (!group) continue;
        const {peers} = group;
        assert.ok(peers.length && peers.length <= 5 && peers.length === new Set(peers).size, ticker);
        assert.ok(peers.every(k => k !== ticker && available.has(k)), ticker);
    }
});
