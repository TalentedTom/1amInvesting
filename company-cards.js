(function (root) {
    'use strict';
    const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function companyName(row, language, aliases = {}) {
        return (language === 'en' && aliases[row.Ticker]) || String(row.Name || row.Ticker).trim();
    }
    function initials(name) {
        const words = String(name).match(/[A-Za-z0-9]+/g) || [];
        return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
    }
    function logo(row) {
        return `<span class="company-logo"><span class="company-monogram" aria-hidden="true">${escape(initials(row.name))}</span>` +
            `<img src="${escape(row.logo)}" alt="" width="64" height="64" loading="lazy" decoding="async" onload="this.parentElement?.classList.add('logo-loaded')" onerror="this.style.display='none'"></span>`;
    }
    function dailyChange(value) {
        const text = String(value ?? '').trim().replace(/−/g, '-').replace(/%$/, '').trim();
        const number = text ? Number(text) : NaN;
        if (!Number.isFinite(number)) return {label:'—', tone:'neutral'};
        return {label:(number > 0 ? '+' : '') + number.toFixed(2) + '%',
            tone:number > 0 ? 'positive' : number < 0 ? 'negative' : 'neutral'};
    }
    function quote(row, labels) {
        const change = dailyChange(row.dailyChange);
        return `<span class="card-quote" id="card-quote-${escape(row.ticker)}">` +
            `<span><span class="card-quote-label">${escape(labels.price)}</span><span class="card-quote-price">${row.price} <small>${escape(row.quoteCurrency)}</small></span></span>` +
            `<span class="card-quote-daily"><span class="card-quote-label">${escape(labels.dailyChange)}</span><span class="quote-change quote-${change.tone}">${escape(change.label)}</span></span></span>`;
    }
    function targetMetric(row, labels, prefix = 'card') {
        return `<span class="card-target-metric" id="${escape(prefix)}-target-${escape(row.ticker)}"><span class="card-label">${escape(labels.priceTarget)}</span>` +
            `<span class="card-target-value">${escape(row.priceTarget)} <small>${escape(row.quoteCurrency)}</small></span></span>`;
    }
    function create({grid, dialog, additions, onStar, onChart, onReport, onEtf, onTable, onResearchTool}) {
        let rows = [], labels = {}, opener = null, selected = null, lastHtml = '', lastAdditions = '', followUpAction = false;
        const content = dialog.querySelector('[data-overview-content]');
        const close = () => dialog.close();
        function historyButton(row) {
            return '<button type="button" class="model-history-link" aria-haspopup="dialog" data-model-history="' + escape(row.ticker) +
                '" aria-label="' + escape(row.historyAction + ' · ' + row.name + ' · ' + row.historyLabel) + '">' + escape(row.historyLabel) + ' ›</button>';
        }
        function renderDetails() {
            const row = rows.find(r => r.ticker === selected);
            if (!row) { if (dialog.open) close(); return; }
            const scrollTop = dialog.scrollTop;
            content.innerHTML = `<div class="overview-identity">${logo(row)}<div><p class="company-symbol">${escape(row.ticker)}</p>` +
                `<h2 id="company-overview-title">${escape(row.name)}</h2><p class="business-profile">${escape(row.description)}</p></div>` +
                (row.hasReport ? `<button type="button" class="research-link overview-research" data-overview-action="report">${escape(labels.report)}</button>` : '') +
                `</div>` +
                `<div class="overview-metrics"><div><span class="card-label">${escape(labels.ev)}</span><div class="card-ev">${row.ev}</div></div>` +
                `<div>${targetMetric(row, labels, 'overview')}${historyButton(row)}</div>${row.calculation ? `<p class="target-calculation">${escape(row.calculation)}</p>` : ''}<div class="overview-metric-driver"><span class="card-label">${escape(labels.driver)}</span>${row.driver}</div></div>` +
                `<p class="overview-explanation">${escape(labels.evExplanation)}</p>` +
                `<dl class="overview-facts"><div><dt>${escape(labels.price)}</dt><dd>${row.price} <small>${escape(row.quoteCurrency)}</small></dd></div>` +
                `<div><dt>${escape(labels.dailyChange)}</dt><dd class="quote-change quote-${dailyChange(row.dailyChange).tone}">${escape(dailyChange(row.dailyChange).label)}</dd></div>` +
                `<div><dt>${escape(labels.base)}</dt><dd>${row.base}</dd></div><div><dt>${escape(labels.upside)}</dt><dd>${escape(row.upside)}</dd></div>` +
                `<div class="overview-cap"><dt>${escape(labels.marketCap)}</dt><dd>${escape(row.marketCap)}${row.marketCapTitle ? `<small>${escape(row.marketCapTitle)}</small>` : ''}</dd></div></dl>` +
                `<h3 class="overview-heading">${escape(labels.targets)}</h3><p class="overview-currency">${escape(labels.currency)}</p>` +
                `<div class="overview-quarters">${row.quarters.map(q => `<div${q.active ? ' class="overview-target"' : ''}><span class="card-label">${escape(q.label)}</span><strong>${q.html}</strong></div>`).join('')}</div>` +
                `<h3 class="overview-heading">${escape(labels.driver)}</h3><p class="overview-explanation">${escape(labels.driverExplanation)}</p>` +
                `<div class="overview-actions"><button type="button" data-overview-action="compare" aria-haspopup="dialog">${escape(row.compareLabel)}</button>` +
                `${row.isEtf ? `<button type="button" class="overview-primary" data-overview-action="etf">${escape(labels.etf)}</button>` : ''}` +
                `<button type="button" data-overview-action="chart">${escape(labels.chart)}</button>` +
                (row.outsideFilters ? '' : `<button type="button" data-overview-action="table">${escape(labels.table)}</button>`) + '</div>' +
                `<p class="overview-currency">${escape(labels.disclaimer)}</p>`;
            dialog.scrollTop = scrollTop;
        }
        function openCompany(ticker, button) {
            opener = button; selected = ticker; followUpAction = false;
            renderDetails(); dialog.showModal(); dialog.scrollTop = 0;
        }
        const detailLabel = additions?.parentElement.querySelector('.valuation-descriptions');
        const showDescriptions = detailLabel?.querySelector('input');
        let recent = [];
        function renderAdditions() {
            if (!additions) return;
            additions.parentElement.hidden = !recent.length;
            const detailed = !!showDescriptions?.checked;
            additions.classList.toggle('with-descriptions', detailed);
            const html = recent.map(row =>
                '<li><button type="button" data-latest-ticker="' + escape(row.ticker) +
                '" aria-haspopup="dialog" aria-controls="company-overview" title="' + escape(row.name) + '">' +
                '<b>' + escape(row.ticker) + '</b>' +
                (detailed ? '<span class="valuation-description">' + escape(row.description || '—') + '</span>' : '') +
                '</button></li>'
            ).join('');
            if (html !== lastAdditions) { additions.innerHTML = html; lastAdditions = html; }
        }
        showDescriptions?.addEventListener('change', renderAdditions);
        additions?.addEventListener('click', event => {
            const button = event.target.closest('[data-latest-ticker]');
            if (button) openCompany(button.dataset.latestTicker, button);
        });
        grid.addEventListener('click', event => {
            const history = event.target.closest('[data-model-history]');
            if (history) { onResearchTool('history', history.dataset.modelHistory, history); return; }
            if (event.target.closest('[data-base-ticker]')) return;
            const report = event.target.closest('[data-card-report]');
            if (report && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                event.preventDefault();
                onReport(report.dataset.cardReport);
                return;
            }
            const star = event.target.closest('[data-card-star]');
            if (star) { onStar(star.dataset.cardStar); return; }
            const button = event.target.closest('[data-company-open]') ||
                event.target.closest('.company-cap')?.closest('.company-card-main')?.querySelector('[data-company-open]');
            if (!button) return;
            openCompany(button.dataset.companyOpen, button);
        });
        dialog.querySelector('[data-overview-close]').addEventListener('click', close);
        dialog.addEventListener('click', event => {
            if (event.target === dialog) {
                const r = dialog.getBoundingClientRect();
                if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
            }
            const history = event.target.closest('[data-model-history]');
            if (history) { onResearchTool('history', selected, history); return; }
            const control = event.target.closest('[data-overview-action]');
            const action = control?.dataset.overviewAction;
            if (action === 'compare') { onResearchTool('compare', selected, control); return; }
            if (!action) return;
            const ticker = selected; followUpAction = true; close();
            if (action === 'report') onReport(ticker);
            if (action === 'chart') onChart(ticker);
            if (action === 'etf') onEtf();
            if (action === 'table') onTable(ticker);
        });
        dialog.addEventListener('close', () => {
            if (followUpAction) { followUpAction = false; return; }
            const replacement = Array.from(grid.querySelectorAll('[data-company-open]')).find(b => b.dataset.companyOpen === selected);
            (opener?.isConnected ? opener : replacement)?.focus({preventScroll: true});
        });
        return {
            render(nextRows, nextLabels, latest = []) {
                rows = nextRows.concat(latest.filter(row => row.outsideFilters)); labels = nextLabels;
                recent = latest;
                if (detailLabel) {
                    const words = root.ResearchTools.copy[labels.language];
                    detailLabel.querySelector('span').textContent = words.details;
                    detailLabel.title = words.descriptions;
                }
                renderAdditions();
                const focused = grid.contains(document.activeElement) ? document.activeElement : null;
                const focusTicker = focused?.dataset.modelHistory || focused?.dataset.cardReport || focused?.dataset.cardStar || focused?.dataset.baseTicker || focused?.dataset.companyOpen;
                const focusKind = focused?.dataset.modelHistory ? 'data-model-history' : focused?.dataset.cardReport ? 'data-card-report' : focused?.dataset.cardStar ? 'data-card-star' : focused?.dataset.baseTicker ? 'data-base-ticker' : 'data-company-open';
                const html = nextRows.map(row => {
                    const starLabel = (row.starred ? labels.unstar : labels.star) + ': ' + row.name;
                    return `<article class="company-card${row.starred ? ' company-starred' : ''}${row.archived ? ' company-archived' : ''}" data-card-ticker="${escape(row.ticker)}">` +
                        `<div class="company-card-main"><button type="button" class="company-card-hit" data-company-open="${escape(row.ticker)}" aria-haspopup="dialog" aria-controls="company-overview" aria-describedby="profile-${escape(row.ticker)} card-quote-${escape(row.ticker)} card-ev-${escape(row.ticker)} card-target-${escape(row.ticker)} card-driver-${escape(row.ticker)}" aria-label="${escape(labels.open + ': ' + row.name)}"></button>` +
                        `<span class="company-identity">${logo(row)}<span class="company-identity-text"><span class="company-name">${escape(row.name)}</span><span class="company-symbol">${escape(row.ticker)}</span><span class="company-cap" title="${escape(row.marketCapTitle || '')}">${escape(row.marketCap)}</span></span></span>` +
                        `<span class="business-profile" id="profile-${escape(row.ticker)}">${escape(row.description)}</span>` + quote(row, labels) +
                        `<span class="card-metrics"><span class="card-metric" id="card-ev-${escape(row.ticker)}"><span class="card-label">${escape(labels.ev)}</span><span class="card-ev">${row.ev}</span></span>` +
                        (`<span class="card-target-block">${targetMetric(row, labels)}${historyButton(row)}</span>`) + `<span class="card-horizon">${escape(labels.horizon)}</span></span>` +
                        `<span class="card-driver" id="card-driver-${escape(row.ticker)}"><span class="card-label">${escape(labels.driver)}</span>${row.driver}</span>` +
                        `<span class="card-bottom"><span>${escape(row.isEtf ? labels.etf : labels.modelOverview)}</span><span class="card-open">${escape(labels.open)} <span aria-hidden="true">↗</span> </span></span></div>` +
                        `<div class="card-base-control">${row.hasReport ? `<a class="research-link" data-card-report="${escape(row.ticker)}" href="/r/${encodeURIComponent(row.ticker)}/${labels.language === 'zh-CN' ? 'zh/' : ''}" aria-label="${escape(labels.report + ' · ' + row.name)}">${escape(labels.report)}</a>` : ''}<span class="card-label">${escape(labels.base)}</span>${row.base}</div>` +
                        `<button type="button" class="card-star" data-card-star="${escape(row.ticker)}" aria-pressed="${row.starred}" aria-label="${escape(starLabel)}" title="${escape(starLabel)}">${row.starred ? '★' : '☆'}</button></article>`;
                }).join('') || `<p class="company-empty">${escape(labels.empty)}</p>`;
                // Avoid replacing focused buttons on no-change polls.
                if (lastHtml !== html) { grid.innerHTML = html; lastHtml = html; }
                if (focusTicker) {
                    const replacement = Array.from(grid.querySelectorAll('[' + focusKind + ']')).find(b => b.getAttribute(focusKind) === focusTicker);
                    replacement?.focus({preventScroll: true});
                }
                if (dialog.open) {
                    const action = document.activeElement?.dataset.overviewAction;
                    renderDetails();
                    if (action) dialog.querySelector(`[data-overview-action="${action}"]`)?.focus({preventScroll: true});
                }
            }
        };
    }
    const api = {create, escape, companyName, initials, logo, dailyChange, quote, targetMetric};
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CompanyCards = api;
})(typeof window !== 'undefined' ? window : globalThis);
