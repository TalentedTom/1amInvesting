// Only signed, already rendered TradingView charts. No broker login or market feed here.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const key = createPublicKey({type:'spki',format:'der',key:Buffer.from(
    'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA08SQ/bzy4kmOHSfqV9C/Ce516MT2tRBg8Llb8dljeA+Joi8FZpQjZhElnlbNc2Gv9lqGftKHKiRi/jD1gkRKtnqn3g5OnXEDDp5U7jH3TXbAFtuYaf9GvvT/s+NSctIzIAi3LjoA04SB/EvYGOw/QRIbmS7ocf3kSx4UYDEpqKs0I+8cD32/8LHzMVcT0Ez7hUrdLh0KOhxQao0g4uhZFt65PebEAeP81l2KYG5VuKsOgCs/UQEdLb39n3daMjCiXAV+XdQpeMZRev1kLTPWPfITvyRz1dX/djYMR3SJ8kTCqDbHluZJdCgcuZGFu05qvElkrbCyf4FNwA8K6mOYucboB7sGpk/GYeBW0GS5zNJNbM9yvO+fBHPtcgPW4jvf0JpGDJb3246ifaTsYctD8wxNa7sOG8GmXncXb4tXoEYNe8El7pPpbG/hD04d5T/O/Fqe01GHU8087mdIqRBYzBouyFMA6nsPPTakBGRIS1OluLvUeSEi5CVNb5njuCaFAgMBAAE=', 'base64')});
const digest = data => createHash('sha256').update(data).digest('hex');
const calendar = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Toronto',
    year:'numeric',month:'2-digit',day:'2-digit'});
const day = time => calendar.format(time);
const fail = status => new Response(null, {status,headers:{'Cache-Control':'no-store'}});
const empty = {version:1,date:null,charts:[]};
const storeName = 'research-chart-images-v1';
const id = /^[a-f0-9]{64}$/;

function validIndex(data, today) {
    if (!data || data.version !== 1 || data.date !== today ||
        Object.keys(data).sort().join() !== 'charts,date,version' ||
        !Array.isArray(data.charts) || data.charts.length < 1 || data.charts.length > 2000) return false;
    const tickers = new Set(), images = new Set();
    for (const item of data.charts) {
        const fields = item && Object.keys(item).sort().join();
        const withScore = fields === 'adr100,at,hash,ticker';
        if ((!withScore && fields !== 'at,hash,ticker') ||
            (withScore && (!Number.isSafeInteger(item.adr100) || Math.abs(item.adr100) > 9999)) ||
            typeof item.ticker !== 'string' || !/^[A-Z0-9.-]{1,24}$/.test(item.ticker) ||
            typeof item.hash !== 'string' || !id.test(item.hash) ||
            !Number.isSafeInteger(item.at) || item.at < 0 || item.at > Date.now() + 60000 ||
            day(item.at) !== today || tickers.has(item.ticker) || images.has(item.hash)) return false;
        tickers.add(item.ticker);
        images.add(item.hash);
    }
    return true;
}

async function eachBatch(items, fn) {
    for (let i=0;i<items.length;i+=16) await Promise.all(items.slice(i,i+16).map(fn));
}

function validPng(body) {
    return body.length >= 4096 && body.length <= 4000000 &&
        body.subarray(0,16).toString('hex') === '89504e470d0a1a0a0000000d49484452' &&
        body.subarray(-12).toString('hex') === '0000000049454e44ae426082';
}

// One-time extension of the signed Dec 22 beta. Bind both sides to the
// verified rows, including optional ADR readings, regardless of JSON key order.
const betaAdditions = new Set(['ANT','SIVE.ST']);
function extendsBeta(prior, next) {
    if (next.date !== '2026-12-22' || !prior.etag || !validIndex(prior.data, next.date) ||
        prior.data.charts.length !== 195 || next.charts.length !== 197) return false;
    const original = next.charts.filter(item => !betaAdditions.has(item.ticker));
    if (original.length !== 195) return false;
    const fingerprint = charts => digest(JSON.stringify(charts
        .map(({ticker,at,hash,adr100}) => [ticker,at,hash,adr100 ?? null])
        .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)));
    const verified = '97e67880c4bfd09c4b76d327eb021a0053e59ca2d4c35246eefda048a51db612';
    return fingerprint(prior.data.charts) === verified && fingerprint(original) === verified;
}

// A verified image-only release may receive its first rankings on the same
// Toronto day. Preserve the full ordered batch and every original capture.
function addsRankings(prior, next) {
    if (!prior.etag || !validIndex(prior.data, next.date) ||
        prior.data.charts.length !== next.charts.length) return false;
    let ranked = 0;
    for (const [i, row] of next.charts.entries()) {
        const original = prior.data.charts[i];
        if (original.adr100 !== undefined || original.ticker !== row.ticker ||
            original.hash !== row.hash || original.at !== row.at) return false;
        if (row.adr100 !== undefined) ranked++;
    }
    return ranked * 100 >= next.charts.length * 95;
}

// The index is the only public pointer. Change it only after every PNG is present.
async function commit(store, body) {
    let next;
    try { next = JSON.parse(body.toString('utf8')); } catch { return fail(400); }
    if (!validIndex(next,day(Date.now()))) return fail(400);
    const prior = await store.getWithMetadata('current',{type:'json'});
    if (!prior || JSON.stringify(prior.data) !== JSON.stringify(next)) {
        const sameDay = prior?.data.date === next.date;
        if (prior && (prior.data.date > next.date || (sameDay && !extendsBeta(prior, next) && !addsRankings(prior, next)))) return fail(409);
        let complete = true;
        await eachBatch(next.charts, async entry => {
            const key = 'images/' + entry.hash;
            if (!await store.getMetadata(key)) { complete = false; return; }
            if (sameDay && betaAdditions.has(entry.ticker)) {
                const image = Buffer.from(await store.get(key,{type:'arrayBuffer'}) || []);
                if (!validPng(image) || digest(image) !== entry.hash) complete = false;
            }
        });
        if (!complete) return fail(409);
        const result = await store.setJSON('current', next,
            prior ? {onlyIfMatch:prior.etag} : {onlyIfNew:true});
        if (!result.modified) return fail(409);
    }
    // Retrying an already committed batch also finishes interrupted cleanup.
    const live = new Set(next.charts.map(item=>'images/'+item.hash));
    const {blobs} = await store.list({prefix:'images/'});
    await eachBatch(blobs.filter(b=>!live.has(b.key)), b=>store.delete(b.key));
    return fail(204);
}

export async function respond(request, store) {
    const params = new URL(request.url).searchParams;
    if (request.method === 'GET') {
        const hash = params.get('image');
        if (hash !== null && !id.test(hash)) return fail(404);
        const data = await store.get('current',{type:'json'}) || empty;
        if (hash === null) return Response.json(data,{headers:{
            'Cache-Control':'no-cache','Netlify-CDN-Cache-Control':params.has('verify') ? 'no-store' : 'public, max-age=30'}});
        if (!data.charts.some(item=>item.hash===hash)) return fail(404);
        const image = await store.get('images/'+hash,{type:'arrayBuffer'});
        if (!image || digest(Buffer.from(image)) !== hash) return fail(404);
        return new Response(image,{headers:{'Content-Type':'image/png','X-Content-Type-Options':'nosniff',
            'Cache-Control':'public, max-age=900','Netlify-CDN-Cache-Control':'public, max-age=900'}});
    }
    if (request.method !== 'POST') return fail(405);
    const timestamp = request.headers.get('x-chart-time') || '';
    const action = params.get('action');
    const proof = request.headers.get('x-chart-signature') || '';
    const hash = request.headers.get('x-chart-digest') || '';
    if (!['png','index'].includes(action) || !id.test(hash) || !/^\d{10}$/.test(timestamp) ||
        Math.abs(Date.now()/1000 - Number(timestamp)) > 1200 ||
        !verify('sha256',Buffer.from('1am-charts-v1 '+timestamp+' '+action+' '+hash),key,Buffer.from(proof,'base64')))
        return fail(403);
    const body = Buffer.from(await request.arrayBuffer());
    if (digest(body) !== hash) return fail(400);
    if (action === 'index') return body.length > 350000 ? fail(413) : commit(store,body);
    if (!validPng(body)) return fail(400);
    await store.set('images/'+hash,new Uint8Array(body),{onlyIfNew:true});
    return fail(204);
}

export default async request => respond(request,getStore({name:storeName,consistency:'strong'}));
