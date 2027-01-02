"""Static research pages use only the public manifest, summaries and published bulletins."""
from datetime import date, datetime, timedelta
from html import escape as e
import json
import math
from pathlib import Path
import re
from urllib.parse import quote
from zoneinfo import ZoneInfo

from research_discovery import URL, Discovery, head_links, revision
from score import DISPLAY_QUARTERS, TARGET_COLS

FOCUS = TARGET_COLS[0]

ET = ZoneInfo("America/Toronto")
MARK = "<!-- Generated report share page. -->"


def js(repo, name, default=None):
    file = repo / (name + ".js")
    if not file.exists():
        return {} if default is None else default
    return json.JSONDecoder().raw_decode(file.read_text("utf8").partition("=")[2].strip())[0]


def put(file, content):
    file.parent.mkdir(exist_ok=True, parents=True)
    if not file.exists() or file.read_text("utf8") != content:
        file.write_text(content, encoding="utf8", newline="\n")


def local_day(iso):
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(ET).date()


def bilingual(path, zh):
    # Netlify redirects directory URLs to lowercase. Asset filenames keep ticker case.
    return path.lower() + ("zh/" if zh else "")


def paths(path, zh):
    return "".join(f'<link rel="alternate" hreflang="{code}" href="{URL}{path.lower()}{suffix}">\n'
                   for code, suffix in (("en", ""), ("zh-CN", "zh/"), ("x-default", "")))


def site_icons(repo):
    """Extract the homepage icons once for the whole set of research pages."""
    home = repo / "index.html"
    markup = home.read_text("utf8") if home.exists() else ""
    pattern = r'<button [^>]*data-(portfolio-view|lang|theme)="([^"]+)"[^>]*>\s*(<svg\b.*?</svg>)'
    return {(key, value): re.sub(r'>\s+<', '><', svg)
            for key, value, svg in re.findall(pattern, markup, re.S)}


def hub(icons, path, zh, body):
    """Share dashboard navigation across the directory, weekly roundup and reports."""
    lang = "zh-CN" if zh else "en"
    pick = lambda en, cn: cn if zh else en

    def icon(key, value):
        return icons.get((key, value), "")

    views = [
        ("heatmap", "heatmap=1", "Heat Map", "热力图", "Map", "热力图"),
        ("sp500", "sp500=1", "S&P 500", "标普500", "S&P 500", "标普500"),
        ("market", "market=", "Daily Trade Ideas", "每日交易思路", "Ideas", "交易思路"),
        ("strength", "rs=", "Relative Strength", "相对强度", "Strength", "相对强度"),
        ("cards", "view=cards", "Card View", "卡片视图", "Cards", "卡片"),
        ("table", "view=table", "Table View", "表格视图", "Table", "表格"),
    ]
    tabs = ""
    for key, query, en, cn, short, compact in views:
        label = e(pick(en, cn))
        tabs += (f'<a class="{key}" href="/?{query}&amp;lang={lang}" aria-label="{label}">'
                 f'{icon("portfolio-view",key)}<span>{label}</span>'
                 f'<span class="compact">{e(pick(short,compact))}</span></a>')
    flags = ""
    for code, name in (("en","English"), ("zh-CN","中文")):
        current = ' aria-current="page"' if code == lang else ''
        flags += (f'<a class="lang-btn flag-btn" hreflang="{code}" lang="{code}"{current} '
                  f'href="{bilingual(path,code=="zh-CN")}" aria-label="{name}" title="{name}">'
                  f'{icon("lang",code) or name}</a>')
    themes = ""
    for mode, name in (("dark",pick("Dark mode","深色模式")), ("light",pick("Light mode","浅色模式"))):
        themes += (f'<button class="lang-btn theme-btn" type="button" data-theme="{mode}" '
                   f'aria-label="{name}" title="{name}">{icon("theme",mode) or name}</button>')
    search = pick("Search reports by company or ticker","按公司名称或股票代码搜索报告")
    directory = bilingual("/research/",zh)
    weekly = bilingual("/weekly/",zh)
    library = path == "/research/"
    profile_style = ""
    sectors = bilingual("/research/sectors/",zh)
    compare = bilingual("/research/compare/",zh)
    if path.startswith("/r/"):
        compare += "?a="+path.split("/")[2]
    shortcuts = f'<a href="{sectors}">{pick("Sectors","行业研究")}</a><a href="{compare}">{pick("Compare","股票对比")}</a>'
    if path.startswith("/research/") and not library:
        section = "explore"
        heading = f'<nav class="report-trail" aria-label="{pick("Research","研究")}"><a href="{directory}">← {pick("Library","研究库")}</a>{shortcuts}<a href="{weekly}">{pick("Weekly","每周回顾")}</a></nav>'
        if path.startswith("/research/compare/"):
            profile_style = ('<script src="/relative-strength.js" defer></script>'
                             '<script src="/market-caps.js" defer></script>'
                             '<script src="/research-compare.js" defer></script>')
    elif path.startswith("/r/"):
        section = "profile"
        profile_style = '<link rel="stylesheet" href="/research.css">\n'
        heading = f"""<nav class="report-trail" aria-label="{pick("Research","研究")}">
<a href="{directory}">← {pick("Library","研究库")}</a>{shortcuts}
<a href="{weekly}">{pick("Weekly","每周回顾")} →</a></nav>"""
    else:
        section = "reports" if library else "roundup"
        other = pick("What changed this week","本周估值变化") if library else pick("Research library","公司研究")
        heading = f"""<div class="hub-heading"><h1>{pick("Research library","公司研究") if library else pick("What changed this week","本周估值变化")}</h1>
<div class="browse-links">{shortcuts}<a href="{weekly if library else directory}">{other} <span aria-hidden="true">→</span></a></div></div>"""
    return f"""<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=Outfit:wght@500;600;700&amp;display=swap">
<link rel="stylesheet" href="/styles.css">
<link rel="stylesheet" href="/research-hub.css">
<link rel="stylesheet" href="/research-explore.css">
{profile_style}<script src="/research-hub.js" defer></script>
</head><body class="light-mode">
<script>try{{if(localStorage.getItem("theme")==="dark")document.body.classList.remove("light-mode")}}catch(_){{}}</script>
<div class="hub">
<div class="hub-top">
<header>
<a class="brand" href="/?lang={lang}"><img class="wordmark-light" src="/assets/wordmark-light.svg" alt="1am Investing"><img class="wordmark-dark" src="/assets/wordmark-dark.svg" alt="1am Investing"></a>
<form role="search" action="{directory}" method="get">
<button class="find" type="submit" aria-label="{pick("Search reports","搜索报告")}"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15.5 15.5 5 5"/></svg></button>
<input id="filter" type="search" name="q" aria-label="{search}" placeholder="{search}" aria-keyshortcuts="Control+k Meta+k" autocomplete="off" autocapitalize="off" enterkeyhint="search">
<kbd aria-hidden="true">Ctrl K</kbd>
</form>
<div class="preferences"><div class="lang-selector">{flags}</div><div class="lang-selector theme-selector">{themes}</div></div>
</header>
<nav aria-label="{pick("Explore companies","浏览公司")}"><span>{pick("Explore companies","浏览公司")}</span><div class="hub-views">{tabs}</div></nav>
</div>
<main class="{section}">
{heading}
{body}</main>
<footer><a href="/?lang={lang}">← {pick("Explore companies","浏览公司")}</a>
<span>{pick("Estimates depend on model assumptions. Actual results may differ materially.","估值取决于模型假设，实际结果可能存在重大差异。")}</span></footer>
</div></body></html>
"""


def page(path, zh, title, description, body, image="/assets/og-card.png", version=None, *, icons, report=None, members=None, comparison=False):
    lang = "zh-CN" if zh else "en"
    canonical = URL + bilingual(path, zh)
    meta = f'<meta name="report-version" content="{e(version)}">' if version else ""
    kind = "article" if version else "website"
    size = ('<meta property="og:image:width" content="600"><meta property="og:image:height" content="600">'
            if version else "")
    wide = "/graphic.png?v=" in image
    if wide:
        size = ('<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
                f'<meta property="og:image:alt" content="{e(title)}"><meta name="twitter:image:alt" content="{e(title)}">')
    head = f'''<!doctype html>
<html lang="{lang}"><head>
<meta charset="utf-8">
{MARK}
{meta}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
<link rel="canonical" href="{e(canonical)}">
{paths(path, zh)}{head_links(canonical, zh, title, description, image, report, members, comparison)}<meta property="og:type" content="{kind}">
<meta property="og:site_name" content="1amInvesting">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:url" content="{e(canonical)}">
<meta property="og:image" content="{URL}{e(image)}">
{size}
<meta name="twitter:card" content="{'summary_large_image' if wide else 'summary'}">
<meta name="twitter:title" content="{e(title)}">
<meta name="twitter:description" content="{e(description)}">
<meta name="twitter:image" content="{URL}{e(image)}">
<link rel="icon" href="/assets/favicon.png">
'''
    return head + hub(icons, path, zh, body)


def headlines(repo):
    """Only signed model revisions with an existing, publicly linked article."""
    file = repo / "news-headlines.js"
    if not file.exists():
        return []
    home = (repo / "index.html").read_text("utf8")
    posted = dict(re.findall(r'<article\b[^>]*\bid="([\w-]+)"[^>]*data-news-slide[^>]*>\s*<header\b[^>]*>.*?<time datetime="([^"]+)"', home))
    catalog = json.loads((repo / "news-zh.json").read_bytes())
    out = []
    # New research table entries are JSON. Never evaluate incoming text or scripts.
    for line in file.read_text("utf8").splitlines():
        match = re.match(r'\s*"([\w-]+)"\s*:\s*(\{"en":\[.*\]\}),?\s*$', line)
        if not match or match[1] not in posted:
            continue
        key = match[1]
        day = local_day(posted[key])
        for item in json.loads(match[2])["en"]:
            ticker = item.get("ticker", "")
            change = item.get("change","")
            brief = item.get("brief","").strip()
            n = re.fullmatch(r"(?:≈|~|about |less than |<)?([+−-])(\d+(?:\.\d+)?)%",change,re.I)
            if not n or not brief or not re.fullmatch(r"[A-Z0-9.-]+",ticker) or not float(n[2]):
                continue
            metric = item.get("metric","")
            if not re.search(r'model target|ceiling|valuation|price target',metric,re.I):
                continue
            out.append(dict(day=day, stamp=posted[key], ticker=ticker, change=change, metric=metric,
                            key=key, metric_zh=metric_zh(metric), brief=brief, zh=catalog.get(' '.join(brief.split())),
                            weight=float(n[2]), positive=n[1]=="+"))
    return sorted(out,key=lambda x:x["stamp"],reverse=True)


def money(value):
    if isinstance(value, bool) or not isinstance(value, (int,float)) or not math.isfinite(value):
        return "—"
    return f"{value:,.{4 if 0 < abs(value) < 1 else 2}f}".rstrip("0").rstrip(".")


def quarter(q, zh):
    return q[3:]+" 年第"+q[1]+"季度" if zh else q


def metric_zh(metric):
    m = re.search(r"Q([1-4])[ ’'/-]*(?:20)?(\d\d)",metric)
    return (f"20{m[2]} 年第{m[1]}季度" if m else "")+"模型目标价调整"


def event(row, zh):
    text = row["zh"] if zh else row["brief"]
    metric = row['metric_zh'] if zh else row['metric']
    tone = "gain" if row["positive"] else "loss"
    lang = "zh-CN" if zh else "en"
    return (f'<a class="story" href="/?lang={lang}#{e(row["key"])}">'
            f'<span class="meta">{row["day"]} · {e(metric)}</span>'
            f'<strong class="{tone}">{e(row["change"])}</strong>'
            f'<span>{e(text or row["brief"])} ↗</span></a>')


def share_panel(zh, image, label, action=None):
    pick = lambda en,cn: cn if zh else en
    download = (f'<a class="save-chart" href="{e(image)}" download="{e(label)}.png">'
                f'{pick("Save image","保存图片")}</a>') if image else ""
    preview = (f'<img src="{e(image)}" width="1200" height="630" alt="{e(label)}" loading="lazy">') if image else ""
    return f'''<details class="share-box">
<summary><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 16V3m-5 5 5-5 5 5M5 12H3v9h18v-9h-2"/></svg>{action or pick("Share","分享")}</summary>
<div class="share-content">{preview}<div class="share-options">
<button type="button" data-native hidden>{pick("Share via…","系统分享…")}</button>
<button type="button" data-copy>{pick("Copy link","复制链接")}</button>
{download}<a data-social="x" target="_blank" rel="noopener noreferrer">X</a>
<a data-social="linkedin" target="_blank" rel="noopener noreferrer">LinkedIn</a>
<a data-social="email">{pick("Email","电子邮件")}</a></div>
<span role="status"></span><input readonly hidden aria-label="{pick("Page link","页面链接")}"></div></details>'''


def company_chart(repo, ticker, zh, company, summary, currency, points, date, model_date):
    from research_graphics import render
    if not currency:
        points = []
    series = [(q[3:]+"年Q"+q[1] if zh else q, n, money(n), q == FOCUS)
              for q, n in points]
    if not series and not summary:
        return ""
    label = ("季度估值" if zh else "Quarterly valuation") if series else ("公司研究" if zh else "Company research")
    date_title = ("模型日期" if zh else "Model date") if model_date else ("报告文件更新" if zh else "Report file updated")
    stamp = date_title+"  "+date if date else ""
    file = f"r/{ticker}/"+("zh/" if zh else "")+"graphic.png"
    sig = render(repo/file,zh,"company",label,stamp,ticker,company,summary if not series else "",currency,series)
    return f"/{file}?v={sig}"


def weekly_chart(repo, zh, chosen, start, end):
    from research_graphics import render
    groups = []
    for sign in (True,False):
        entries = []
        for x in chosen:
            if x["positive"] != sign:
                continue
            metric = x["metric"]
            q = re.search(r"Q([1-4])[ ’'/-]*(?:20)?(\d\d)",metric)
            if not q or "target" not in metric.lower():
                continue
            when = f"20{q[2]}年Q{q[1]}" if zh else f"Q{q[1]} 20{q[2]}"
            change = x["change"]
            if zh:
                change = change.replace("about ", "约").replace("less than ", "低于")
            entries.append((x["ticker"],when,change))
        groups.append(entries[:3])
    if not any(groups):
        return ""
    label = "本周模型目标价调整" if zh else "Weekly model target revisions"
    file = bilingual("weekly/",zh)+"graphic.png"
    sig = render(repo/file,zh,"week",label,f"{start} – {end} ET",groups)
    return f"/{file}?v={sig}"


class Library:
    def __init__(self, repo, manifest, rows):
        self.repo, self.manifest, self.rows = repo, manifest, rows
        self.icons = site_icons(repo)
        self.discovery = Discovery()
        self.descriptions = js(repo,"company-descriptions")
        self.snap = js(repo,"model-snapshots")
        index = js(repo,"sp500-data")
        self.standalone = index.get("results",{})
        self.quarters = index.get("quarters",[])
        global_data = js(repo, "global-data")
        self.global_quarters = {}
        for ticker, result in global_data.get("results", {}).items():
            if result["date"] >= self.standalone.get(ticker, {}).get("date", ""):
                self.standalone[ticker] = result
                self.global_quarters[ticker] = global_data["quarters"]
        self.industry = {t:[en,zh] for en,zh,keys in js(repo,"sp500-industries",[]) for t in keys.split()}
        # Use the separate Nasdaq roster only for its own published reports.
        ndx = js(repo, "nasdaq100-data")
        self.extra_sectors = {}
        for ticker, (_, sector, en, zh) in ndx.get("extra", {}).items():
            if ticker in manifest and ticker in ndx["caps"] and ticker in self.standalone:
                self.industry.setdefault(ticker, [en, zh])
                self.extra_sectors[ticker] = sector
        self.news = headlines(repo)
        self.latest = {}
        for item in self.news:
            self.latest.setdefault(item["ticker"],item)
        self.listing = {}
        self.logos = js(repo,"company-logos")
        from research_explore import Explore
        self.explore = Explore(self,index)
        self.sitemap = {"/", "/research/", "/research/zh/", "/weekly/", "/weekly/zh/"}

    def profile(self, ticker, company, entry, zh):
        pick = lambda en, cn: cn if zh else en
        path = "/r/"+quote(ticker,safe=".-^=")+"/"
        self.sitemap.add(bilingual(path,zh))
        self.listing[ticker,zh] = company
        version = entry["version"]
        row = self.rows[ticker]
        standalone = self.standalone.get(ticker) if "Base" not in row else None
        history = self.snap.get(ticker,[])
        currency = history[-1]["inputs"].get("currency","") if history else ""
        industry = self.industry.get(ticker, ["",""])[zh]
        summary = self.descriptions.get(ticker, ["",""])[zh]
        stamp = None
        if standalone:
            currency = standalone.get("currency", "USD")
            q = standalone.get("quarters") or self.global_quarters.get(ticker, self.quarters)
            targets = dict(zip(q,standalone["targets"],strict=True))
            stamp = standalone["date"]
        else:
            targets = {k:v for k,v in row.items() if re.fullmatch(r"Q[1-4] 20\d\d",k)}
            m = re.search(r"\b(20\d\d-\d\d-\d\d)\b",str(row.get("Artifact Updated","")))
            stamp = m[1] if m else None
        model_date = stamp
        if not stamp and entry.get("updated"):
            stamp = local_day(entry["updated"]).isoformat()
        date_label = (pick("Model date","模型日期") if model_date else pick("Report file updated","报告文件更新"))
        date_tag = f'{date_label} <time>{e(stamp)}</time>' if stamp else ""
        if not summary:
            summary = pick(f"Explore the {company} research report and its assumptions.", f"查看{company}的研究报告和估值假设。")
        title = f"{company}（{ticker}）| 1amInvesting 研究报告" if zh else f"{company} ({ticker}) | 1amInvesting Research"
        target = "/?report="+quote(ticker,safe="")+("&amp;lang=zh-CN" if zh else "&amp;lang=en")
        image = path+"cover.png?v="+version
        history_points = [(k,v) for k,v in sorted(targets.items(),key=lambda pair:pair[0][3:]+pair[0][1])
                  if money(v)!="—"]
        # Keep the machine-readable history intact. Limit the page and its image by calendar.
        points = [(q, v) for q, v in history_points if q in DISPLAY_QUARTERS]
        graphic = company_chart(self.repo,ticker,zh,company,summary,currency,points,stamp,model_date)
        share = share_panel(zh,graphic,ticker+("-zh" if zh else "")+"-research")
        intro = f'''<section class="hero"><div><div class="meta"><b>{e(ticker)}</b>{' · '+e(industry) if industry else ''}</div>
<h1>{e(company)}</h1><p class="dek">{e(summary)}</p><p class="meta">{date_tag}</p>
<div class="buttons"><a class="primary" href="{target}">{pick("Read full report","阅读完整报告")} ↗</a>
<a href="/deep-dives/{quote(ticker)}.pdf?v={version}">{pick("Open PDF","查看 PDF")}</a>{share}</div></div>
<a href="{target}" class="cover"><img alt="{e(company)} {pick('report cover','报告封面')}" src="{image}" width="600" height="600"></a></section>'''
        latest = self.latest.get(ticker)
        # Share the rounded values displayed by the page, including negative targets.
        public_targets = [{"quarter":q, "value":float(money(n).replace(",",""))} for q,n in history_points]
        report = self.discovery.record(ticker,zh,company,summary,version,model_date,
                                       stamp if not model_date else None,currency,public_targets,latest)
        notes = ""
        if latest:
            notes = "<section><h2>"+pick("Latest published revision","最近一次公开调整")+"</h2>"+event(latest,zh)+"</section>"
        cases = {
            "REGN": ("Regeneron has finished repaying Sanofi for earlier development costs. How much of the extra profit from Dupixent will go toward new research and offset lost market share in eye treatments?",
                     "再生元已向赛诺菲还清早期研发费用。达必妥带来的新增利润能在多大程度上支撑新药研发，弥补眼科药物市场份额下滑的影响？"),
            "ABNB": ("More bookings can lift sales while higher costs and taxes absorb the gain. Watch whether growth in bookings improves earnings per share.",
                     "预订量增加能带动营收，但成本和税负上升可能抵消增量利润。需关注每股收益能否随预订量增长。"),
            "HCA": ("Higher reimbursement rates and more complex cases could lift revenue per admission. Staffing costs and changes in insurance coverage could absorb those gains.",
                    "医保支付标准提高、复杂病例增多，有望提升每次住院收入。人力成本上升和保险覆盖范围变化可能抵消这部分增收。"),
            "EQIX": ("Higher prices for data center capacity can lift operating income. Construction spending and dividends could still leave a funding gap.",
                     "数据中心提价有望带动营业利润增长，但建设支出和分红仍可能造成资金缺口。"),
        }
        case_versions = {"REGN":"a2f02ac8addf03e3","ABNB":"a839209cf471a7dc","HCA":"19baf42087973bbe","EQIX":"8a1c4b508d544a1c"}
        if standalone and standalone.get("earningsMultiple") == 8:
            notes += '<section><h2>' + pick("How we value the shares", "估值方法") + '</h2><p>' + pick(
                "Each target uses 8× recurring diluted earnings per share for the quarter shown and the following three quarters. We weight each scenario by its probability. Losses reduce the weighted result. NM marks a scenario with zero or negative earnings.",
                "每个季度的目标价按该季度及随后三个季度的经常性摊薄每股收益合计的 8 倍计算。各情景按概率加权，亏损会拉低加权收益。若某一情景的收益为零或负数，其估值标为 NM。") + '</p></section>'
        if case_versions.get(ticker) == version:
            notes += '<section><h2>'+pick("What to watch","关注重点")+'</h2><p>'+e(cases[ticker][zh])+'</p></section>'
        chart = ""
        if currency and points:
            numbers = [v for _,v in points]
            first, last = points[0], points[-1]
            peak = max((abs(v) for v in numbers),default=0) or 1
            cells = "".join(f'<li><span>{quarter(k,zh)}</span><b>{money(v)}</b><i style="width:{100*abs(v)/peak:.2f}%"></i></li>' for k,v in points)
            unit = pick("per share","每股")
            chart = f'<section><h2>{pick("Quarterly model targets","季度模型目标价")}</h2><p class="meta">{e(currency)} · {unit} · {pick("Published base assumptions","基准情景")}</p><ul class="values">{cells}</ul>'
            if len(points)>1:
                low = min(points,key=lambda x:x[1])
                high = max(points,key=lambda x:x[1])
                if high[1] != low[1]:
                    a,b = quarter(low[0],zh),quarter(high[0],zh)
                    risk = pick(f"Model targets range from {currency} {money(low[1])} in {a} to {currency} {money(high[1])} in {b}.",
                                f"模型目标价最低为{a}的 {money(low[1])} {currency}，最高为{b}的 {money(high[1])} {currency}。")
                    if low[0]==first[0] and high[0]==last[0]:
                        risk += pick(" The highest target depends on improvements persisting through the last quarter shown."," 最高目标价取决于改善趋势能否延续至图示的最后一个季度。")
                    else:
                        risk += pick(" The choice of forecast quarter affects the valuation."," 预测季度的选择会影响估值。")
                    heading = pick("Timing risk","估值时点风险")
                    if ticker=="688010.SH" and model_date=="2026-11-25" and history_points[-1][0]=="Q2 2027":
                        heading = pick("Funding shortfall","资金缺口")
                        risk = pick("The model projects cash below the required reserve in Q2 2028. Each target requires four funded quarters, so values stop at Q2 2027. See page 5 of the report.","模型预计 2028 年第二季度的现金将低于所需储备。每个目标价都要求连续四个季度资金充足，因此仅列示至 2027 年第二季度。详见报告第 5 页。")
                    chart += f'<h3>{heading}</h3><p>{e(risk)}</p>'
            chart += '</section>'
        elif not notes:
            notes = '<section><h2>'+pick('Research notes','研究要点')+'</h2><p>'+pick("See the full report for the assumptions, evidence and risks behind the analysis.","完整报告列出了分析所依据的假设、证据和风险。")+'</p></section>'
        links = self.explore.company(ticker,zh,company,summary,currency,history_points,stamp,model_date,
                                     standalone.get("reference") if standalone else None)
        links += self.related(ticker,zh)
        return page(path,zh,title,f"{company} ({ticker}) · {summary}",intro+notes+chart+links,graphic or image,version,icons=self.icons,report=report)

    def related(self,t,zh):
        peers = [k for k in sorted(self.manifest) if k!=t and t in self.industry and self.industry.get(k)==self.industry[t]]
        links = "".join(f'<a href="{bilingual("/r/"+k+"/",zh)}">{e(k)}</a>' for k in peers[:6])
        if not links: return ""
        return '<section><h2>'+("同行研究" if zh else "Industry peers")+'</h2><div class="buttons">'+links+'</div></section>'

    def logo(self, ticker):
        src = self.logos.get(ticker,{}).get("src","")
        if re.fullmatch(r"assets/company-logos/[A-Za-z0-9_.@+-]+",src) and (self.repo/src).is_file():
            return f'<img class="issuer-logo" src="/{e(src)}" loading="lazy" width="36" height="36" alt="">'
        return f'<span class="issuer-logo mono" aria-hidden="true">{e(ticker[:2])}</span>'

    def finish(self):
        for zh in (False, True):
            pick = lambda en,cn: cn if zh else en
            desc = pick("Find a stock by company name or ticker, then explore its model targets and original research.",
                        "按公司名称或股票代码查找研究报告，查看模型目标价与完整分析。")
            items = []
            members = []
            for t in sorted(self.manifest):
                members.append((t+" · "+self.listing[t,zh],bilingual("/r/"+t+"/",zh)))
                label = self.listing[t,zh]
                items.append(f'<a href="{bilingual("/r/"+t+"/",zh)}" data-alias="{e(self.listing[t,not zh])}">'
                             f'{self.logo(t)}<span class="company"><b>{e(t)}</b><span>{e(label)}</span></span></a>')
            heading = pick("Research library","公司研究")
            count = f'{len(items)} {pick("reports","份报告")}'
            content = f'''<div class="summary"><span id="matches" role="status">{count}</span><span>{e(desc)}</span></div>
<div class="directory">{"".join(items)}</div>
<p id="no-results" hidden>{pick("No reports match. Try another company or ticker.","没有匹配的研究报告，请尝试其他公司名称或股票代码。")}</p>'''
            put(self.repo/bilingual("research/",zh)/"index.html",
                page("/research/",zh,heading+" | 1amInvesting",desc,content,icons=self.icons,members=members))
            self.roundup(zh)
        self.explore.finish()
        self.discovery.finish(self,put)
        urls = sorted(self.sitemap)
        body = "".join(f'<url><loc>{e(URL+u)}</loc></url>\n' for u in urls)
        put(self.repo/"sitemap.xml",'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+body+'</urlset>\n')

    def roundup(self,zh):
        pick = lambda en,cn: cn if zh else en
        today = datetime.now(ET).date()
        # Completed Saturday-Friday publication weeks. No new edition for an empty week.
        latest = today - timedelta(days=(today.weekday()-5)%7+1)
        end = max((x["day"] for x in self.news if x["day"]<=latest),default=None)
        heading = pick("What changed this week","本周估值变化")
        desc = pick("The five largest model target revisions by absolute percentage, one per stock.",
                    "按模型目标价单次调整幅度的绝对值排名，每只股票只列一次。")
        content = ''
        graphic = ''
        members = []
        if end:
            friday = end+timedelta(days=(4-end.weekday())%7)
            start = friday-timedelta(days=6)
            window=[x for x in self.news if start<=x["day"]<=friday]
            top={}
            for x in sorted(window,key=lambda x:-x["weight"]):
                top.setdefault(x["ticker"],x)
            graphic = weekly_chart(self.repo,zh,top.values(),start,friday)
            action = pick("Share weekly graphic","分享本周图表") if graphic else None
            actions = share_panel(zh,graphic,"1am-"+str(friday)+("-zh" if zh else ""),action)
            content = (f'<div class="week-tools">{actions}</div><div class="summary"><span>{start} – {friday} · {pick("Toronto","多伦多")}</span>'
                       f'<span>{desc}</span></div><div class="revisions">')
            featured = list(top.items())[:5]
            self.discovery.week = {
                "period":{"from":start.isoformat(), "through":friday.isoformat(), "timezone":"America/Toronto"},
                "revisions":[revision(row) for _,row in featured]}
            for t,x in featured:
                members.append((t+" "+x["change"],"/?lang="+("zh-CN" if zh else "en")+"#"+x["key"]))
                title=f'{self.logo(t)}<b>{e(t)}</b>'
                if t in self.manifest:
                    title=f'<a href="{bilingual("/r/"+t+"/",zh)}">{self.logo(t)}<span class="company"><b>{e(t)}</b><span>{e(self.listing[t,zh])}</span></span></a>'
                story = event(x,zh).replace(" ↗</span>", "&nbsp;↗</span>")
                content += f'<section><h2>{title}</h2>{story}</section>'
            content += '</div>'
        else:
            content += '<p>'+pick("No completed week of published revisions yet.","暂无完整一周的公开调整记录。")+'</p>'
        put(self.repo/bilingual("weekly/",zh)/"index.html",page("/weekly/",zh,heading+" | 1amInvesting",desc,content,graphic or "/assets/og-card.png",icons=self.icons,members=members))
