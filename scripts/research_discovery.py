"""Machine-readable views of the public, rendered research library.

Use an explicit projection of displayed fields. Never serialize raw portfolio
rows, model inputs, packet files, quote snapshots or live dashboard state.
"""
from datetime import datetime, timezone
from email.utils import format_datetime
from html import escape
import json
from urllib.parse import quote
from xml.etree import ElementTree as ET

URL = "https://www.1aminvesting.com"
ORG = {"@type": "Organization", "@id": URL+"/#publisher", "name": "1amInvesting", "url": URL+"/"}
SITE = {"@type": "WebSite", "@id": URL+"/#site", "name": "1amInvesting", "url": URL+"/"}
CATALOG = "/research/catalog.json"
WEEK = "/weekly/revisions.json"
PROFILE = "1amInvesting.research.v1"
LANGS = ("en", "zh-CN")


def localized(path):
    return {"en": URL+path, "zh-CN": URL+path+"zh/"}


def stock_path(ticker):
    return "/research/stocks/"+quote(ticker.lower(), safe=".-^=")+".json"


def dump(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def head_links(canonical, zh, title, description, image, report=None, members=None, comparison=False):
    """Describe the visible document and provide its public source links."""
    lang = LANGS[zh]
    directory = localized("/research/")[lang]
    feed = directory+"revisions.xml"
    doc = {"@context": "https://schema.org", "@type": "WebPage", "@id": canonical+"#page",
           "url": canonical, "name": title, "description": description, "inLanguage": lang,
           "isPartOf": SITE, "publisher": ORG}
    trail = [("1amInvesting", URL+"/")]
    if canonical != directory:
        trail.append(("公司研究" if zh else "Research library", directory))
    for slug,en,cn in (("compare","Compare stocks","股票对比"), ("sectors","Sector research","行业研究")):
        root = "/research/"+slug+"/"
        if canonical.startswith(URL+root) and canonical != localized(root)[lang]:
            trail.append((cn if zh else en, localized(root)[lang]))
    trail.append((title,canonical))
    doc["breadcrumb"] = {"@type":"BreadcrumbList", "itemListElement":[
        {"@type":"ListItem","position":i,"name":label,"item":link}
        for i,(label,link) in enumerate(trail,1)]}

    alternate = None
    if report:
        t = report["ticker"]
        issuer = {"@type":"Corporation", "name":report["names"][lang], "tickerSymbol":t}
        doc["mainEntity"] = {
            "@type":"Report", "@id":canonical+"#report", "url":canonical, "headline":title,
            "description":description, "about":issuer, "inLanguage":lang, "image":URL+image,
            "publisher":ORG, "mainEntityOfPage":{"@id":canonical+"#page"},
            "encoding":{"@type":"MediaObject", "encodingFormat":"application/pdf",
                        "contentUrl":report["pdf"]}}
        alternate = stock_path(t)
    elif comparison:
        doc["about"] = [{"@type":"Thing","name":name,"url":URL+path} for name,path in members]
    elif members is not None:
        doc["@type"] = "CollectionPage"
        if members:
            doc["mainEntity"] = {"@type":"ItemList","numberOfItems":len(members),"itemListElement":[
                {"@type":"ListItem","position":i,"name":name,"url":URL+path}
                for i,(name,path) in enumerate(members,1)]}
        if canonical in localized("/weekly/").values():
            alternate = WEEK
        elif canonical == directory:
            alternate = CATALOG
    # Safe inside a raw-text <script>, including untrusted company names.
    graph = dump(doc).replace("<",r"\u003c").replace(">",r"\u003e").replace("&",r"\u0026")
    feed_title = "模型目标价调整" if zh else "Model target revisions"
    links = [f'<script type="application/ld+json">{graph}</script>',
             f'<link rel="alternate" type="application/rss+xml" title="{feed_title}" href="{feed}">']
    if alternate:
        links.append(f'<link rel="alternate" type="application/json" href="{URL+alternate}">')
    return "\n".join(links)+"\n"


def revision(row):
    # Keep the signed string, including any approximation or inequality.
    item = {"ticker":row["ticker"], "metric":row["metric"], "metric_zh":row["metric_zh"], "change":row["change"],
            "posted_at":row["stamp"], "summary":{"en":row["brief"]},
            "source":{lang:URL+"/?lang="+lang+"#"+row["key"] for lang in LANGS}}
    if row["zh"]:
        item["summary"]["zh-CN"] = row["zh"]
    return item


def rss(rows, zh):
    lang = LANGS[zh]
    directory = localized("/research/")[lang]
    root = ET.Element("rss", version="2.0", attrib={"xmlns:atom":"http://www.w3.org/2005/Atom"})
    channel = ET.SubElement(root,"channel")
    def field(parent,tag,value):
        ET.SubElement(parent,tag).text = value
    field(channel, "title", "1amInvesting · "+("模型目标价调整" if zh else "Model target revisions"))
    field(channel, "link", directory)
    field(channel, "language", lang)
    field(channel, "description", "按发表时间排列的每家公司最近一次模型目标价调整。" if zh else
          "Latest published model target revision per company, ordered by posting time.")
    ET.SubElement(channel,"atom:link",href=directory+"revisions.xml",rel="self", type="application/rss+xml")
    for row in rows:
        if zh and not row["zh"]:
            continue
        article = ET.SubElement(channel,"item")
        source = URL+"/?lang="+lang+"#"+row["key"]
        title = f'{row["ticker"]} {row["change"]} · {row["metric_zh"] if zh else row["metric"]}'
        field(article,"title",title)
        field(article,"link",source)
        ET.SubElement(article,"guid",isPermaLink="false").text = source+"/"+row["ticker"]
        stamp = datetime.fromisoformat(row["stamp"].replace("Z","+00:00")).astimezone(timezone.utc)
        field(article,"pubDate",format_datetime(stamp,usegmt=True))
        field(article,"description",escape(row["zh"] if zh else row["brief"]))
    ET.indent(root)
    return '<?xml version="1.0" encoding="UTF-8"?>\n'+ET.tostring(root,encoding="unicode")+"\n"


class Discovery:
    def __init__(self):
        self.reports = {}
        self.week = {"period":None, "revisions":[]}

    def record(self, ticker, zh, name, summary, version, model_date, file_date, currency, targets, latest):
        record = self.reports.setdefault(ticker,{
            "schema":PROFILE,"ticker":ticker,"names":{}, "summaries":{},
            "pages":localized("/r/"+quote(ticker.lower(),safe=".-^=")+"/"),
            "pdf":URL+"/deep-dives/"+quote(ticker)+".pdf?v="+version,
            "model_date":model_date, "report_file_date":file_date,
            "basis":"1amInvesting base model targets per share", "currency":currency or None,
            "targets":targets if currency else [],
            "latest_revision":revision(latest) if latest else None})
        record["names"][LANGS[zh]] = name
        record["summaries"][LANGS[zh]] = summary
        return record

    def finish(self, lib, put):
        repo = lib.repo
        assert self.reports.keys()==lib.manifest.keys()
        files = set()
        companies = []
        for ticker,record in sorted(self.reports.items()):
            assert set(record["names"])==set(LANGS)
            path = stock_path(ticker)
            dest = repo/path.lstrip("/")
            if dest in files:
                raise ValueError("Duplicate public ticker path")
            if dest.exists() and json.loads(dest.read_bytes()).get("schema")!=PROFILE:
                raise ValueError("Unmanaged research file")
            files.add(dest)
            put(dest,dump(record)+"\n")
            companies.append({"ticker":ticker,"names":record["names"],"url":URL+path,
                              "has_targets":bool(record["targets"])})
        for path in (repo/"research/stocks").glob("*.json"):
            if path not in files and json.loads(path.read_bytes()).get("schema")==PROFILE:
                path.unlink()

        groups = [{"names":{"en":en,"zh-CN":cn},"pages":localized("/research/sectors/"+slug+"/"),
                   "tickers":tickers} for slug,(en,cn,tickers) in lib.explore.groups.items()]
        pairs = [{"tickers":[a,b],"pages":localized(f"/research/compare/{a.lower()}-vs-{b.lower()}/")}
                 for a,b in lib.explore.pairs]
        catalog = {"version":1,"publisher":ORG["name"],"library":localized("/research/"),
                   "weekly":URL+WEEK, "feeds":localized_feeds(), "companies":companies,
                   "collections":groups, "featured_comparisons":pairs}
        put(repo/CATALOG.lstrip("/"),dump(catalog)+"\n")
        put(repo/WEEK.lstrip("/"),dump({"version":1,"pages":localized("/weekly/"),**self.week})+"\n")
        latest = [row for t,row in lib.latest.items() if t in self.reports]
        for zh,folder in ((False,"research"),(True,"research/zh")):
            put(repo/folder/"revisions.xml",rss(latest,zh))
        put(repo/"llms.txt", GUIDE)


def localized_feeds():
    return {lang:folder+"revisions.xml" for lang,folder in localized("/research/").items()}


GUIDE = """# 1amInvesting

> Public company research, quarterly model targets and published valuation revisions in English and Simplified Chinese.

## Start here

- [Research catalog](https://www.1aminvesting.com/research/catalog.json) — Find a ticker or company by either name. Follow its url for the bilingual record. The catalog also lists sectors and featured comparison pairs.
- [Research library](https://www.1aminvesting.com/research/) — Company pages with full report links.
- [公司研究](https://www.1aminvesting.com/research/zh/) — 中文公司简介、季度目标价和研究报告。
- [Sector research](https://www.1aminvesting.com/research/sectors/) — Companies grouped by sector and theme.
- [行业研究](https://www.1aminvesting.com/research/sectors/zh/) — 按行业与投资主题浏览。
- [Compare stocks](https://www.1aminvesting.com/research/compare/) — For each featured pair, follow featured_comparisons[].data in the research catalog for a bilingual snapshot with dated inputs, target paths, relative strength, sources and methods.
- [股票对比](https://www.1aminvesting.com/research/compare/zh/) — 研究目录中每组精选对比的 featured_comparisons[].data 链接提供双语数据，包含日期、季度目标价、相对强度、来源与计算方法。

## Updates

- [Weekly research](https://www.1aminvesting.com/weekly/) — Largest model target revisions in the most recent completed publication week with research.
- [本周估值变化](https://www.1aminvesting.com/weekly/zh/) — 每只股票只列该周幅度最大的一次调整。
- [Weekly data](https://www.1aminvesting.com/weekly/revisions.json) — The same selected revisions, publication window and source links.
- [Latest revisions by company](https://www.1aminvesting.com/research/revisions.xml) — English RSS.
- [最新目标价调整](https://www.1aminvesting.com/research/zh/revisions.xml) — 中文 RSS。

## Reading and citing the research

Cite the language-specific company page in pages, or the original article in source for a revision. Include the exact listing, currency, quarter and model date where supplied. The report file date records a file update. The posted_at field records bulletin publication.

Targets are 1amInvesting estimates under published base assumptions. State the uncertainty and retain any sign, rounding or approximation on a revision. A revision measures a change in a model target. Share returns and relative strength have separate definitions. Missing quarters have no published target. An empty targets array means only the report is available. GBX denotes pence.

引用时请注明股票代码、币种、季度和模型日期，并链接至中文公司页或调整公告原文。目标价是基准情景下的模型估算，实际结果可能有较大差异。调整幅度指模型目标价的变化。请保留正负号、近似值和适用条件。缺失的季度表示暂无公开目标价。

## Optional

- [Interactive dashboard](https://www.1aminvesting.com/) — Market data and relative strength load separately. Check timestamps on the dashboard.
- [Site map](https://www.1aminvesting.com/sitemap.xml) — Canonical HTML pages in both languages.
"""
