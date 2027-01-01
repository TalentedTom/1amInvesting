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

test('featured pairs span every shared business and keep curated order and issuer identity', () => {
    const peers = create([
        ['Services','服务','XA XB XC XD XE XF XG'],
        ['Hardware','硬件','XC XB XH'],
        ['Other','其他','XI XJ']
    ], [['XA','XAA']]);
    const available = new Set('XA XAA XB XC XD XE XF XG XH XI'.split(' '));
    const pairs = peers.comparisons(available,[['XB','XA'],['XAA','XB'],['XI','XJ']]);
    const find = (a,b) => pairs.find(p=>p.a===a && p.b===b);
    assert.equal(pairs.length,23);
    assert.ok(find('XB','XA'));
    assert.ok(find('XA','XG'));
    assert.ok(find('XC','XH'));
    assert.ok(!pairs.some(p=>p.a==='XI'||p.b==='XI'));
    assert.deepEqual(find('XB','XC').groups.map(g=>g.zh),['服务','硬件']);
    available.add('XJ');
    assert.equal(peers.comparisons(available).length,24);
    assert.ok(!peers.match('XA',available).peers.includes('XG'));
});

test('Compare keeps public links, removes reverse pairs and adds all three payment card pairs', () => {
    const catalog = JSON.parse(fs.readFileSync(path.join(__dirname,'..','research','catalog.json'),'utf8'));
    const reports = new Set(catalog.companies.map(c=>c.ticker));
    const original = catalog.featured_comparisons.map(c=>c.tickers);
    const pairs = groups.comparisons(reports,original);
    assert.deepEqual(pairs.slice(0,original.length).map(p=>[p.a,p.b]),original);
    const seen = new Set();
    for (const {a,b,groups:tags} of pairs) {
        const key = [a,b].sort().join('|');
        assert.ok(a!==b && reports.has(a) && reports.has(b) && !seen.has(key),key);
        seen.add(key);
        assert.ok(tags.every(tag=>tag.en && tag.zh));
    }
    const cards = pairs.filter(p=>p.groups.some(g=>g.en==='Payment card networks'));
    assert.deepEqual(cards.map(p=>[p.a,p.b]),[['V','MA'],['V','AXP'],['MA','AXP']]);
    const automatic = groups.comparisons(reports);
    assert.ok(automatic.every(p=>p.groups.length));
    assert.ok(!automatic.some(p=>[p.a,p.b].includes('SKHY') && [p.a,p.b].includes('000660.KS')));
});
