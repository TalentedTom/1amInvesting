/* Uses the real browser SDK with a local app and intercepted provider APIs. */
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const root=path.join(__dirname,'..'),url='https://test.supabase.co';
const types={'.js':'application/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const file=path.resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',types[path.extname(file)] || 'application/octet-stream');fs.createReadStream(file).pipe(res);
});
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const origin='http://127.0.0.1:'+server.address().port;
    try {
        for(const [engine,lang,width] of [[chromium,'en',1280],[webkit,'zh-CN',375]]){
            const browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROME_PATH}: {});
            try{
                const page=await browser.newPage({viewport:{width,height:805}}), errors=[];
                page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
                let prefs={stars:[],enabled:false,locale:'en'},unsubscribed=false;
                const writes=[];
                await page.route('**/account-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.PORTFOLIO_ACCOUNTS='+JSON.stringify({url,key:'sb_publishable_test',providers:['google','apple','facebook'],email:true})}));
                const photo='https://lh3.googleusercontent.com/a/test-visitor';
                const user={id:'00000000-0000-4000-8000-000000000001',email:'visitor@example.invalid',
                    email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{provider:'google'},user_metadata:{picture:photo}};
                const expires=Math.floor(Date.now()/1000)+3600;
                const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
                const session={user,access_token:enc({alg:'HS256'})+'.'+enc({sub:user.id,exp:expires})+'.test',
                    token_type:'bearer',refresh_token:'test',expires_at:expires,expires_in:3600};
                await page.route(/^https:\/\//,async r=>{
                    if(r.request().url()===photo)return r.fulfill({contentType:'image/svg+xml',
                        body:'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="12" fill="blue"/></svg>'});
                    const u=new URL(r.request().url());
                    if(u.origin!==url)return r.abort();
                    if(u.pathname.endsWith('/authorize'))return r.fulfill({contentType:'text/plain',body:'Provider handoff'});
                    if(u.pathname.endsWith('/token'))return r.fulfill({json:session});
                    if(u.pathname.endsWith('/user'))return r.fulfill({json:user});
                    if(u.pathname.endsWith('/logout'))return r.fulfill({status:204});
                    const args=r.request().postDataJSON() || {};
                    if(u.pathname.endsWith('watch_mail')){prefs={...prefs,enabled:args.subscribe,locale:args.language_code};}
                    if(u.pathname.endsWith('watch_stars')){
                        writes.push(args.starred);
                        await new Promise(resolve=>setTimeout(resolve,180));
                        const set=new Set(prefs.stars);
                        args.symbols.forEach(s=>args.starred?set.add(s):set.delete(s));prefs.stars=[...set];
                    }
                    if(u.pathname.endsWith('watch_unsubscribe'))unsubscribed=true;
                    return r.fulfill({json:prefs});
                });
                const account=origin+'/account/?lang='+lang;
                const home=origin+'/?lang='+lang, link=page.locator('header #account-link');
                await page.goto(home);
                await page.locator('.flag-btn[data-lang="'+lang+'"]').click();
                await link.waitFor();
                assert.equal((await link.textContent()).trim(),lang==='en'?'My account':'我的账户');
                assert.equal(await link.locator('img').count(),0);
                assert.equal(await link.getAttribute('href'),'/account/?lang='+lang);
                const dialog=page.getByRole('dialog',{name:lang==='en'?'My account':'我的账户'});
                await link.click();await dialog.waitFor();
                assert.equal(page.url(),home);
                assert.equal(await page.evaluate(()=>document.activeElement.id),'account-close');
                await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
                assert.equal(await page.evaluate(()=>document.activeElement.id),'account-link');
                for(const provider of ['google','apple','facebook']){
                    await page.goto(home);await link.click();
                    await dialog.locator('[data-provider='+provider+']').click();
                    await page.waitForURL(u=>u.pathname.endsWith('/authorize'));
                    const query=new URL(page.url()).searchParams;
                    assert.equal(query.get('provider'),provider);
                    assert.equal(query.get('redirect_to'),account);
                    assert.equal(query.get('code_challenge_method'),'s256');
                    assert(query.get('code_challenge'));
                }
                await page.goto(account+'&error=access_denied');await page.waitForURL(home);
                await dialog.waitFor();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes(document.documentElement.lang==='zh-CN'?'中断':'interrupted'));
                await page.mouse.click(2,2);await dialog.waitFor({state:'hidden'});
                await page.evaluate(()=>localStorage.setItem('watchlist_v1','["MU"]'));
                await link.click();await dialog.locator('[data-provider=google]').click();
                await page.waitForURL(u=>u.pathname.endsWith('/authorize'));
                await page.goto(account+'&code=test-code');await page.waitForURL(home);
                await dialog.waitFor();await page.locator('#import').click();
                await page.waitForFunction(()=>document.querySelector('#symbols').textContent==='MU');
                assert.deepEqual(prefs.stars,['MU']);assert.equal(prefs.enabled,false);
                await page.locator('#enabled').check();await page.locator('#mail-language').selectOption(lang);
                await page.locator('#save').click();await page.waitForFunction(()=>!document.querySelector('#save').disabled);
                assert.equal(prefs.enabled,true);assert.equal(prefs.locale,lang);
                await dialog.locator('#account-close').click();await dialog.waitFor({state:'hidden'});
                assert.equal(page.url(),home);
                await link.click();await dialog.locator('#save').waitFor();
                await page.waitForFunction(()=>document.querySelector('#enabled').checked);
                await dialog.locator('#account-close').click();
                await link.locator('img:visible').waitFor();
                assert.equal(await link.locator('img').getAttribute('src'),photo);
                const viewport=page.viewportSize(), box=await link.boundingBox(), title=await page.locator('.logo-area h1').boundingBox();
                assert(box.x>title.x && box.x+box.width<=viewport.width && box.y<title.y+title.height+35 && box.height>=44);
                await page.locator('[data-portfolio-view="cards"]').click();
                const mu=page.locator('[data-card-star="MU"]');
                await page.waitForFunction(()=>document.querySelector('[data-card-star="MU"]')?.getAttribute('aria-pressed')==='true');
                // Imported stars start gold. A red marker leaves the email list intact.
                await mu.click();
                assert.equal(await mu.evaluate(b=>getComputedStyle(b).color),'rgb(255, 48, 69)');
                assert.deepEqual(writes,[true]);
                assert.deepEqual(prefs.stars,['MU']);
                await page.reload();
                await page.locator('[data-portfolio-view="cards"]').click();
                await page.locator('.company-holding [data-card-star="MU"]').waitFor();
                await mu.click();await page.waitForFunction(()=>document.querySelector('[data-card-star="MU"]').getAttribute('aria-pressed')==='false');
                // An immediate second tap while the add is in flight still marks a holding.
                await mu.evaluate(button=>{button.click();button.click();});
                await page.locator('.company-holding [data-card-star="MU"]').waitFor();
                assert.deepEqual(writes,[true,false,true]);
                await mu.click();await page.waitForFunction(()=>document.querySelector('[data-card-star="MU"]').getAttribute('aria-pressed')==='false');
                assert.deepEqual(writes,[true,false,true,false]);
                assert.deepEqual(prefs.stars,[]);assert.equal(await page.evaluate(()=>localStorage.getItem('watchlist_v1')),'["MU"]');
                await page.route(photo,r=>r.abort());
                await page.reload();
                await page.waitForFunction(()=>document.querySelector('#account-link')?.title===document.querySelector('.account-label')?.textContent);
                await page.waitForFunction(()=>!document.querySelector('.account-avatar img'));
                assert(await link.locator('svg').isVisible());
                await link.click();await dialog.locator('#logout').click();await dialog.locator('[data-provider=google]').waitFor();
                assert.equal(page.url(),home);
                await page.goto(account+'#unsubscribe=00000000-0000-4000-8000-000000000000');
                await page.locator('#stop-confirm').click();await page.waitForFunction(()=>!location.hash);
                assert(unsubscribed);
                await page.goto(home);await link.waitFor();
                assert.equal(await link.locator('img').count(),0);
                assert.deepEqual(errors,[]);
                console.log(engine.name(),lang,width,'account popup, provider return, saved preferences, stars, sign-out and unsubscribe passed');
            }finally{await browser.close();}
        }
    }finally{server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
