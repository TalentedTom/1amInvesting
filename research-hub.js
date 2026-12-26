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
