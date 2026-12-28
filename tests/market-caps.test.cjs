'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const caps=require('../market-caps.js');
test('market cap bounds are USD amounts, inclusive, with missing data explicit',()=>{
 const r={min:2e9,max:1e10,includeUnknown:false};
 assert.equal(caps.matches(2e9,r),true);assert.equal(caps.matches(1e10,r),true);
 assert.equal(caps.matches(1e9,r),false);assert.equal(caps.matches(1e11,r),false);
 assert.equal(caps.matches(null,r),false);assert.equal(caps.matches(null,{...r,includeUnknown:true}),true);
 assert.equal(caps.matches(null,{min:0,max:Infinity}),true);
});
test('log sliders cover small companies through mega caps without losing all-sizes endpoints',()=>{
 assert.equal(caps.fromSlider(0),0);assert.equal(caps.fromSlider(1000,true),Infinity);
 assert.equal(caps.toSlider(Infinity),1000);
 for(const n of [1e6,1e8,2e9,1e10,1e12,1e14]){
  assert.ok(Math.abs(caps.fromSlider(caps.toSlider(n))/n-1)<.02);
 }
});

test('ETFs use the mega-cap category without an invented numeric cap',()=>{
 assert.equal(caps.matches(null,{min:1e11,max:Infinity,includeUnknown:false},true),true);
 assert.equal(caps.matches(null,{min:0,max:Infinity,includeUnknown:false},true),true);
 assert.equal(caps.matches(null,{min:5e11,max:9e11,includeUnknown:false},true),true);
 for(const [min,max] of [[0,2e9],[2e9,1e10],[1e10,1e11]]){
  assert.equal(caps.matches(null,{min,max,includeUnknown:false},true),false);
  assert.equal(caps.matches(null,{min,max,includeUnknown:true},true),false);
 }
 // Even an ETF fund-size number never overrides its owner-defined category.
 assert.equal(caps.matches(1e8,{min:1e11,max:Infinity},true),true);
 assert.equal(caps.usd(null),null);
});
test('unavailable values are not shown as zero or confused with FX',()=>{
 assert.equal(caps.usd(null),null);assert.equal(caps.usd(NaN),null);assert.equal(caps.valid(-1),false);
 assert.equal(caps.usd(2e9),'$2B');assert.equal(caps.usd(0),'$0');
});
test('compact caps keep one decimal below 100 and for trillions, with unit rollover',()=>{
 for(const [amount,label] of [
  [123000,'<1m'],[1e6,'1.0m'],[9.95e6,'10.0m'],[53.24e6,'53.2m'],[99.95e6,'100m'],
  [339.7e6,'340m'],[999.5e6,'1.0b'],[1e9,'1.0b'],[3.6e9,'3.6b'],[42.65e9,'42.7b'],
  [99.94e9,'99.9b'],[99.95e9,'100b'],[100.4e9,'100b'],[671.513e9,'672b'],
  [980.4e9,'980b'],[999.5e9,'1.0T'],
  [1e12,'1.0T'],[3.1e12,'3.1T'],[3.15e12,'3.2T']
 ])assert.equal(caps.shortUsd(amount),label);
 for(const invalid of [null,undefined,0,-1,NaN,Infinity,'1000000'])assert.equal(caps.shortUsd(invalid),null);
});

test('both SK hynix listings use their local price and the same underlying shares',()=>{
 const {schema_version,source,tickers}=require('../market-caps.json');
 assert.equal(schema_version,3);
 assert.equal(source,'Yahoo Finance');
 assert.equal(tickers.MU.source_symbol,'MU');
 const ads=tickers.SKHY, korea=tickers['000660.KS'];
 assert.equal(ads.source_symbol,'SKHY');
 assert.equal(korea.source_symbol,'000660.KS');
 assert.equal(ads.equivalent_shares,10*korea.equivalent_shares);
 assert.equal(ads.listing_currency,'USD');
 assert.equal(caps.quoteCurrency('SKHY','KRW'),'USD');
 assert.equal(caps.quoteCurrency('000660.KS',korea.listing_currency),'KRW');
 for(const t of Object.values(tickers))assert.equal(caps.impliedUsd(t),t.market_cap_usd);
});

test('live quotes update implied caps in listing units with a validated fallback',()=>{
 const ads={listing_currency:'USD',listing_price:120,units_per_usd:1,equivalent_shares:7e9,market_cap_usd:840e9};
 const korea={listing_currency:'KRW',listing_price:1200000,units_per_usd:1400,equivalent_shares:7e8,market_cap_usd:600e9};
 const uk={listing_currency:'GBX',listing_price:200,units_per_usd:75,equivalent_shares:300e6,market_cap_usd:800e6};
 assert.equal(caps.impliedUsd(ads,'$121.50'),850.5e9);
 assert.equal(caps.impliedUsd(korea,'KRW 1,400,000'),700e9);
 assert.equal(caps.impliedUsd(uk,'GBp 225'),900e6);
 assert.equal(caps.impliedUsd(uk,'GBP 2.25'),800e6);
 for (const bad of ['$0','KRW 1,000','1,00','$-20','$12oops',null,'$NaN'])assert.equal(caps.impliedUsd(ads,bad),840e9);
 assert.equal(caps.impliedUsd({...ads,units_per_usd:1400},'$100'),null);
 assert.equal(caps.impliedUsd({market_cap_usd:672e9},'$120'),null);
 assert.equal(caps.impliedUsd(null),null);
 assert.match(caps.calculation(korea,'KRW 1,400,000','zh-CN'),/KRW 1,400,000 × 700,000,000 ÷ 1,400 .*美元/);
 assert.match(caps.calculation(ads,'$121.50','en-US'),/USD 121\.5 × 7,000,000,000 ≈ \$850\.5B/);
});

test('saved bounds validate before use, including the unbounded maximum',()=>{
 const storage=value=>({getItem:()=>JSON.stringify(value)});
 assert.deepEqual(caps.loadRange(storage({min:1e9,max:null,includeUnknown:true})),{min:1e9,max:Infinity,includeUnknown:true});
 assert.deepEqual(caps.loadRange(storage({min:1e10,max:1e9})),{min:0,max:Infinity,includeUnknown:false});
});

test('regions follow listing markets, separating China and East Asia',()=>{
 const examples={usa:['AAOI','DRAM','SKHY','BABA','TSM'],china:['1888.HK','600330.SH','603629.SSE','603773.SS','300476.SZSE','000636.SZ'],
 eastasia:['3006.TW','8147.TWO','285A.T','005930.KS','323280.KQ'],europe:['SIVE.ST','LPK.DE','XFAB','ALRIB','ABBN','HUBN','BEAN.SW','FTC.L','BESI.AS','ATS.VI','CRL.MI'],
 other:['HPS-A.TO','PNG.V','EOS.AX','STLTECH','5286.KL','UNKNOWN.XX','']};
 for(const [region,tickers]of Object.entries(examples))for(const ticker of tickers)assert.equal(caps.regionForTicker(ticker),region,ticker);
 assert.equal(caps.regionForTicker('  sive.st  '),'europe');
});

test('region selections compose as a union, with all regions as the default',()=>{
 assert.equal(caps.matchesRegions('AAOI',[]),true);
 assert.equal(caps.matchesRegions('SIVE.ST',['usa','europe']),true);
 assert.equal(caps.matchesRegions('AAOI',['usa','europe']),true);
 assert.equal(caps.matchesRegions('3006.TW',['china']),false);
 assert.equal(caps.matchesRegions('3006.TW',['eastasia']),true);
});

test('region preferences migrate China, retire Ex-China and reject corrupt saves',()=>{
 const storage=data=>({getItem:key=>data[key]??null});
 assert.deepEqual(caps.loadRegions(storage({'regionFilter_v1':'china'})),['china']);
 assert.deepEqual(caps.loadRegions(storage({'regionFilter_v1':'exchina'})),[]);
 assert.deepEqual(caps.loadRegions(storage({'portfolioRegions_v2':'["other","china","bogus","china"]'})),['china','other']);
 assert.deepEqual(caps.loadRegions(storage({'portfolioRegions_v2':'broken'})),[]);
 assert.deepEqual(caps.loadRegions(storage({'portfolioRegions_v2':'null'})),[]);
});

test('original listings stay in AI stocks and later additions go to Other',()=>{
 for (const t of ['KO','COST','NVDA','DRAM','000660.KS','HPS-A.TO','SIVE.ST','688498.SSE']) {
  assert.equal(caps.matchesGroup(t,'ai'),true,t);
  assert.equal(caps.matchesGroup(t,'other'),false,t);
  assert.equal(caps.matchesGroup(t,'all'),true,t);
 }
 for (const t of ['JPM','BRK.B','PANW','7203.T','FUTURE','NEW.SW']) {
  assert.equal(caps.matchesGroup(t,'ai'),false,t);
  assert.equal(caps.matchesGroup(t,'other'),true,t);
  assert.equal(caps.matchesGroup(t,'all'),true,t);
 }
});
test('group choices persist and fall back to All on a bad preference',()=>{
 for(const value of ['all','ai','other',null,'x','']) {
  const storage={getItem:key=>key==='portfolioStockGroup_v1'?value:null};
  assert.equal(caps.loadStockGroup(storage),value==='ai'||value==='other'?value:'all');
 }
 assert.equal(caps.loadStockGroup({getItem:()=>{throw Error('blocked')}}),'all');
});
