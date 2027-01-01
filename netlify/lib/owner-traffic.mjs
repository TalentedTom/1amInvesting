import {key as citationKey, parse as parseCitations} from './citations.mjs';
import { pbkdf2Sync, timingSafeEqual } from 'node:crypto';
import { report, storage } from './traffic.mjs';

// Pin a verified Google identity without including the owner's address in the repo.
// A configured Supabase UUID narrows this check further. No browser-supplied role is trusted.
const salt = '67a7930e97bc1f2678a21fbf7152a811';
const owner = Buffer.from('5e18171d9da9ed820c88c916d28c1a438f0353e9aeb17983d96ef54a16abf51d','hex');
function matches(email) {
    return timingSafeEqual(owner,pbkdf2Sync(email,salt,600000,32,'sha256'));
}
export function isOwner(user,id,matchEmail=matches) {
    if (!user?.id || user.is_anonymous || !user.email_confirmed_at || (id && user.id!==id)) return false;
    const email=user.email?.trim().toLowerCase();
    if (!email || !Array.isArray(user.identities)) return false;
    return user.identities.some(i=>i.provider==='google' && i.user_id===user.id &&
        i.identity_data?.email_verified===true && i.identity_data.email?.trim().toLowerCase()===email) &&
        matchEmail(email);
}

const headers = {
    'Cache-Control':'private, no-store, max-age=0','Netlify-CDN-Cache-Control':'no-store',
    'Vary':'Authorization','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff',
    'Cross-Origin-Resource-Policy':'same-origin'
};
const empty=status=>new Response(null,{status,headers});
export async function serve(request,env,getStore,authFetch=fetch,matchEmail=matches) {
    const importing = request.method==='POST' && new URL(request.url).searchParams.get('citations')==='1';
    if (!importing && request.method!=='GET') return empty(405);
    const bearer=request.headers.get('authorization')||'';
    if (bearer.length>16384 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(bearer)) return empty(401);
    const url=env.ACCOUNT_PROJECT_URL, apikey=env.ACCOUNT_PUBLIC_KEY;
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || !/^sb_publishable_[\w-]+$/.test(apikey)) return empty(503);
    try {
        const response=await authFetch(new URL('/auth/v1/user',url),{
            headers:{Authorization:bearer,apikey},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)
        });
        if (!response.ok) return empty([400,401,403].includes(response.status)?401:503);
        if (!isOwner(await response.json(),env.ANALYTICS_OWNER_ID,matchEmail)) return empty(403);
        const params=new URL(request.url).searchParams;
        if (importing) {
            if(request.headers.get('content-type')?.split(';')[0]!=='application/json' ||
               Number(request.headers.get('content-length'))>1800000)return empty(400);
            let snapshot;
            try {snapshot=parseCitations(await request.json());}
            catch {return empty(400);}
            await getStore(storage).setJSON(citationKey,snapshot);
            return Response.json(snapshot,{headers});
        }
        if (params.get('check')==='1') return empty(204);
        const days=Number(params.get('days')||7);
        if (![1,7,30].includes(days)) return empty(400);
        const store=getStore(storage);
        const [stats,citations]=await Promise.all([report(store,days),store.get(citationKey,{type:'json'})]);
        return Response.json({...stats,citations:citations||null},{headers});
    } catch { return empty(503); }
}
