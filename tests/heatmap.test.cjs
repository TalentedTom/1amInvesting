'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const window = {};
for (const name of ['sp500-data', 'sp500-industries', 'nasdaq100-data', 'heatmap']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', name+'.js'), 'utf8'), {window});
}
const {layout, shade, change} = window.HeatMap;
const SP = window.SP500_DATA.companies;
const ndx = window.NASDAQ100_DATA;

test('Index rosters have one tile per company with a cap and industry', () => {
    const primary = new Set(SP.map(([tickers]) => tickers[0]));
    const industries = window.SP500_INDUSTRIES.flatMap(([en,zh,syms]) => {
        assert(en && zh);
        return syms.split(' ');
    });
    assert.equal(primary.size, 500);
    assert.equal(industries.length, primary.size);
    assert.deepEqual(new Set(industries), primary);
    assert.equal(Object.keys(ndx.caps).length, 100);
    for (const [sym,cap] of Object.entries(ndx.caps)) {
        assert(cap>0 && Number.isFinite(cap));
        if (!primary.has(sym)) {
            assert.equal(ndx.extra[sym].length, 4);
            assert(ndx.extra[sym].every(Boolean));
        }
    }
    assert(ndx.caps.GOOGL && !ndx.caps.GOOG);
});

test('The treemap fills each rectangle and preserves cap proportions across screen sizes', () => {
    for (const caps of [SP.map(r=>r[3]), Object.values(ndx.caps), [2,2,1], [1]]) {
        const sum=caps.reduce((a,b)=>a+b,0);
        for (const [w,h] of [[376,680],[1450,720],[880,330]]) {
            const cells=layout(caps.map(cap=>({cap})),0,0,w,h);
            assert.equal(cells.length,caps.length);
            for (const [i,c] of cells.entries()) {
                assert(c.w>0 && c.h>0 && c.x>=0 && c.y>=0 && c.x+c.w<=w+1e-5 && c.y+c.h<=h+1e-5);
                assert(Math.abs(c.w*c.h/(w*h)-c.item.cap/sum)<1e-8);
                for(const b of cells.slice(0,i)) {
                    assert(c.x+c.w<=b.x+1e-5 || b.x+b.w<=c.x+1e-5 ||
                           c.y+c.h<=b.y+1e-5 || b.y+b.h<=c.y+1e-5);
                }
            }
        }
    }
    assert.equal(layout([],0,0,600,400).length,0);
});

test('Missing quotes stay distinct from flat returns, language reverses the color scale', () => {
    for (const raw of [undefined,null,'','—','n/a','junk','+3.2']) assert.equal(change(raw),null);
    assert.equal(change('−1.25%'),-1.25);
    assert.equal(change('+0.00%'),0);
    for (const metric of ['upside','week','month','day']) {
        assert.equal(shade(null,metric,false),'');
        assert(shade(0,metric,false));
        assert.equal(shade(5,metric,true),shade(-5,metric,false));
        assert.notEqual(shade(5,metric,false),shade(-5,metric,false));
    }
});

test('Each index uses one complete, non-regressing set of weights or its saved fallback', () => {
    const items=[{issuer:'AAPL'}, {issuer:'BRK.B'}];
    const feed={asOf:'2026-12-24',changes:{AAPL:0,'BRK.B':2},caps:{AAPL:9,'BRK.B':3}};
    const check=window.HeatMap.indexWeights;
    assert.equal(check(items,feed,'2026-12-22'),feed.caps);
    assert.equal(check(items,feed,'2026-12-25'),null);
    assert.equal(check(items,null,''),null);
    for(const value of [0,-1,null,Infinity,undefined]) {
        feed.caps.AAPL=value;
        assert.equal(check(items,feed,''),null);
        assert.equal(check(items.slice(1),feed,''),feed.caps);
    }
});

test('Share links include the selected index, sector, metric and language only', () => {
    const box={window:{}, URL};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../heatmap.js'),'utf8'),box);
    const url=new URL(box.window.HeatMap.shareLink('https://example.com/?report=ABC#personal',
        {nasdaq:true,language:'zh-CN',starred:new Set(['ABC'])},
        {metric:'month',sector:'Financials',industry:'Banks',onlyData:true}));
    assert.equal(url.searchParams.get('heatmap'),'nasdaq100');
    assert.equal(url.searchParams.get('sector'),'Financials');
    assert.equal(url.searchParams.get('lang'),'zh-CN');
    assert.equal(url.searchParams.get('metric'),'month');
    assert(!url.href.includes('ABC'));
});

test('Daily tiles use the dated index feed, preserving zero and excluding stale listings', () => {
    const {dailySnapshot,dailyMove}=window.HeatMap;
    const row={ticker:'BRK.B',issuer:'BRK.B'};
    const state={quotes:{'BRK.B':{change_pct:'+1.5%'}}};
    assert.equal(dailyMove(state,row),1.5);
    assert.equal(dailySnapshot({asOf:'bad',changes:{}}),null);
    state.indexDay=dailySnapshot({asOf:'2026-12-24',changes:{'BRK.B':0}});
    assert.equal(dailyMove(state,row),0);
    state.indexDay.changes['BRK.B']=-4.03;
    assert.equal(dailyMove(state,row),-4.03);
    delete state.indexDay.changes['BRK.B'];
    assert.equal(dailyMove(state,row),null);
});
