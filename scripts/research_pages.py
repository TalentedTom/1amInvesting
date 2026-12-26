"""Static research pages use only the public manifest, summaries and published bulletins."""
from datetime import date, datetime, timedelta
from html import escape as e
import json
import math
from pathlib import Path
import re
from urllib.parse import quote
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/Toronto")
URL = "https://www.1aminvesting.com"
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


def page(path, zh, title, description, body, image="/assets/og-card.png", version=None):
    lang = "zh-CN" if zh else "en"
    canonical = URL + bilingual(path, zh)
    switch = bilingual(path, not zh)
    jump = "/?lang=" + lang
    meta = f'<meta name="report-version" content="{e(version)}">' if version else ""
    kind = "article" if version else "website"
    size = ('<meta property="og:image:width" content="600"><meta property="og:image:height" content="600">'
            if version else "")
    return f'''<!doctype html>
<html lang="{lang}"><head>
<meta charset="utf-8">
{MARK}
{meta}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
<link rel="canonical" href="{e(canonical)}">
{paths(path, zh)}<meta property="og:type" content="{kind}">
<meta property="og:site_name" content="1amInvesting">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:url" content="{e(canonical)}">
<meta property="og:image" content="{URL}{e(image)}">
{size}
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="{e(title)}">
<meta name="twitter:description" content="{e(description)}">
<meta name="twitter:image" content="{URL}{e(image)}">
<link rel="icon" href="/assets/favicon.png">
<script>try{{document.documentElement.classList.toggle("dark",localStorage.getItem("theme")==="dark")}}catch(_){{}}</script>
<link rel="stylesheet" href="/research.css">
</head><body><header><a class="brand" href="{jump}"><img class="day" src="/assets/wordmark-light.svg" alt="1am Investing"><img class="night" src="/assets/wordmark-dark.svg" alt="1am Investing"></a>
<nav><a href="{bilingual('/research/', zh)}">{"研究库" if zh else "Research"}</a><a href="{bilingual('/weekly/', zh)}">{"本周变化" if zh else "Weekly"}</a><a hreflang="{'en' if zh else 'zh-CN'}" href="{switch}">{"EN" if zh else "中文"}</a></nav></header>
<main>{body}</main><footer><a href="{jump}">{"查看全部股票" if zh else "Explore stocks"} ↗</a>
<span>{"估值取决于模型假设，实际结果可能存在重大差异。" if zh else "Estimates depend on model assumptions. Actual results may differ materially."}</span></footer>
</body></html>
'''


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
                            key=key, brief=brief, zh=catalog.get(' '.join(brief.split())),
                            weight=float(n[2]), positive=n[1]=="+"))
    return sorted(out,key=lambda x:x["stamp"],reverse=True)


def money(value):
    if isinstance(value, bool) or not isinstance(value, (int,float)) or not math.isfinite(value):
        return "—"
    return f"{value:,.{4 if 0 < abs(value) < 1 else 2}f}".rstrip("0").rstrip(".")


def quarter(q, zh):
    return q[3:]+" 年第"+q[1]+"季度" if zh else q


def event(row, zh):
    text = row["zh"] if zh else row["brief"]
    metric = row['metric']
    if zh:
        m = re.search(r"Q([1-4])[ ’'/-]*(?:20)?(\d\d)",metric)
        metric = (f"20{m[2]} 年第{m[1]}季度" if m else "")+"模型目标价调整"
    tone = "gain" if row["positive"] else "loss"
    lang = "zh-CN" if zh else "en"
    return (f'<a class="story" href="/?lang={lang}#{e(row["key"])}">'
            f'<span class="meta">{row["day"]} · {e(metric)}</span>'
            f'<strong class="{tone}">{e(row["change"])}</strong>'
            f'<span>{e(text or row["brief"])} ↗</span></a>')


class Library:
    def __init__(self, repo, manifest, rows):
        self.repo, self.manifest, self.rows = repo, manifest, rows
        self.descriptions = js(repo,"company-descriptions")
        self.snap = js(repo,"model-snapshots")
        index = js(repo,"sp500-data")
        self.standalone = index.get("results",{})
        self.quarters = index.get("quarters",[])
        self.industry = {t:[en,zh] for en,zh,keys in js(repo,"sp500-industries",[]) for t in keys.split()}
        self.news = headlines(repo)
        self.latest = {}
        for item in self.news:
            self.latest.setdefault(item["ticker"],item)
        self.listing = {}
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
            currency = "USD"
            q = self.quarters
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
        intro = f'''<section class="hero"><div><div class="meta"><b>{e(ticker)}</b>{' · '+e(industry) if industry else ''}</div>
<h1>{e(company)}</h1><p class="dek">{e(summary)}</p><p class="meta">{date_tag}</p>
<div class="buttons"><a class="primary" href="{target}">{pick("Read full report","阅读完整报告")} ↗</a>
<a href="/deep-dives/{quote(ticker)}.pdf?v={version}">{pick("Open PDF","查看 PDF")}</a></div></div>
<a href="{target}" class="cover"><img alt="{e(company)} {pick('report cover','报告封面')}" src="{image}" width="600" height="600"></a></section>'''
        latest = self.latest.get(ticker)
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
        if case_versions.get(ticker) == version:
            notes += '<section><h2>'+pick("What to watch","关注重点")+'</h2><p>'+e(cases[ticker][zh])+'</p></section>'
        chart = ""
        points = [(k,v) for k,v in sorted(targets.items(),key=lambda pair:pair[0][3:]+pair[0][1])
                  if money(v)!="—"]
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
                        risk += pick(" The highest target depends on improvements persisting through the last forecast quarter."," 最高目标价取决于改善趋势能否延续至预测期末。")
                    else:
                        risk += pick(" The choice of forecast quarter affects the valuation."," 预测季度的选择会影响估值。")
                    chart += f'<h3>{pick("Timing risk","估值时点风险")}</h3><p>{e(risk)}</p>'
            chart += '</section>'
        elif not notes:
            notes = '<section><h2>'+pick('Research notes','研究要点')+'</h2><p>'+pick("See the full report for the assumptions, evidence and risks behind the analysis.","完整报告列出了分析所依据的假设、证据和风险。")+'</p></section>'
        links = self.related(ticker,zh)
        return page(path,zh,title,f"{company} ({ticker}) · {summary}",intro+notes+chart+links,image,version)

    def related(self,t,zh):
        peers = [k for k in sorted(self.manifest) if k!=t and t in self.industry and self.industry.get(k)==self.industry[t]]
        links = "".join(f'<a href="{bilingual("/r/"+k+"/",zh)}">{e(k)}</a>' for k in peers[:6])
        if not links: return ""
        return '<section><h2>'+("同行研究" if zh else "Industry peers")+'</h2><div class="buttons">'+links+'</div></section>'

    def finish(self):
        for zh in (False, True):
            pick = lambda en,cn: cn if zh else en
            desc = pick("Find a stock by company name or ticker, then explore its model targets and original research.",
                        "按公司名称或股票代码查找研究报告，查看模型目标价与完整分析。")
            items = []
            for t in sorted(self.manifest):
                label = self.listing[t,zh]
                items.append(f'<a href="{bilingual("/r/"+t+"/",zh)}" data-alias="{e(self.listing[t,False])}"><b>{e(t)}</b><span>{e(label)}</span></a>')
            heading = pick("Company research","公司研究")
            content = f'''<div class="meta">1amInvesting · {len(items)} {pick("reports","份报告")}</div>
<h1>{heading}</h1><p class="dek">{desc}</p>
<input type="search" id="filter" aria-label="{pick('Search reports','搜索报告')}" placeholder="{pick('Company or ticker','公司名称或股票代码')}">
<p id="matches" class="meta" aria-live="polite"></p>
<div class="directory">{"".join(items)}</div>
<script>
const search=document.getElementById('filter'),links=document.querySelectorAll('.directory a');
search.oninput=()=>{{
 let count=0;
 for(const a of links){{
  a.hidden=!(a.textContent+' '+a.dataset.alias).toLowerCase().includes(search.value.toLowerCase().trim());
  if(!a.hidden)count++;
 }}
 document.getElementById('matches').textContent=count+' / '+links.length;
}};
// Apply a query entered while the directory was streaming or restored on navigation.
if(search.value) search.oninput();
window.addEventListener('pageshow',()=>search.oninput());
</script>'''
            put(self.repo/bilingual("research/",zh)/"index.html",page("/research/",zh,heading+" | 1amInvesting",desc,content))
            self.roundup(zh)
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
        desc = pick("The five largest individual model target revisions by absolute percentage, limited to one per stock. Each percentage measures a change to our model target.",
                    "按模型目标价单次调整幅度的绝对值选出前五名，每只股票只列一次。百分比为目标价调整幅度。")
        content = f'<h1>{heading}</h1>'
        if end:
            friday = end+timedelta(days=(4-end.weekday())%7)
            start = friday-timedelta(days=6)
            window=[x for x in self.news if start<=x["day"]<=friday]
            top={}
            for x in sorted(window,key=lambda x:-x["weight"]):
                top.setdefault(x["ticker"],x)
            content = f'<div class="meta">{start} – {friday} · {pick("Toronto","多伦多")}</div>'+content+f'<p>{desc}</p>'
            for t,x in list(top.items())[:5]:
                title=e(t)
                if t in self.manifest:
                    title=f'<a href="{bilingual("/r/"+t+"/",zh)}">{e(t)} · {e(self.listing[t,zh])}</a>'
                content += f'<section><h2>{title}</h2>{event(x,zh)}</section>'
        else:
            content += '<p>'+pick("No completed week of published revisions yet.","暂无完整一周的公开调整记录。")+'</p>'
        put(self.repo/bilingual("weekly/",zh)/"index.html",page("/weekly/",zh,heading+" | 1amInvesting",desc,content))
