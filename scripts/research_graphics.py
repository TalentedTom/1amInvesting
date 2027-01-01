"""Deterministic, bilingual social charts from public report fields only."""
from functools import lru_cache
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

NAVY, PANEL, LINE = "#08172D", "#102744", "#284260"
WHITE, MUTED, SKY, MINT, CORAL = "#F5FAFF", "#B5C9E4", "#76BBFF", "#56E5BC", "#FF8997"
STYLE = sha256(Path(__file__).read_bytes().replace(b"\r\n", b"\n")).hexdigest()


@lru_cache(maxsize=96)
def font(size, bold, cjk):
    names = (("msyhbd.ttc" if bold else "msyh.ttc", "NotoSansCJK-Regular.ttc", "NotoSansSC-VF.ttf")
             if cjk else ("segoeuib.ttf" if bold else "segoeui.ttf",
                          "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"))
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    raise OSError("A Chinese font is required for Mandarin charts" if cjk else "Missing chart font")


class Chart:
    def __init__(self, zh, label, date):
        self.image = Image.new("RGB", (1200, 630), NAVY)
        self.draw = d = ImageDraw.Draw(self.image)
        self.zh = zh
        d.ellipse((52,41,100,89), fill="#386BEE")
        d.ellipse((66,33,106,73), fill=NAVY)
        d.line((79,62,79,45), fill=WHITE, width=3)
        d.line((79,62,86,50), fill=WHITE, width=3)
        self.text(118,63,"1amInvesting",32,WHITE,True)
        self.text(1148,64,label,28,SKY,True,"r",690)
        d.line((52,111,1148,111),fill=LINE,width=2)
        self.text(52,581,"1aminvesting.com",24,MUTED)
        self.text(1148,581,date,24,MUTED,False,"r",800)

    def text(self,x,y,s,size,color,bold=False,align="l",limit=1060):
        cjk = bool(re.search(r"[\u3000-\u9fff\uff00-\uffef]",s))
        while True:
            face = font(size,bold,cjk)
            if self.draw.textlength(s,font=face) <= limit:
                break
            size -= 1
            if size < 16:
                raise ValueError(f"Chart label too long: {s}")
        self.draw.text((x,y),s,fill=color,font=face,anchor=align+"m")

    def company(self,ticker,name,summary,currency,points):
        self.text(52,181,ticker,72,WHITE,True,limit=490)
        self.text(1148,183,name,38,MUTED,False,"r",570)
        if not points:
            self.draw.rounded_rectangle((52,263,1148,521),22,fill=PANEL)
            line, lines = "", []
            sep = "" if self.zh else " "
            for part in (list(summary) if self.zh else summary.split()):
                more = (line + sep + part).strip()
                if line and self.draw.textlength(more,font=font(35,False,self.zh))>990:
                    lines.append(line)
                    line = part
                else:
                    line = more
            lines.append(line)
            if len(lines)>5:
                raise ValueError(f"Report summary too long for {ticker}")
            for i,line in enumerate(lines):
                self.text(90,392+(i-(len(lines)-1)/2)*47,line,35,WHITE,limit=1010)
            return
        self.text(52,260,("模型目标价 · 每股 " if self.zh else "Model targets · per share in ")+currency,27,SKY,True)
        lo = min(0,min(n for _,n,_,_ in points))
        hi = max(0,max(n for _,n,_,_ in points))
        def height(n):
            return 455-round(112*(n-lo)/(hi-lo or 1))
        zero = height(0)
        self.draw.line((52,zero,1148,zero),fill=LINE,width=2)
        step = 1096/len(points)
        for i,(q,n,value,active) in enumerate(points):
            x = round(52+step*(i+.5))
            y = height(n)
            color = SKY if active else "#3A75CF"
            self.draw.rounded_rectangle((x-49,min(y,zero),x+49,max(y,zero)+1),5,fill=color)
            self.text(x,311,value,29,WHITE,True,"m",step-14)
            self.text(x,503,q,23,MUTED,False,"m",step-10)

    def week(self, groups):
        for positive, rows in zip((True,False),groups):
            x = 52 if positive else 610
            color = MINT if positive != self.zh else CORAL
            self.draw.rounded_rectangle((x,145,x+538,534),22,fill=PANEL)
            label = ("上调" if positive else "下调") if self.zh else ("Raised" if positive else "Lowered")
            self.text(x+28,192,label,30,color,True)
            if not rows:
                self.text(x+28,290,"暂无调整" if self.zh else "No revisions",28,MUTED)
            for i,(t,q,change) in enumerate(rows):
                y=232+i*99
                self.draw.line((x+28,y,x+510,y),fill=LINE,width=2)
                self.text(x+28,y+32,t,31,WHITE,True,limit=235)
                self.text(x+28,y+69,q,21,MUTED,limit=260)
                self.text(x+510,y+49,change,42,color,True,"r",225)


def render(path, zh, kind, label, date, *fields):
    """Unchanged figures keep their bytes, so a daily run does not churn the cards."""
    signature = sha256(json.dumps([STYLE,zh,kind,label,date,fields],ensure_ascii=False).encode()).hexdigest()
    if path.exists():
        try:
            with Image.open(path) as cached:
                if cached.info.get("chart") == signature and cached.size == (1200,630):
                    cached.verify()
                    return signature[:16]
        except (OSError,SyntaxError):
            pass
    chart = Chart(zh,label,date)
    if kind == "week":
        chart.week(*fields)
    else:
        chart.company(*fields)
    out = BytesIO()
    info = PngImagePlugin.PngInfo()
    info.add_text("chart",signature)
    chart.image.save(out,format="PNG",pnginfo=info)
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(out.getvalue())
    return signature[:16]
