# 1amInvesting — project guide for Claude

This file auto-loads at the start of every session. It exists so a fresh
Claude instance (new computer, new chat) is operationally up to speed
immediately. If you're reading this on a new machine, also read the
**NEW MACHINE SETUP** section at the bottom.

---

## What this is

A static, single-page portfolio dashboard at **www.1aminvesting.com** tracking
the owner's "AI infrastructure & supply chain" stock book. Deployed on
**Netlify** (Pro, ~3000 build credits/month). The owner is **Tom Szczypka**
(GitHub: `TalentedTom`, X: `@StocksMathPoker`, TradingView: `TalentedInvestor`). Repo:
`https://github.com/TalentedTom/1amInvesting`.

The site is plain HTML/CSS/vanilla JS — no framework, no build step. Netlify
serves the repo as-is.

---

## The #1 recurring task: "update the website"

When the owner says *"I've updated the excel and artifacts, update the website"*,
run this exact pipeline from the repo root:

```bash
git pull --rebase                      # pick up cron commits first (see below)
python update_data.py --cached-translations-only  # xlsx -> data.js + cached zh-CN + score
python scripts/sync_deep_dives.py      # copy/rename deep-dive .md -> deep-dives/
git add -A && git commit -m "..." && git push
```

Then **report what changed** — the owner values a summary of notable EV Upside /
Base moves and any new tickers. The idiom that's worked: diff `data.js` against
the prior commit and list tickers whose Base changed or EV Upside moved ≥15-20
points, plus bucket distribution (HC/WL/FAIL counts from score.py's stdout).

Routine Excel refreshes use `python update_data.py --cached-translations-only`
so publishing fresh numbers does not depend on Google Translate.
It reuses cached Chinese translations, leaves new notes in English, and does
not cache those fallbacks. All workbook data and scoring still refresh normally.
The default invocation remains available for a later Google translation retry.

**Before regenerating, sanity-check the xlsx mtime** (`ls -l ../Artifacts/v3_2_master_portfolio.xlsx`).
The owner has, several times, said "I updated it" when the file wasn't actually
re-saved (saved to a different copy, or editor didn't flush). If mtime is older
than the last commit and the regen yields 0 changes, tell them — the canonical
path the pipeline reads is `../Artifacts/v3_2_master_portfolio.xlsx` (or
`$PORTFOLIO_XLSX`), and their edits probably didn't land there.

**Note the UNDERSCORES in the filename** (`v3_2_`, not `v3.2_`). Two workbooks
whose names differed by that one character sat in `Artifacts/` until 2026-08-27:
the owner had been editing the underscore one for ~a week (his deep dives cite
it as the live workbook) while this pipeline read the dot one, so a whole added
ticker (IREN) never reached the site and several "I updated it" runs came back
as no-ops. The dot copy was verified a strict subset — identical Base, price,
Position Type and all 15 quarterly targets on every shared ticker, differing
only in the Rank column, which the frontend recomputes anyway — and deleted
(recoverable from Google Drive trash). **Keep exactly one workbook in
`Artifacts/`.** If a second ever appears, diff them before assuming which is
canonical; the newer mtime is not automatically the right one.

Each push to `main` triggers ONE Netlify build (~15 credits). That's the only
thing that should cost credits — see the live-prices architecture below.

---

## Data model (the xlsx → data.js contract)

`update_data.py` reads the **"Master Portfolio"** sheet of the xlsx, drops any
`Unnamed:` phantom columns, translates a few text columns to zh-CN, writes
`data.js` (a `window.PORTFOLIO_DATA = {en:[...], "zh-CN":[...]}` global), then
runs `scripts/score.py` to compute derived fields.

Columns the site actually uses: `Rank, Ticker, Name, EV Upside, Base,
Current Price, Upside, Position Type` and quarterly targets from `Q3 2026`
through `Q1 2030` (Master Portfolio columns L:Z), plus later quarters
through `Q4 2030` where supplied. (`Change %` is injected by
the live-price job, not the xlsx.) The owner edits
columns freely — the xlsx has been restructured many times; the code adapts.

The website displays only Q1 2027 through Q2 2028 (six quarters) on all
devices. Later quarters and the 2029/2030 reveal buttons are not shown.
Keep ALL historical/later forecasts in Excel and generated data; this is
only a display limit. Never restore those columns during routine refreshes.

### Quarterly roll-forward (authorized October 2, 2026)
- On January 1, April 1, July 1 and October 1, advance the six-quarter
  display window by one quarter. On April 1, 2027 show Q2 2027 through Q3 2028
  and use Q2 2028 for the active target.
- The owner advanced the active target to Q1 2028 on December 27, 2026.
  The January 1, 2027 window starts at Q1 2027 and retains that Q1 2028
  baseline across all views, research, comparisons, Python, live scoring and DRAM.
  Preserve the December 27 quarterBaseline and same-quarter history for 30-day
  rescores. Changing the visible window alone adds no snapshot or email alert.
  At each subsequent roll, use the quarter four quarters ahead of the current
  calendar quarter. Keep script.js QUARTER_COLS and TARGET_QUARTER aligned with
  scripts/score.py. Research charts highlight the active target in the fifth slot.
  Retain missing forecasts as blanks and the complete source history in the data.
- The recurring thread automation `roll-portfolio-quarter-forward` runs at
  8:45 a.m. America/Toronto on those dates, starting January 1, 2027.
- Verify the needed source targets exist before shipping. Do not manufacture
  forecasts, edit the workbook or publish during an upstream save. Update
  this guide after each roll; do nothing if already rolled.

### Upside Driver column (formerly R / G)
- Show only the dominant share and a clear name, e.g. `100% Growth` or
  `82% Re-Rate`, with a proportional ratio bar underneath. Growth is dark
  green, re-rating bright purple. The bar always places re-rating on the
  left and growth on the right. A rounded 50/50 split reads `50% Each`.
  Hover/accessibility text retains both shares. Never hardcode example values.
- Immediately right of EV Upside, but NOT an EV calculation: no Base score
  or probability weighting. `upside-breakdown.js` computes the display-only
  heuristic from current/live price P, first displayed quarter N (currently
  Q1 2027), and active target T (currently Q1 2028).
- R = max(0, N/P − 1); G = max(0, T/N − 1). Normalize R and G to 100%.
  The two percentage moves have different denominators; this is NOT an
  additive attribution of total return or proof of actual multiple expansion.
  User's corrected example: 100 → 250 → 375 => 150% R and 50% G => 75% / 25%.
- If N <= P and T > P (including zero/negative N), show 0% / 100%.
  If T <= P or a required value is missing, show —. When N > T > P,
  clamp the negative growth component to zero and show 100% / 0%.
- Apply the selected 20x/25x/30x factor to both targets, not P; recalculate
  on each render/live update. Never hardcode a stock's split. Whole-number
  percentages sum to 100; column sorting uses growth share, descending first.
- Test: `node --test tests/upside-breakdown.test.js`.

### Scoring (scripts/score.py) — the heart of it
- **Active target = Q1 2028** (Master Portfolio column R), selected by the
  owner December 27, 2026. Keep this target through March 31, 2027.
- **EV Upside** (headline metric, replaced the old "Total") =
  `round(Base × target/price − 100)`. Displayed as `(1 + EV Upside/100)x`,
  equivalent to the Base-weighted target/price multiple, subject to rounding.
  Both derived fields are always recalculated, never preserved from stale
  workbook or live-feed values from other quarters. Base and quarterly forecasts stay untouched.
  DRAM is the exception: its EV Upside averages the holdings' individual EV
  scores with portfolio weights, independently of its weighted Base (see below).
- Keep `script.js` `TARGET_QUARTER` and `scripts/score.py` `TARGET_COLS[0]`
  aligned on each roll. Python live scoring and DRAM import the latter;
  frontend DRAM receives the former from the table. The target-column tint,
  trim flag, sorting and 20x/25x/30x display scaling use the same active quarter.
  Never rewrite historical bulletin dates/targets when rolling the horizon.
- **Upside** = `target/price` shown as e.g. "4.9x".
- `Total`/`Entry` are still computed internally for the HC/WL/FAIL bucket
  alerts in the cron log, but are NOT displayed.
- Rows with no parseable active target/price are skipped (unranked → pinned bottom,
  shown in the collapsible "research archive").

### Display notes
- Asian + Japanese numeric tickers (`.TW .TWO .KS .KQ .SS .SSE .SZ .SZSE .HK .T`)
  show the **company Name** instead of the code; the canonical ticker lives in a
  `data-ticker` attribute for routing. US/EU tickers show the symbol.
- Logos: FMP for US tickers; `LOGO_OVERRIDES` map (TradingView SVG CDN, Clearbit
  fallback) for international names. To add: try
  `https://s3-symbol-logo.tradingview.com/<slug>--big.svg` (200=good), else
  Clearbit `<domain>`.
- New non-US tickers may need a Yahoo mapping in `scripts/fetch_yahoo.py`
  `BARE_TO_YAHOO` and a TradingView prefix in `script.js` `toTradingViewSymbol`
  / `BARE_TO_TV` — but most resolve natively. Always verify a new ticker:
  `python -c "import yfinance as yf; print(yf.Ticker('XXX').fast_info.last_price)"`.

---

## Live prices — the zero-Netlify-cost architecture (don't break this)

The owner once burned the whole credit budget by having the price cron push to
`main` (every push = a Netlify build). The fix, now in place:

- **`scripts/fetch_live.py`** fetches yfinance prices + recomputes EV
  Upside/Upside/etc and writes **`live.json`**.
- **`.github/workflows/refresh-live-prices.yml`** runs it and force-pushes
  `live.json` to a dedicated **`live-prices` branch** (single orphan commit).
  Netlify only builds `main`, so this costs **zero credits**.
  Triggers: `workflow_dispatch` (fired by **cron-job.org** every ~2 min, US
  market hours), a `push` trigger on data.js/scripts (so off-hours xlsx commits
  refresh live.json within ~90s), and an hourly `schedule` backup heartbeat.
- The frontend polls
  `https://raw.githubusercontent.com/TalentedTom/1amInvesting/refs/heads/live-prices/live.json`
  every 30s and patches Price / Change % / EV Upside / Upside / Total / Entry
  in place. (We tried jsdelivr + statically.io first; both had caching
  problems — raw.githubusercontent is the one that works.)
- **`_headers`** sets `Cache-Control: no-store` on the app shell + data.js so
  browsers (esp. iOS Safari) always fetch fresh after a deploy.

If cron-job.org auto-disables (it did once, during a GitHub Actions outage that
fed it 500s), re-enable it + "Execute now". The hourly GitHub schedule is the
backup. The dispatch endpoint:
`https://api.github.com/repos/TalentedTom/1amInvesting/actions/workflows/refresh-live-prices.yml/dispatches`

### Market caps (owner update, December 15, 2026)

Use Yahoo Finance for listing prices, share counts and FX in both the
market-caps.json seed and the optional live metadata. Keep TradingView for
charts, logos and the owner's profile only. Run `python scripts/market_caps.py`
to rebuild the seed. Keep it separate from valuation and score updates.
Use equivalent company shares at each listing’s own price. Check linked share
classes and receipt ratios, and convert GBp from pence when applying GBP FX.
Verify MU, SKHY and 000660.KS in the table and cards. Preserve the bounded
optional fetch so a metadata outage leaves live prices available.

### fetch_live.py runtime guards (added 2026-08-06 after a 70-min stall)
Yahoo throttles datacenter IPs much harder than home connections. The same
fetch that took ~50 s locally intermittently **hung for 15 min** on GitHub's
runners, blew the job timeout, and left live.json stale for over an hour
(during market hours). yfinance retries internally with no ceiling, so one
throttled ticker blocked the whole sequential loop. Three guards now:
- **Parallel fetch** (`--workers`, default 8) — 98 tickers in ~6 s, was ~50 s.
  Keep this modest; high concurrency from one IP is what provokes throttling.
- **Hard deadline** (`--deadline-seconds`, default 180) — publishes whatever
  arrived and drops stragglers. Payload gains `"partial": true` +
  `expected_count` so partial runs are identifiable. Bounds the bad case at
  ~3 min instead of an open-ended hang.
- **Success floor** (`--min-success-ratio`, default 0.5) — if under half the
  book was fetched, **exit 1 and write nothing**, so the previous good
  live.json survives on the branch. An `ABORT:` line in a failed run is this
  guard working as designed, NOT a bug — a near-empty payload with a fresh
  timestamp is worse than a stale one (the freshness pill would read green
  while most rows silently sat on xlsx values).

`__main__` calls `os._exit()` deliberately: ThreadPoolExecutor threads are
non-daemon, so the default atexit join would wait on a wedged yfinance worker
and reintroduce the exact hang the deadline exists to prevent.

Live quote recovery: if Yahoo FastInfo fails or returns an invalid price,
fetch_live.py tries Yahoo's quote endpoint (`get_info`) for the same symbol
before moving to an exchange alias. This fixes valid names such as AAOI being
omitted and left at their workbook price. Require a sane price and currency;
never invent a quote. The frontend uses the explicit `refs/heads/live-prices`
raw URL to avoid the stale short-path cache and rejects snapshots older than
the last applied timestamp. Both failed requests and deadline omissions mark the
payload partial. Checks: `python -m unittest discover -s tests -p 'test_live_quote_fallback.py'`.

---

## Key frontend pieces (script.js, ~1900 lines, one big DOMContentLoaded)

- `simpleCols` defines the visible columns (incl. pseudo-cols `_chart`,
  `_sparkline`). `formatCell()` renders each cell by name.
- **EV Upside**: 6-tier color (300+ glowing gold, down to red for negatives)
  via `evUpsideStyle()`; shown as a percentage; has a `?` explainer popover.
- **FY27-30**: a "Target" group banner spans them (mobile: floating label in
  the 2027 header anchored right; desktop: JS-measured banner via
  `positionDesktopTarget()`). FY27/FY28 cells carry a tiny green/red % delta
  vs price; FY28 column is tinted (it's the actionable 1-yr number).
- **Growth chart** (`_sparkline` col): 4-bar YoY chart, fixed cross-row scale,
  gold peak-year bar + % label. `renderTrajectorySparkline()`.
- **Live pill**: reports DATA freshness (live.json's `ts`), not fetch time —
  amber "As of Fri 16:59" when >20 min stale.
- **Research archive**: unranked rows collapse behind a toggle (`body.archive-open`).
- **Trim ⚠**: ranked names trading above their active Q1 2028 target get an amber
  flag, using the visitor's selected valuation multiple.
- **Research reader**: report-reader.js renders stock PDFs as a full-screen
  scrollable reading view; previous/next report buttons follow table order.
  The saved-date stamp uses the source PDF's modification date; Back to list/Escape
  closes it. Arrow keys are left available for scrolling, not report switching.
- **TradingView chart modal**, **search**, **en/zh i18n** (the `I18N` dict +
  `tr()`), **dark/light themes**, **Basic/ADV mobile column modes**.
- Controls: Base / Bull / Bull+ valuation selector (unchanged internal
  20x/25x/30x values and 1/1.25/1.5 scaling), Region and Starred watchlist.
  The position-type and SuperCycle filter controls were removed.
- Dilution-alert signup and browser push delivery were removed October 21.
  alerts.js and sw.js only retire previous alert subscriptions/workers; do
  not restore the signup or old alerts API calls on routine updates.
- ETFs, including DRAM, use the $100B+ market-cap filter category, not a
  measured company cap or fund AUM. Their raw reported cap remains null.
- Company cards label the existing Base-weighted EV multiple as Upside; the
  detailed table retains EV Upside. The adjacent 1 Year Price Target is the
  current price times (1 + the same EV score / 100), before badge rounding,
  in native listing units. It is NOT the unweighted quarterly target. Both
  update with live quotes, the active horizon and Base/Bull/Bull+ scenarios,
  including DRAM's independently weighted EV. Do not change source valuations.
- Both views share a company/ticker search. The dropdown searches the full
  roster and opens the company overview on click or Enter, even outside the
  current filters. Only listings with a public PDF show Read research.
  View results jumps to the filtered cards or table.
  The Filters panel holds region, USD market cap, valuation scenario and card sort.
  Card and overview research links open the existing public report reader. Company
  details show the selected quarter forecast × effective Base alongside the displayed
  weighted target. DRAM uses its independently holdings-weighted calculation.
- Region controls live in the shared Filters panel alongside USD market cap.
  Visitors may combine USA, China, Europe, East Asia and Other. Regions follow
  listing markets, not issuer domicile (US ADRs are in USA); East Asia means
  Taiwan/Japan/South Korea, and China means Hong Kong/Shanghai/Shenzhen.
  Bare non-US aliases XFAB/ALRIB/ABBN/HUBN/NKT are European, STLTECH is Other.
  The old China selection migrates; the retired Ex-China selection resets to
  All regions. Selections persist and compose with cap and watchlist filters.

The table re-renders on every live poll; the entry fade-in is gated to first
render only (`body.table-settled`) and tap-expanded rows are preserved by
ticker across rebuilds. The tbody click handler is bound ONCE (guard flag) —
don't rebind it per render.

---

## Personal Base scores (November 7, 2026)

- The header has small X (@StocksMathPoker) and TradingView (TalentedInvestor)
  profile links immediately before language controls. Preserve these links.
- `base-overrides.js` stores whole-number 0–100 personal scores by canonical
  ticker in localStorage `personalBaseScores_v1`. Changes apply to the visitor's
  browser and survive reloads, language/view/scenario changes and live quotes.
- Click a Base in the detailed table, card footer or company overview to edit.
  Amber highlights identify personal scores and DRAM Bases affected by holdings.
  Use Excel Base resets that ticker to the current source. The ETF reset uses
  its model Base. A failed storage write is disclosed as applying for this visit.
- Project fresh display copies on each render. Preserve `PORTFOLIO_DATA`, source
  Base scores, quarterly targets, PDFs and all public/publisher valuations.
  Derive EV, the card price target and Base-dependent ranks from personal scores.
  Unweighted upside, quarterly forecasts and the upside driver retain their
  established target/price formulas. Default visitors keep existing calculations.
- Apply constituent overrides before rebuilding DRAM: its weighted Base and
  separately weighted holdings EV reflect those choices. A direct DRAM override
  scales its holdings-weighted return multiple by personal Base / current
  weighted Base; resetting it retains any constituent choices. Zero weighted
  Base uses the ETF target/price ratio as its defined fallback. Explain this
  in the editor, and preserve the original ETF formulas for default visitors.
- Tests: `node --test tests/base-overrides.test.cjs` plus browser checks of both
  views, live prices, reset, persistence, zero scores, language, scenarios and DRAM.

## Custom DRAM ETF model (September 2026)

- `synthetic_portfolios.json` defines the website-only DRAM row: weighted Base,
  fixed weights MU/Samsung/SK Hynix 25% each, CXMT/SNDK/STX 5% each,
  WDC/Kioxia/Nanya 3% each, Winbond 1%. Do not add it to the workbook.
- Each quarter's return is `sum(weight * (company target/company price - 1))`.
  The displayed ETF target is `DRAM price * (1 + weighted return)`.
  Use native-currency ratios, not raw prices or rounded badges. The owner
  changed Base to the weighted average of its holdings on October 13, 2026;
  `base_method: weighted` persists this in regens, live scoring and the frontend.
  Base = sum(weight * component Base). Keep fractional precision for scoring;
  display with zero decimals. EV Upside is independently averaged from holdings
  (October 13): sum(weight * component EV Upside), with ev_method: weighted.
  Derive each component's EV from its active target/Base/current price using its
  existing whole-point scoring, then preserve fractional average precision.
  Do not average one-decimal display labels or use stale stored feed scores.
  It is NOT weighted Base multiplied by weighted target/price. Apply 25x/30x to
  each component target once, then average those component EV scores. Standalone
  scoring, live prices, display and sorting must all keep this rule. Missing
  component inputs leave EV blank, never silently reweight. Quarterly returns
  still use component weights, not Base scores; forecasts are unchanged. CXMT maps to
  688825.SH as the company-model proxy for its swap.
- `update_data.py` appends the row via `scripts/synthetic_portfolios.py`
  before translation/scoring, so ordinary Excel regens retain it. Its quote
  seed is an observed Yahoo snapshot; routine live polling refreshes it.
- `fetch_live.py` fetches DRAM like any other US ticker, patches ALL prices
  before deriving its score, and still publishes only to `live-prices`.
- `synthetic-portfolios.js` recomputes targets from the current page's
  constituent data before rendering. No stale live.json targets are used.
  Ordinary 20x/25x/30x display scaling then applies once, without compounding.
- Missing constituent targets/prices leave that quarter blank, never silently
  remove the holding or renormalize weights. Existing failed-quote fallback
  to the last available workbook price remains unchanged.
- DRAM appears under All (and Ex-China), is watchlist/chart compatible, and
  has no public deep dive. It is an ETF, not classified as an individual
  Chokepoint/Bottleneck stock. Its hover explanation identifies the custom
  forecast and exclusions (fees, FX, tracking and future rebalancing).
  Clicking the DRAM symbol opens a native dialog with the ETF explanation,
  weights read from the same `_synthetic.holdings` used by calculations,
  and the forecast methodology. It supports mobile, Escape, backdrop/close,
  keyboard focus and English/Chinese; it is not a published deep-dive file.
- Checks: `python -m unittest discover -s tests -p 'test_synthetic*.py'`
  and `node --test tests/synthetic-portfolios.test.js`.

## Public PDF stock artifacts (updated October 13, 2026)

- CURRENT POLICY: all stocks in the website roster that have a matching PDF
  may publish that PDF. The owner expanded the former SIVE-only restriction
  on October 13. ALL Markdown, master Excel and general frameworks remain
  private. No Markdown fallback or automatic source-folder publication.
- scripts/sync_deep_dives.py matches root-level Artifacts PDFs to data.js
  tickers, including company-first filenames, versioned names, the SKHY
  wrapper and exchange aliases. Newest matching PDF wins, with deterministic
  tie-breaking. Copy public-ready originals unchanged. For reviewed public
  editions, retain the last approved PDF and verify its version on each sync.
  Only the separate review process can replace a public edition. Always
  preserve the original research files.
- deep-dives/index.json maps tickers to {format, version, updated}, using a content hash
  for cache busting. Report links accept PDF entries only; old Markdown
  manifests cannot restore private reports. Stock table data is NOT filtered.
  updated records source-file modification time; the reader labels it Report
  saved in America/Toronto, not as an analysis/research-review date.
- report-reader.js lazily loads pinned Mozilla PDF.js and opens a full-screen
  research reading screen, not the browser's embedded PDF viewer. Original
  pages, tables/charts, selectable text and source links are preserved.
  Pages render as visitors scroll; offscreen canvases are released. Fit/zoom,
  page progress, previous/next reports, Back to list and Escape are supported.
  Keyboard focus returns to the opener; a failed load offers the original report.
  Closing or switching reports/charts cancels old work so it cannot reopen a modal.
  Safari compatibility: pass page.streamTextContent() directly to TextLayer;
  avoid page.getTextContent(), whose async stream iteration fails in some
  iPhone Safari releases. Text/link overlay failures must preserve the rendered
  canvas. A canvas failure offers Retry and the versioned original PDF/page.
- Public reports have stable reader links such as `/?report=SIVE.ST`.
  The reader's Copy link button shares the social-preview URL (with manual-copy fallback).
  Share opens a dialog with X first, Facebook, WhatsApp, LinkedIn, Telegram,
  email and the native device share menu where supported. Visitors complete
  sharing themselves; no social SDK, credentials or automatic posting.
  Links resolve only PDF entries in the current public manifest, independently
  of visitor filters. Replacing a PDF preserves its link; removing it makes the
  link unavailable. Browser Back/Forward and existing news hash links still work.
  Share and Copy now use `/r/SIVE.ST/`, a static crawler-readable page with
  report-specific Open Graph and X summary-card metadata and a square cover
  image. It opens the existing reader at `/?report=SIVE.ST`; old query links
  still work. `scripts/report_social_previews.py` generates these pages from
  the public PDF manifest and data.js during `sync_deep_dives.py`. Commit the
  resulting `r/` files with report changes. Images use the public PDF first
  page when pdftoppm is available and a company-labeled fallback otherwise.
  On removal, delete only generated preview pages; never expose private sources.
  This routing feature never authorizes publishing extra source artifacts.
  Share/Copy link belong at the top right of the title bar, alongside the
  page/zoom controls, never in a side rail. Phones wrap the header compactly;
  the paper always retains the full available screen width.
- The sync script removes public Markdown and PDFs no longer selected from
  deep-dives/. Local Artifacts originals are never deleted or edited. Routine
  morning refreshes preserve this PDF-only policy and the reading screen.
- Removing current files does not purge earlier public GitHub history, old
  deployments or downloaded copies. Do not claim retroactive secrecy or
  rewrite history without separate authorization.
- Tests: python -m unittest discover -s tests -p 'test_sync_deep_dives.py'.
- Report links: `node --test tests/report-links.test.cjs`; browser flow:
  `node tests/report-links.browser.cjs` (PLAYWRIGHT_MODULE may point to the
  bundled runtime). Covers sharing, history, mobile and unavailable links.
- Safari rendering regression: `node tests/report-safari.browser.cjs` checks
  WebKit with missing stream async iteration, optional overlay failures and
  canvas failure/recovery. This is browser-engine testing, not a physical iPhone.

## Portfolio Simulator (removed)

- Removed at the owner's request. Do not restore the button, dialog, simulator
  assets or automatic FX requests during routine website updates.
- Saved visitor simulator settings are left untouched in browser storage.
  The stock table, watchlist, DRAM ETF model and live-price feed remain active.
- Prior simulator code and tests can be recovered from Git history if requested.

## News bulletin order

- Show newest posts first, using each bulletin's first `<time datetime>` in
  `.news-timestamps`. Later correction timestamps do not change post order.
- Keep the HTML in the same newest-first order. The carousel also sorts by
  post timestamp on startup so future bulletins follow this rule automatically.
- The prior NAND/memory-first override is revoked. No topic is pinned.
- Start minimized on every page load with a continuous, clickable headline strip.
  On desktop, keep the newest-first headline row at 42px/s and the monthly
  rescore row underneath at 36px/s. On phones, hide both scrolling rows
  in portrait and landscape. Keep News, Updates and article links accessible.
  Both desktop rows share pause,
  the Starred filter and reduced-motion manual scrolling.
  Each minimized entry shows the company, its signed nonzero target or Base revision,
  and one short sentence explaining the main driver. Keep the supplied percentage
  precision, bound and color. For each new revision, supply a `brief` in
  `news-headlines.js` using the dated bulletin or its published research report.
  Some financial news headlines cover a different development from the model driver.
  Check the model explanation before writing the sentence. Keep scenario language.
  Supply the quarter and verified previous and revised targets in listing units
  in `metric` and `levels` for the expanded summary. Use only documented figures
  on a comparable share basis. A rounded percentage cannot establish a prior price.
  Keep all public article copy and dates intact. Verify with
  `node --test tests/news-headlines.test.cjs` before publishing new headline entries.
- The 简体中文 edition includes the news strip and full article text. After a public
  bulletin or its headline changes, update the corresponding public strings in
  `news-zh.json`. Run `python scripts/translate_public_news.py` to check coverage
  and percentages. The optional `--update` drafts missing translations from the
  public website. Review estimates, dates, currency units, directions and scenario
  conditions before publishing. Include updated translations in the same release.
  Chinese uses red for increases and green for decreases. All display translations
  live on the website. Research PDFs retain their original text.
  The Starred toggle uses the existing symbol watchlist and saves its own
  preference. The strip and expanded navigation follow that filter. Shared
  article permalinks still open directly. Associate new headline entries with
  canonical symbols. Retain historical article bodies and receipt hashes.
  No visible section title: keep the accessible region name, not a heading
  that takes space away from the ticker.
  Clicking a headline opens that exact bulletin and stops automatic motion.
  Expanded bulletins stay still; arrows and swiping provide manual navigation.
  Minimizing resumes scrolling. Keep the pause control and reduced-motion support
  (a manually scrollable headline strip), English/Chinese headlines, and fixed-height
  expanded news slot. Headlines are derived from the dated articles, not copied text.

## Working style / preferences (learned over many sessions)

- The owner says "update the website" ~daily; just run the pipeline and report
  moves. Don't ask for confirmation on the routine regen.
- Commit + push without asking for the regen flow; they expect it.
- Be honest about Netlify credit cost — call out the ~15 credits per main push.
- They value tight, scannable summaries over prose.
- When they request a feature, ship it and report; they iterate fast and will
  correct. Several features were added then tuned over 2-3 messages.
- They review on an **iPhone** often — mobile layout matters; test mentally
  against ~430px width.
- The All/Chokepoint/Bottleneck position filter and its descriptions were
  removed October 5, 2026. Ignore/clear old saved position selections; do not
  restore the buttons, filtering or descriptions during routine refreshes.
- LF→CRLF git warnings on .md files are normal/harmless on Windows; ignore.

---

## Company profiles and research history

When adding a listing, add one short business description in English and Simplified Chinese to `company-descriptions.js`. Cards and company overviews share these descriptions. The comparison uses the same active targets, listing currencies, prices and visitor Base settings as the company view.

`update_data.py` records changes to published quarterly forecasts, original Base scores and synthetic holdings in `model-snapshots.js`. Include this file with changed data on publication. The initial history uses dated public portfolio revisions. A first snapshot establishes a baseline. Research bulletin entries retain their own quarter, units and dates. The starred update count uses article IDs saved in the visitor’s browser.

### Monthly rescores

Show up to 20 net percentage changes in the active quarter's published
model targets over the trailing 30 days, sorted by absolute percentage change
from largest to smallest. Keep each sign and direction color. Highlight
ranks 1 through 10. Filter by starred companies
before ranking when Starred is selected. Hide the row if no changes qualify.
The old standalone ranking and Stocks added panels are retired. Preserve
the stock roster and listing order when regenerating model history.

Selecting a symbol opens the monthly dialog with that company's target
levels and latest reason expanded. Match the latest change's ticker and
direction to a bulletin within an hour. A verified modelNotes entry in
news-headlines.js may use snapshotAt for a retrospective explanation.

Use a positive starting target and the same quarter, listing currency
and share basis throughout each comparison. A quarterBaseline entry can
include priorTargets as pairs of publication timestamp and target for
that same quarter from dated public data.js releases. Use those only
for ranking. Preserve the original snapshot dates, model history and
subscriber feed. A quarter switch alone never counts as a revision.

## NEW MACHINE SETUP

1. `git clone https://github.com/TalentedTom/1amInvesting.git`
2. Restore the **`Artifacts/`** folder (xlsx + deep-dive .md sources) from the
   cloud directory, placed as a **sibling of the repo** (i.e.
   `…/Artifacts/` next to `…/portfolio-viewer/`). Or set `PORTFOLIO_XLSX` to the
   xlsx's absolute path.
3. `pip install -r requirements-local.txt`
4. Test the pipeline: `python update_data.py` (should resolve the xlsx and score
   ~50 positions with no error).
5. Git auth: the new machine needs push access to the repo (GitHub login / PAT).
6. External services that are NOT in git (already configured, just confirm they
   still point at the repo): **Netlify** (auto-deploys `main`), **cron-job.org**
   (hits the workflow_dispatch endpoint above — needs a GitHub PAT with
   `actions:write`). These live in those accounts, not the codebase.

Paths in this repo are now portable (no hardcoded usernames). The only
machine-specific input is the `Artifacts/` location, handled by step 2/`$PORTFOLIO_XLSX`.

## Featured comparisons and AI traffic

The production build runs `scripts/build-comparisons.cjs` after the account build.
Regenerate the public library and catalog through the existing research workflow.
When adding coverage, check for a matching business in `similar-stocks.js` or
`sp500-industries.js`. Keep both English and Mandarin labels for any new group.
The next deployment automatically pairs public reports within each group and
keeps the original curated pairs. Reports without a match stay selectable in
the custom comparison tool. Review new unmatched symbols in the build log.

Netlify generates the bilingual pages, directories, company and sector links,
per-pair data.json, expanded catalog and comparison-sitemap.xml from the clean
checkout. Keep these build outputs out of routine source commits. The dated
snapshots use the published quote and relative strength feeds when available.
The browser refreshes those readings. For a local test with disposable inputs,
run `node --test tests/comparisons.test.cjs tests/traffic.test.mjs`.
The private AI traffic dashboard counts requests automatically. Actual Bing
page citations come from the owner's latest imported AI Performance Pages CSV
and retain their own date range. Keep these reports outside the public tree.
