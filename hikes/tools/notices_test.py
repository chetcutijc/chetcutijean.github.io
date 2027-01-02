"""Checks notices.py without the network. Run: python hikes/tools/notices_test.py"""
import json, sys, unittest
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import notices as n

TEXT = "A. Rdum il-Bies\n35° 57.708'N 014° 23.766'E\nB  35° 57.750' N  14° 23.790' E\nMunxar 35°50,970’N – 014°34,300’E and 35º 50.677 N 014º 34.067 E"
RSS = lambda *items: ('<?xml version="1.0"?><rss><channel>' + "".join(f"<item><title><![CDATA[ {t} ]]></title><link>{l}</link><description><![CDATA[{d}]]></description><pubDate>Sat,02 Jan 2027 09:25:36 +0100</pubDate></item>" for t, l, d in items) + "</channel></rss>").encode()
NOW = datetime(2027, 1, 13, 6, 0, tzinfo=timezone.utc)

class Notices(unittest.TestCase):
    def test_walks(self):
        w = n.walks(); self.assertEqual(len(w), 49); self.assertAlmostEqual(w["selmun"][0][0], 35.95786, 4)

    def test_corners(self):
        c = n.corners(TEXT); self.assertEqual(len(c), 4); self.assertAlmostEqual(c[0][0], 35.9618, 4); self.assertAlmostEqual(c[0][1], 14.3961, 4); self.assertAlmostEqual(c[2][0], 35.8495, 4)

    def test_measure(self):
        corners, areas, near = n.measure(TEXT, n.walks()); self.assertEqual((corners, areas), (4, 2)); self.assertEqual(sorted(near), ["marsaxlokk", "selmun", "xrobb"]); self.assertLess(near["selmun"], 60)
        self.assertEqual(n.measure("no positions here", n.walks()), (0, 0, {}))

    def test_official_list_is_sound(self):
        looked, items = n.official(n.walks()); self.assertRegex(looked, r"^20\d\d-\d\d-\d\d$")
        for i in items: self.assertTrue(i["hikes"])

    def test_headlines(self):
        h = n.headlines(RSS(
            ("No entry: Part of Imġiebaħ Bay closed due to unstable rocks", "https://a.mt/1", "Keep away from the cliff."),
            ("Cave at Comino’s Crystal Lagoon collapses", "https://a.mt/2", "No one was hurt."),
            ("New restaurant opens in Xlendi", "https://a.mt/3", "A bay view."),
            ("Bank closed in Marsaxlokk", "https://a.mt/4", "The bank near the bay stays closed."),
            ("Rockfall closes road in Sicily", "https://a.mt/5", "Cliffs fell."),
            ("St Peter's Pool sealed off over cliff danger", "http://a.mt/6", "Not https."),
            ("Public works closes off St Peter’s Pool over cliff danger", "https://a.mt/7", "Fences are up."),
            ("Dwejra Lines path blocked by fallen wall", "https://a.mt/8", "Walkers asked to go round."),
            ("Man hurt after falling from Żurrieq cliff", "https://a.mt/9", "He fell at Wied Fulija.")), "Newsbook")
        self.assertEqual([i["url"][-1] for i in h], ["1", "2", "7", "8"]); self.assertIn("selmun", h[0]["hikes"]); self.assertEqual(h[1]["hikes"], ["comino"]); self.assertIn("delimara", h[2]["hikes"])
        self.assertNotIn("dwejrag", h[3]["hikes"]); self.assertIn("lines", h[3]["hikes"]); self.assertEqual(h[0]["day"], "2027-01-02")

    def test_check_keeps_what_it_knew(self):
        old = {"items": [{"kind": "news", "title": "a", "day": "2027-01-02", "url": "https://a.mt/1", "hikes": ["selmun"]}, {"kind": "news", "title": "b", "day": "2026-10-02", "url": "https://a.mt/0", "hikes": ["selmun"]}, {"kind": "official", "title": "taken off the list since", "day": "2027-01-02", "url": "https://a.mt/9", "hikes": {"selmun": 5}}]}
        def down(url): raise OSError("no network")
        got = n.check(down, old, NOW, lambda *_: None); self.assertEqual(got["missing"], list(n.FEEDS)); self.assertEqual([i["title"] for i in got["items"] if i["kind"] == "news"], ["a"]); self.assertNotIn("taken off the list since", [i["title"] for i in got["items"]]); json.dumps(got)

if __name__ == "__main__": unittest.main(verbosity=1)
