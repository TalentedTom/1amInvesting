"""Research collections and comparisons share the same public stock records as /r/."""
from html import escape as e
from research_pages import FOCUS, MARK, bilingual, event, money, page, put

# Editorial themes can overlap. Index sectors follow the site's public S&P roster.
THEMES = [
    ("ai-infrastructure","AI infrastructure","人工智能基础设施",
     "NVDA AMD AVGO MRVL ARM CBRS ALAB CRDO ANET DELL HPE CLS TSM ORCL MSFT AMZN GOOGL ANT NBIS IREN CRWV SHAZ APLD BRUN 000938.SZ 3896.HK PENG OSS"),
    ("data-centers","Data centers & power","数据中心与供电",
     "EQIX PLD ETN VRT AAON BE ENS EROC FCEL VICR HPS-A.TO 3017.TW NRG GEV APLD IREN CRWV NBIS SHAZ BRUN DELL HPE"),
    ("memory","Memory & storage","存储芯片与设备",
     "MU SKHY 000660.KS 005930.KS SNDK STX WDC 285A.T 2337.TW 2344.TW 2408.TW 3006.TW 301308.SZ 301666.SZ 3986.HK 603986.SH 688825.SH 688008.SH"),
    ("semiconductors","Semiconductors","半导体",
     "NVDA AMD MU SKHY 000660.KS 005930.KS ARM INTC AVGO MRVL TSM GFS TSEM STM SYNA XFAB NVTS WOLF SOI.PA IQE.L AXTI ALAB MTSI SMTC CBRS 3105.TW 2454.TW 300223.SZ 688008.SH 688825.SH 3986.HK 603986.SH QCOM ADI TXN ON SNDK 2337.TW 2344.TW 2408.TW 3006.TW"),
    ("chip-equipment","Chip equipment & packaging","半导体设备与封测",
     "ASML AMAT KLAC LRCX TER AMKR ACMR AIXA.DE AEHR ALRIB BESI.AS FORM SHMD LPK.DE 002371.SZ 3037.TW 3189.TW 3264.TWO 3374.TW 3711.TW 600584.SH 6257.TW 6451.TW 6510.TWO 6515.TW 6789.TW 6830.TWO 688012.SH 688072.SH 688120.SH 688409.SH 688596.SH 8046.TW"),
    ("optical-networking","Optical networking","光通信",
     "AAOI COHR LITE CIEN GLW MTSI SMTC NOK FN LWLG POET SIVE.ST VIAV CRDO ANET 300308.SZ 300394.SZ 300502.SZ 3363.TWO 4977.TW 600363.SH 6166.HK 6869.HK 688498.SSE"),
    ("robotics","Robotics, sensors & automation","机器人、传感与自动化",
     "ABBN CGNX AEVA OUST PNG.V RRX ISRG TER 300007.SZ 3563.TW 688010.SH M7U.DE"),
    ("components","Electronics & materials","电子元件与材料",
     "APH JBL CLS ATS.VI FTC.L 000636.SZ 000725.SZ 002384.SZ 002409.SZ 002428.SZ 002484.SZ 002938.SZ 009150.KS 1888.HK 2409.TW 2492.TW 300136.SZ 300285.SZ 300408.SZ 300666.SZ 3037.TW 3189.TW 600330.SH 603186.SH 6805.TW 8046.TW 8147.TWO"),
    ("space","Aerospace & satellites","航空航天与卫星",
     "SPCX RKLB ASTS PL AVEX EOS.AX PNG.V FTC.L BA GE RTX LMT"),
    ("storage","Batteries & electrification","电池与电气化",
     "AMPX FLNC NRGV ENS SHLS FSLR TSLA ABBN ETN HPS-A.TO NVTS VICR"),
    ("platforms","Software & digital platforms","软件与互联网平台",
     "0700.HK BABA CART SE SHOP FIVN MITK ANT GOOGL AMZN META RDDT UBER MSFT ORCL CRM DDOG CRWD IBM PANW FFIV PLTR"),
]
SECTORS = {
    "Information Technology":"信息技术", "Communication Services":"通信服务",
    "Health Care":"医疗保健", "Financials":"金融", "Industrials":"工业",
    "Consumer Discretionary":"可选消费", "Consumer Staples":"日常消费",
    "Energy":"能源", "Real Estate":"房地产", "Utilities":"公用事业", "Materials":"原材料"
}
EXTRA = {"Energy":"002353.SZ", "Health Care":"TWST", "Consumer Staples":"BTI"}
# Feature peer pairs once. Any two reports are also selectable on the comparison page.
FEATURED = """NVDA AMD, MU SKHY, NBIS CRWV, IREN APLD, AMD INTC, TSM INTC, SKHY 000660.KS,
MU SNDK, SNDK 285A.T, STX WDC, CRDO ALAB, LITE COHR, AAOI LITE, 300308.SZ 300502.SZ,
ASML AMAT, KLAC LRCX, AMAT LRCX, AVGO MRVL, TXN ADI, ARM QCOM, VRT ETN, DELL HPE,
AEHR FORM, OUST AEVA, RKLB SPCX, GOOGL META, MSFT ORCL, AAPL MSFT, AMZN GOOGL,
PANW CRWD, SHOP AMZN, JPM BAC, MS GS, V MA, XOM CVX, KO PEP, HD LOW, WMT COST,
ABNB BKNG, UNH HCA, LLY PFE, ABBV MRK, GE RTX, NRG NEE, T VZ, FSLR SHLS"""
COMPARE = "/research/compare/"
SECTORS_PATH = "/research/sectors/"
QUARTER, YEAR = FOCUS.split()
FOCUS_ZH = f"{YEAR}年{QUARTER}"
FOCUS_LONG_ZH = f"{YEAR}年第{'一二三四'[int(QUARTER[1])-1]}季度"
SAME_QUARTERS = tuple(f"{QUARTER} {int(YEAR) + offset}" for offset in (-1, 0, 1))


def pair_path(a,b):
    return COMPARE+f"{a.lower()}-vs-{b.lower()}/"


def profile_path(t,zh):
    return bilingual("/r/"+t+"/",zh)


def comparison_link(a,b,zh):
    return f'<a href="{bilingual(pair_path(a,b),zh)}">{e(a)} <span>{"对比" if zh else "vs"}</span> {e(b)}</a>'


class Explore:
    def __init__(self,lib,index):
        self.lib = lib
        self.groups = {}
        self.records = {}
        public = lib.manifest.keys()
        for slug,en,cn,tickers in THEMES:
            members = sorted(public & set(tickers.split()))
            if members:
                self.groups[slug] = (en,cn,members)
        self.themes = set(self.groups)
        for en,cn in SECTORS.items():
            members = {keys[0] for keys,_,sector,*_ in index.get("companies",[]) if sector==en}
            members.update(t for t, sector in lib.extra_sectors.items() if sector == en)
            members.update(EXTRA.get(en,"").split())
            if public & members:
                self.groups[en.lower().replace(" ","-")] = (en,cn,sorted(public & members))
        self.pairs = [(a,b) for a,b in (entry.split() for entry in FEATURED.split(","))
                      if a in public and b in public]
        self.all_q = sorted({key for t in public for key in lib.rows.get(t,{})
                             if len(key)==7 and key[:2] in ("Q1","Q2","Q3","Q4") and key[2]==" " and key[3:].isdigit()}
                            | set(lib.quarters),key=lambda q:(q[3:],q[1]))

    def company(self,t,zh,name,summary,unit,points,stamp,model_date,reference):
        pick = lambda en,cn: cn if zh else en
        values = dict(points) if unit else {}
        self.records[t,zh] = (values,unit,summary)
        q_value = values.get(FOCUS)
        attributes = f'data-ticker="{e(t)}" data-unit="{e(unit)}" data-reference="{reference or ""}" data-target="{q_value if q_value is not None else ""}"'
        when = pick("Model date","模型日期") if model_date else pick("File updated","文件更新")
        date = f'{when} · {stamp}' if stamp else ''
        title = f'<a class="stock-name" href="{profile_path(t,zh)}">{self.lib.logo(t)}<b>{e(t)}</b></a>'
        def stat(key,label,value="—"):
            return f'<div class="pair-stat" data-stat="{key}"><span>{label}</span><b>{value}</b></div>'
        price = money(reference)
        upside = "—"
        if q_value is not None and reference and reference>0:
            upside = f"{(q_value/reference-1)*100:+.1f}%"
        stats = stat("target",pick(f"{FOCUS} target",f"{FOCUS_ZH}目标价"),money(q_value))
        stats += stat("price",pick("Reference price","研究参考价") if reference else pick("Quote","股价"),price)
        stats += stat("upside",pick(f"{FOCUS} upside",f"{FOCUS_ZH}上涨空间"),upside)
        stats += stat("day",pick("Day change","当日涨跌幅"))
        stats += stat("cap",pick("Market cap · USD","市值 · 美元"))
        stats += stat("week",pick("1W RS vs QQQ","相对QQQ · 1周"))
        stats += stat("month",pick("1M RS vs QQQ","相对QQQ · 1个月"))
        series = "".join(f'<li data-quarter="{q}"><span>{q[3:]} Q{q[1]}</span><b>{money(values.get(q))}</b></li>' for q in self.all_q)
        latest = self.lib.latest.get(t)
        note = event(latest,zh) if latest and (not zh or latest["zh"]) else ""
        link = f'<a class="to-report" href="{profile_path(t,zh)}">{pick("View research","查看研究")} ↗</a>'
        panel = f'''<article class="pair-stock" {attributes}>
<div>{title}<h2>{e(name)}</h2><p>{date}</p><small>{e(unit)} {pick("per share","每股") if unit else pick("Report only","仅有报告")}</small></div>
<div class="pair-stats">{stats}</div><div class="business"><p>{e(summary)}</p>{link}</div>
<div><h3>{pick("Quarterly targets","季度目标价")}</h3><ul>{series}</ul></div>
<div>{note}</div></article>'''
        self.records[t,zh] += (panel,)
        chips = [f'<a href="{bilingual(COMPARE,zh)}?a={e(t)}">{pick("Compare","对比")} {e(t)} ↗</a>']
        for slug,group in self.groups.items():
            if t in group[2]:
                chips.append(f'<a href="{bilingual(SECTORS_PATH+slug+"/",zh)}">{e(group[zh])}</a>')
        chips += [comparison_link(a,b,zh) for a,b in self.pairs if t in (a,b)][:3]
        return f'<section><h2>{pick("Compare & explore","同行与行业对比")}</h2><div class="buttons">{"".join(chips)}</div></section><template id="peer">{panel}</template>'

    def publish(self,path,zh,title,desc,body,members,comparison=False):
        url = bilingual(path,zh)
        self.lib.sitemap.add(url)
        out = self.lib.repo/url.lstrip("/")/"index.html"
        if out.exists() and MARK not in out.read_text("utf8"):
            raise ValueError("Unmanaged research destination")
        put(out,page(path,zh,title+" | 1amInvesting",desc,body,icons=self.lib.icons,
                     members=members,comparison=comparison))

    def sectors(self,zh):
        pick = lambda en,cn: cn if zh else en
        title = pick("Sector research","行业研究")
        desc = pick("Browse published company reports by sector and investment theme.",
                    "按行业与投资主题浏览已发布的公司研究报告。")
        groups = {True:[],False:[]}
        for slug,group in self.groups.items():
            label,tickers = group[zh],group[2]
            path = SECTORS_PATH+slug+"/"
            count = f'{len(tickers)} '+pick("reports","份报告")
            groups[slug in self.themes].append(f'<a href="{bilingual(path,zh)}"><b>{e(label)}</b><span>{count} ↗</span></a>')
            head = pick(f"{label} research",label+"研究")
            intro = pick(f"{count} · Model targets per share in each listing’s currency.",
                          f"{count} · 每股模型目标价以各股票的交易货币计价。")
            pairs = "".join(comparison_link(a,b,zh) for a,b in self.pairs if a in tickers and b in tickers)
            html = f'<h1>{e(head)}</h1><p class="lead">{intro}</p>'
            if pairs:
                html += f'<div class="pair-links">{pairs}</div>'
            cards = []
            for t in tickers:
                name = self.lib.listing[t,zh]
                values,unit,summary,_ = self.records[t,zh]
                targets = "".join(f'<span>{q[3:]} {q[:2]}<b>{money(values.get(q))}</b></span>'
                                  for q in SAME_QUARTERS)
                if not unit:
                    targets = pick("Read full report","阅读完整报告")+" ↗"
                cards.append(f'''<a class="sector-company" href="{profile_path(t,zh)}">
<div>{self.lib.logo(t)}<b>{e(t)}</b><span>{e(name)}</span></div><p>{e(summary)}</p>
<div class="sector-figures">{targets}<small>{e(unit)}</small></div></a>''')
            details = pick("Explore "+label.lower()+" companies, business descriptions, model targets and reports.",
                           "查看"+label+"相关公司的业务简介、模型目标价和完整研究报告。")
            members = [(t+" · "+self.lib.listing[t,zh],profile_path(t,zh)) for t in tickers]
            self.publish(path,zh,head,details,html+'<div class="sector-list">'+"".join(cards)+'</div>',members)
        html = f'<h1>{title}</h1><p class="lead">{desc}</p>'
        for key,subtitle in [(True,pick("Investment themes","投资主题")),(False,pick("Sectors","行业"))]:
            if groups[key]:
                html += f'<h2>{subtitle}</h2><div class="sector-groups">{"".join(groups[key])}</div>'
        members = [(group[zh],bilingual(SECTORS_PATH+slug+"/",zh)) for slug,group in self.groups.items()]
        self.publish(SECTORS_PATH,zh,title,desc,html,members)

    def comparisons(self,zh):
        pick = lambda en,cn: cn if zh else en
        label = pick("Compare stocks","股票对比")
        desc = pick("Compare two companies’ quarterly targets, upside, market caps and relative strength against QQQ.",
                    "对比两家公司的季度目标价、上涨空间、市值以及相对 QQQ 的强弱表现。")
        links = "".join(comparison_link(a,b,zh) for a,b in self.pairs)
        foot = pick(f"Targets use published base assumptions. Upside compares the {FOCUS} target with the price shown. Quotes may be delayed. RS measures performance against QQQ over 5 and 21 trading sessions. A dash means data is unavailable.",
                    f"目标价采用已发布的基准情景。上涨空间以{FOCUS_LONG_ZH}目标价与所列股价计算。行情可能延迟。相对强度衡量过去5个及21个交易日相对QQQ的表现。横线表示暂无数据。")
        home = bilingual(COMPARE,zh)
        options = "".join(f'<option value="{e(t)}">{e(t)} · {e(self.lib.listing[t,zh])}</option>'
                          for t in sorted(self.lib.manifest))
        controls = f'''<form class="pickers" action="{home}">
<label>{pick("First stock","股票一")}<select name="a" required><option value="">{pick("Select stock","选择股票")}</option>{options}</select></label>
<label>{pick("Second stock","股票二")}<select name="b" required><option value="">{pick("Select stock","选择股票")}</option>{options}</select></label>
<button type="submit">{pick("Compare","对比")}</button></form>'''
        after = f'''<div role="status" id="pair-status"></div><div id="feed-dates"></div><div class="pair">'''
        close = f'''</div><div id="pair-context"><p>{foot}</p></div>
<h2>{pick("Featured comparisons","精选对比")}</h2><div class="pair-links" id="pairs">{links}</div>'''
        base = f'<h1>{label}</h1><p class="lead">{desc}</p>'
        members = [(a+pick(" vs "," 对比 ")+b,bilingual(pair_path(a,b),zh)) for a,b in self.pairs]
        self.publish(COMPARE,zh,label,desc,base+controls+after+close,members)
        for a,b in self.pairs:
            names = [self.lib.listing[t,zh] for t in (a,b)]
            head = f"{a} "+pick("vs","对比")+f" {b}"
            body = f'<h1>{e(head)}</h1>'+controls+after+"".join(self.records[t,zh][3] for t in (a,b))+close
            title = pick(f"{names[0]} ({a}) vs {names[1]} ({b}) | Stock comparison",
                         f"{names[0]}（{a}）与{names[1]}（{b}）股票对比")
            stocks = [(t+" · "+self.lib.listing[t,zh],profile_path(t,zh)) for t in (a,b)]
            self.publish(pair_path(a,b),zh,title,head+" · "+desc,body,stocks,comparison=True)

    def finish(self):
        for zh in (False,True):
            self.sectors(zh)
            self.comparisons(zh)
        # Only retire generated index files when reports leave coverage.
        for folder in (COMPARE,SECTORS_PATH):
            root = self.lib.repo/folder.strip("/")
            for file in root.rglob("index.html"):
                url = "/"+file.parent.relative_to(self.lib.repo).as_posix()+"/"
                if url not in self.lib.sitemap and MARK in file.read_text("utf8"):
                    file.unlink()
