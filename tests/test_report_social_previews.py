import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import report_social_previews as previews


class ReportSocialPreviewTests(unittest.TestCase):
    def test_generated_page_is_specific_safe_and_follows_public_manifest(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            rows = {"en": [{"Ticker": "ANT", "Name": "Anthropic (Equity MC, USD B)"},
                           {"Ticker": "TWO", "Name": "A & B"}]}
            (repo / "data.js").write_text("window.PORTFOLIO_DATA = " + json.dumps(rows) + ";", encoding="utf-8")
            (repo / "deep-dives").mkdir()
            manifest = {"ANT": {"format": "pdf", "version": "a" * 16},
                        "TWO": {"format": "pdf", "version": "b" * 16}}
            def render(pdf, output, name, ticker):
                output.write_bytes(b"preview")
            with patch.object(previews, "_render_cover", side_effect=render) as mock:
                previews.generate_all(repo, manifest)
                self.assertEqual(mock.call_count, 2)
                previews.generate_all(repo, manifest)
                self.assertEqual(mock.call_count, 2)
                for language, suffix in (("en", ""), ("zh-CN", "zh/")):
                    for section in ("research", "weekly", "r/ANT", "r/TWO"):
                        page = (repo / section / suffix / "index.html").read_text(encoding="utf-8")
                        self.assertIn('class="hub-views"', page)
                        self.assertEqual(page.count("<h1>"), 1)
                        if section.startswith("r/"):
                            self.assertIn('<main class="profile">', page)
                            self.assertIn(f'href="/weekly/{suffix}"', page)
                            self.assertIn(f'href="/research/{suffix}"', page)
                            self.assertIn(f'href="/{section.lower()}/zh/"', page)
                        for route in ("heatmap=1", "sp500=1", "market=", "rs=", "view=cards", "view=table"):
                            self.assertIn(f'href="/?{route}&amp;lang={language}"', page)
                        self.assertIn(f'action="/research/{suffix}"', page)
                        self.assertIn('data-theme="dark"', page)
                        self.assertIn('data-theme="light"', page)
                ant = (repo / "r/ANT/index.html").read_text(encoding="utf-8")
                self.assertIn('content="Anthropic (ANT) | 1amInvesting Research"', ant)
                self.assertIn('content="summary_large_image"', ant)
                self.assertIn('rel="canonical" href="https://www.1aminvesting.com/r/ant/"', ant)
                self.assertIn('hreflang="zh-CN" href="https://www.1aminvesting.com/r/ant/zh/"', ant)
                self.assertIn('/r/ant/zh/', (repo / 'sitemap.xml').read_text(encoding='utf8'))
                self.assertIn('/r/ANT/cover.png?v=', ant)
                self.assertIn('href="/?report=ANT&amp;lang=en"', ant)
                zh = (repo / "r/ANT/zh/index.html").read_text(encoding="utf-8")
                self.assertIn('<html lang="zh-CN">', zh)
                self.assertIn('Anthropic（ANT）| 1amInvesting 研究报告', zh)
                self.assertIn('href="/?report=ANT&amp;lang=zh-CN"', zh)
                self.assertIn('/r/ANT/cover.png?v=', zh)
                other = (repo / "r/TWO/index.html").read_text(encoding="utf-8")
                self.assertIn("A &amp; B", other)
                previews.generate_all(repo, {"ANT": manifest["ANT"]})
                self.assertFalse((repo / "r/TWO").exists())

    def test_public_comparison_and_graphics(self):
        from PIL import Image
        from research_pages import weekly_chart
        from datetime import date
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            rows = {"en": [{"Ticker": t, "Name": t, "Base": 70, "Q1 2028": price}
                           for t,price in [("MU",45),("SKHY",60)]]}
            (repo / "data.js").write_text("window.PORTFOLIO_DATA = " + json.dumps(rows) + ";")
            snap = {t:[{"inputs":{"currency":"USD"}}] for t in ["MU","SKHY"]}
            (repo / "model-snapshots.js").write_text("window.MODELS = " + json.dumps(snap) + ";")
            manifest = {t:{"format":"pdf","version":"f"*16} for t in snap}
            def render(pdf, output, name, ticker):
                output.write_bytes(b"preview")
            with patch.object(previews, "_render_cover", side_effect=render):
                previews.generate_all(repo,manifest)
                for suffix in ["","zh/"]:
                    path = repo / "research/compare/mu-vs-skhy" / suffix / "index.html"
                    html = path.read_text("utf8")
                    for key in ["week","month","price","upside","cap","day"]:
                        self.assertEqual(html.count(f'data-stat="{key}"'),2)
                    self.assertIn('data-target="45"',html)
                    self.assertIn('data-target="60"',html)
                    self.assertIn(f'/research/compare/mu-vs-skhy/{suffix}',(repo / "sitemap.xml").read_text())
                    self.assertTrue((repo / "research/sectors/memory" / suffix / "index.html").exists())
                    with Image.open(repo/"r/MU"/suffix/"graphic.png") as graphic:
                        self.assertEqual(graphic.size,(1200,630))
                before=(repo/"r/MU/graphic.png").read_bytes()
                rows["en"][0]["Q1 2028"]=50
                (repo / "data.js").write_text("window.PORTFOLIO_DATA = " + json.dumps(rows) + ";")
                previews.generate_all(repo,manifest)
                self.assertNotEqual(before,(repo/"r/MU/graphic.png").read_bytes())
                previews.generate_all(repo,{"MU":manifest["MU"]})
                self.assertFalse((repo/"research/compare/mu-vs-skhy/index.html").exists())
                self.assertFalse((repo/"r/SKHY").exists())
                self.assertNotIn("mu-vs-skhy",(repo/"sitemap.xml").read_text())
                entries=[dict(positive=True,metric="Q4’27 model target revision",ticker="MU",change="≈+5%")]
                for zh in (True,False):
                    link=weekly_chart(repo,zh,entries,date(2026,12,19),date(2026,12,25))
                    self.assertTrue((repo/link.split("?")[0].lstrip("/")).is_file())

    def test_discovery_uses_only_visible_report_fields_and_safe_json(self):
        import re
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            title = 'Example </script> & Research'
            rows = {"en":[{"Ticker":"MU","Name":title,"Base":75,"Port":"private",
                           "Q1 2028":100.123456,"Q2 2028":-0.04612,"Q3 2028":None,
                           "Artifact Updated":"2026-12-10 private-model.xlsx"}]}
            (repo/"data.js").write_text("window.PORTFOLIO_DATA = "+json.dumps(rows)+";")
            (repo/"model-snapshots.js").write_text('window.MODELS={"MU":[{"inputs":{"currency":"USD"}}]};')
            manifest = {"MU":{"format":"pdf","version":"a"*16}}
            with patch.object(previews,"_render_cover") as render:
                render.side_effect = lambda pdf,path,*args: path.write_bytes(b"cover")
                previews.generate_all(repo,manifest)
                raw=(repo/"research/stocks/mu.json").read_text("utf8")
                record=json.loads(raw)
                self.assertNotIn("private",raw)
                self.assertEqual(record["model_date"],"2026-12-10")
                self.assertIsNone(record["report_file_date"])
                self.assertEqual(record["targets"],[{"quarter":"Q1 2028","value":100.12},
                                                    {"quarter":"Q2 2028","value":-0.0461}])
                for lang, suffix in [("en",""),("zh-CN","zh/")]:
                    body=(repo/"r/MU"/suffix/"index.html").read_text("utf8")
                    schema=json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>',body)[1])
                    self.assertEqual(schema["url"],record["pages"][lang])
                    self.assertEqual(schema["inLanguage"],lang)
                    self.assertEqual(schema["mainEntity"]["about"]["name"],title)
                    self.assertEqual(schema["mainEntity"]["encoding"]["contentUrl"],record["pdf"])
                previews.generate_all(repo, {})
                self.assertFalse((repo/"research/stocks/mu.json").exists())
                self.assertEqual(json.loads((repo/"research/catalog.json").read_bytes())["companies"],[])

    def test_revision_links_preserve_qualifiers_and_posting_times(self):
        from xml.etree import ElementTree as ET
        from research_discovery import rss,revision
        row = dict(ticker="MU",change="≈−1.7%",stamp="2026-12-18T13:39:09Z",
                   metric="Q4’27 model target revision",metric_zh="2027 年第4季度模型目标价调整",
                   key="public-revision",brief="A & B",zh="假设成本上升。")
        for zh in [False,True]:
            feed=ET.fromstring(rss([row],zh))
            item=feed.find("./channel/item")
            self.assertIn(row["change"],item.findtext("title"))
            self.assertEqual(item.findtext("link"),revision(row)["source"]["zh-CN" if zh else "en"])
            self.assertIn("13:39:09 GMT",item.findtext("pubDate"))
        row["zh"]=None
        self.assertIsNone(ET.fromstring(rss([row],True)).find("./channel/item"))

    def test_unmanaged_page_and_unsafe_tickers_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            (repo / "data.js").write_text('window.PORTFOLIO_DATA = {"en":[{"Ticker":"ANT","Name":"Anthropic"}]};')
            folder = repo / "r/ANT"
            folder.mkdir(parents=True)
            (folder / "index.html").write_text("custom page")
            with self.assertRaises(ValueError):
                previews.generate_all(repo, {"ANT": {"format":"pdf", "version":"a"*16}})
            with self.assertRaises(ValueError):
                previews.generate_all(repo, {"../private": {"format":"pdf", "version":"a"*16}})


if __name__ == "__main__":
    unittest.main()
