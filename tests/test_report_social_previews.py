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
                self.assertIn('content="summary"', ant)
                self.assertIn('rel="canonical" href="https://www.1aminvesting.com/r/ant/"', ant)
                self.assertIn('hreflang="zh-CN" href="https://www.1aminvesting.com/r/ant/zh/"', ant)
                self.assertIn('/r/ant/zh/', (repo / 'sitemap.xml').read_text(encoding='utf8'))
                self.assertIn('https://www.1aminvesting.com/r/ANT/cover.png?v=', ant)
                self.assertIn('href="/?report=ANT&amp;lang=en"', ant)
                zh = (repo / "r/ANT/zh/index.html").read_text(encoding="utf-8")
                self.assertIn('<html lang="zh-CN">', zh)
                self.assertIn('Anthropic（ANT）| 1amInvesting 研究报告', zh)
                self.assertIn('href="/?report=ANT&amp;lang=zh-CN"', zh)
                self.assertIn('https://www.1aminvesting.com/r/ANT/cover.png?v=', zh)
                other = (repo / "r/TWO/index.html").read_text(encoding="utf-8")
                self.assertIn("A &amp; B", other)
                previews.generate_all(repo, {"ANT": manifest["ANT"]})
                self.assertFalse((repo / "r/TWO").exists())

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
