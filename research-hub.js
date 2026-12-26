(() => {
    const modes = document.querySelectorAll('[data-theme]');
    const search = document.getElementById('filter');
    const directory = document.querySelector('.directory');
    const flags = document.querySelectorAll('a.flag-btn');
    function theme(mode) {
        document.body.classList.toggle('light-mode', mode === 'light');
        modes.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.theme === mode)));
    }
    theme(document.body.classList.contains('light-mode') ? 'light' : 'dark');
    modes.forEach(btn => btn.addEventListener('click', () => {
        theme(btn.dataset.theme);
        try { localStorage.setItem('theme', btn.dataset.theme); } catch (_) {}
    }));
    flags.forEach(flag => flag.addEventListener('click', () => {
        try { localStorage.setItem('currentLang', flag.hreflang); } catch (_) {}
    }));
    addEventListener('keydown', event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            search.focus();
            search.select();
        }
    });
    // Weekly searches submit to this same, crawlable directory.
    if (!directory) return;
    const links = Array.from(directory.querySelectorAll('a'), a => ({
        a, key: [a.querySelector('b').textContent, a.querySelector('.company span').textContent, a.dataset.alias].join(' ').toLowerCase()
    }));
    const matches = document.getElementById('matches');
    const all = matches.textContent;
    function filter() {
        const term = search.value.trim().toLowerCase();
        let count = 0;
        for (const {a, key} of links) {
            a.hidden = !key.includes(term);
            if (!a.hidden) count++;
        }
        matches.textContent = term ? count + ' / ' + links.length : all;
        document.getElementById('no-results').hidden = count > 0;
        flags.forEach(a => { a.search = term ? new URLSearchParams({q:search.value}).toString() : ''; });
    }
    if (!search.value) search.value = new URLSearchParams(location.search).get('q') || '';
    search.addEventListener('input', filter);
    search.form.addEventListener('submit', event => {
        event.preventDefault();
        if (directory.querySelectorAll('a:not([hidden])').length === 1) directory.querySelector('a:not([hidden])').click();
        else search.blur();
    });
    addEventListener('pageshow', filter);
    filter();
})();

// Share a canonical, language-specific page. Posting always requires a visitor action.
(() => {
    const box = document.querySelector('.share-box');
    if (!box) return;
    const zh = document.documentElement.lang === 'zh-CN';
    const url = document.querySelector('link[rel="canonical"]').href;
    const title = document.title;
    const native = box.querySelector('[data-native]');
    const status = box.querySelector('[role="status"]');
    const fallback = box.querySelector('input');
    fallback.value = url;
    for (const a of box.querySelectorAll('[data-social]')) {
        const target = new URL(url);
        const source = a.dataset.social;
        target.search = new URLSearchParams({utm_source:source,utm_medium:source==='email'?'email':'social',
            utm_campaign:target.pathname.startsWith('/weekly/')?'weekly_share':'report_share'});
        const encoded = encodeURIComponent(target.href);
        a.href = source==='x' ? 'https://x.com/intent/tweet?url='+encoded :
            source==='linkedin' ? 'https://www.linkedin.com/sharing/share-offsite/?url='+encoded :
            'mailto:?subject='+encodeURIComponent(title)+'&body='+encoded;
    }
    function manual() {
        fallback.hidden = false;
        fallback.focus();
        fallback.select();
        status.textContent = zh ? '请选择并复制链接' : 'Select and copy the link';
    }
    if (navigator.share) {
        native.hidden = false;
        native.addEventListener('click',async () => {
            try { await navigator.share({title,url}); }
            catch (err) { if (err.name!=='AbortError') manual(); }
        });
    }
    box.querySelector('[data-copy]').addEventListener('click',async () => {
        try {
            await navigator.clipboard.writeText(url);
            fallback.hidden = true;
            status.textContent = zh ? '链接已复制' : 'Link copied';
        } catch { manual(); }
    });
    box.addEventListener('keydown',e=>{
        if (e.key==='Escape') {
            box.open = false;
            box.querySelector('summary').focus();
        }
    });
})();
