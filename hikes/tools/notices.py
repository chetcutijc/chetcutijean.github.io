"""Looks for new closures and falling rocks near the walks, and writes them to ../notices.json.

GitHub runs this twice a day (.github/workflows/hike-notices.yml). It reads:
  - Transport Malta's local notices to mariners, where the official falling-rock areas are published.
    The corners of a new area are measured against every track, so only the walks beside it are flagged.
  - the news feeds of Newsbook and MaltaToday, for headlines that name a place on a walk and say that
    something fell, closed or is dangerous there.

Notices 205 and 213 of 2026 are already in the routes and their warnings, so they are not repeated.
If a source can't be read, its name goes under "missing" and the page says so; what was known stays.
"""
import html, json, math, re, sys, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "notices.json"
LIST = "https://www.transport.gov.mt/maritime/notices-to-mariners/local-notice-to-mariners-2336"
FEEDS = {"Newsbook": "https://newsbook.com.mt/en/feed/", "MaltaToday": "https://www.maltatoday.com.mt/rss/"}
DONE = {"205 of 2026", "213 of 2026"}
NEAR = 120          # metres from a track to an official area
KEEP = 60           # days a headline stays

# ---- the walks ----
def walks():
    text = (HERE.parent / "data.js").read_text(encoding="utf-8")
    found = {}
    for m in re.finditer(r"^\{id:'(\w+)',.*?,t:'((?:[^'\\]|\\.)*)'\}", text, re.M):
        found[m[1]] = decode(re.sub(r"\\(.)", r"\1", m[2]))
    return found

def decode(text):
    out, i, pos = [], 0, [0, 0]
    while i < len(text):
        for k in (0, 1):
            r = n = 0
            while True:
                b = ord(text[i]) - 63; i += 1
                r |= (b & 31) << n; n += 5
                if b < 32: break
            pos[k] += ~(r >> 1) if r & 1 else r >> 1
        out.append((pos[0] / 1e5, pos[1] / 1e5))
    return out

KX, KY = 111320 * math.cos(math.radians(35.93)), 110950
xy = lambda p: ((p[1] - 14.38) * KX, (p[0] - 35.93) * KY)

def gap(a, b, c, d):
    """metres between the stretches a-b and c-d"""
    def side(p, q, r): return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    if side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0: return 0
    def far(p, q, r):
        dx, dy = r[0] - q[0], r[1] - q[1]; l = dx * dx + dy * dy
        t = max(0, min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / l)) if l else 0
        return math.hypot(p[0] - q[0] - t * dx, p[1] - q[1] - t * dy)
    return min(far(a, c, d), far(b, c, d), far(c, a, b), far(d, a, b))

def beside(points, tracks):
    """{walk: metres} for the walks that pass within NEAR of an area with these corners"""
    c = [xy(p) for p in points]; ring = list(zip(c, c[1:] + c[:1])) if len(c) > 1 else [(c[0], c[0])]
    out = {}
    for walk, track in tracks.items():
        t = [xy(p) for p in track]
        d = min(gap(a, b, e, f) for a, b in zip(t, t[1:]) for e, f in ring)
        if d <= NEAR: out[walk] = round(d)
    return out

# ---- Transport Malta ----
def listing(page):
    """the notices on the page: number, title, day, address"""
    out = []
    for href, body in re.findall(r'<a\b[^>]*href="([^"]*filestreaming\.asp\?fileid=\d+)"[^>]*>(.*?)</a>', page, re.S | re.I):
        text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", body))).strip()
        m = re.match(r"(.*?)\s*\b(\d{1,3}) of (20\d\d) \| (\d\d)/(\d\d)/(20\d\d)", text)
        if m: out.append({"no": f"{int(m[2])} of {m[3]}", "title": m[1].strip(" -"), "day": f"{m[6]}-{m[5]}-{m[4]}", "url": urljoin(LIST, html.unescape(href))})
    return out

ROCKS = re.compile(r"falling rock|rock ?fall|collaps|landslide|unstable|danger to falling|danger of falling", re.I)
SPOT = re.compile(r"(3[56])\s*[°º˚ ]\s*(\d{1,2}[.,]\d{1,4})\s*['’′´]?\s*N?\W{0,12}0?(14)\s*[°º˚ ]\s*(\d{1,2}[.,]\d{1,4})")

def corners(text):
    """positions in a notice, written as degrees and decimal minutes"""
    num = lambda s: float(s.replace(",", "."))
    out = [(int(a) + num(b) / 60, int(c) + num(d) / 60) for a, b, c, d in SPOT.findall(text) if num(b) < 60 and num(d) < 60]
    return [p for p in out if 35.78 < p[0] < 36.1 and 14.1 < p[1] < 14.62]

def read_pdf(data):
    import io
    from pypdf import PdfReader
    return "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(data)).pages)

def official(get, tracks, log):
    page = get(LIST).decode("utf-8", "replace"); rows = listing(page)
    if len(rows) < 5: raise ValueError(f"only {len(rows)} notices on the page, so its layout may have changed")
    out = []
    for r in rows:
        if r["no"] in DONE or not ROCKS.search(r["title"]): continue
        item = {"kind": "official", "from": "Transport Malta", "title": f'{r["title"]} (notice {r["no"]})', "day": r["day"], "url": r["url"]}
        try:
            spots = corners(read_pdf(get(r["url"])))
            if not spots: raise ValueError("no positions in it")
            # far-apart corners are separate areas
            areas = [[spots[0]]]
            for p in spots[1:]:
                a, b = xy(p), xy(areas[-1][-1])
                if math.hypot(a[0] - b[0], a[1] - b[1]) > 1500: areas.append([p])
                else: areas[-1].append(p)
            near = {}
            for a in areas:
                for walk, d in beside(a, tracks).items(): near[walk] = min(d, near.get(walk, d))
            log(f'notice {r["no"]}: {len(spots)} corners, {len(areas)} areas, beside {near or "no walk"}')
            if near: out.append({**item, "hikes": near})
        except Exception as e:
            log(f'notice {r["no"]} could not be measured: {e}')
            out.append({**item, "hikes": {}, "everywhere": True})
    return out

# ---- the news ----
PLACES = {
    r"ghadira|red tower|torri l-ahmar": "redtower cirkewwa qammieh towers",
    r"qammieh": "cirkewwa qammieh", r"cirkewwa|paradise bay|marfa\b": "cirkewwa qammieh towers",
    r"armier|ahrax|coral lagoon|dahlet ix-xilep|rdum il-hmar": "ahrax towers",
    r"selmun|m?gieb|imgieb|mistra\b|blata l-bajda|ghajn hadid|rdum il-bies": "selmun xemxija", r"xemxija": "xemxija",
    r"golden bay|ghajn tuffieha|qarraba": "tuffieha rabat gnejna", r"gnejna|lippija": "gnejna tuffieha kuncizzjoni rabat",
    r"fomm ir-rih": "tuffieha kuncizzjoni rabat raheb", r"majjistral|popeye village|anchor bay|manikata|rdum majjiesa": "majjistral",
    r"bingemma|victoria lines|dwejra lines": "mgarr dwejra chadwick lines", r"bahrija": "bahrijacliffs kuncizzjoni raheb bahrija rabat",
    r"ras ir-raheb": "raheb", r"migra l-ferha|migra ferha": "migra mtahleb", r"mtahleb": "mtahleb migra", r"fiddien|chadwick|qlejgha": "bahrija rabat chadwick",
    r"pembroke|qalet marku|bahar ic-caghaq|white rocks|madliena tower": "pembroke", r"top of the world|gharghur": "gharghur lines",
    r"wardija|bidnija": "wardija", r"wied il-ghasel|mosta valley|ghajn rihana": "ghasel lines",
    r"dingli": "mdina dingli fawwara", r"buskett|girgenti|laferla|clapham junction": "girgenti dingli mdina", r"fawwara": "fawwara",
    r"blue grotto|wied babu|wied iz-zurrieq": "babu fawwara", r"hagar qim|mnajdra|ghar lapsi|hamrija": "lapsi fawwara", r"wied fulija": "fulija", r"maqluba": "millieri",
    r"zonqor|xghajra|inwadar": "zonqor", r"munxar|st\.? thomas bay|san tumas|xrobb l-ghagin": "xrobb marsaxlokk",
    r"delimara|peter'?s pool|il-hofra|kalanka": "delimara marsaxlokk", r"xlendi": "dwejrag xlendi", r"dwejra(?! lines)|inland sea|fungus rock": "dwejrag sandimitri",
    r"san dimitri": "sandimitri gurdan", r"xwejni|salt ?pans|wied il-ghasri|wied il-mielah|qbajjar": "saltpans gurdan", r"marsalforn": "saltpans xaghra",
    r"hondoq": "hondoq qalacoast", r"ramla|mixta|san blas|calypso": "ramla xaghra", r"ta'? cenc|mgarr ix-xini|sanap": "cenc xlendi",
    r"dahlet qorrot|sopu": "qorrot qalacoast", r"comino|kemmuna|blue lagoon|crystal lagoon": "comino",
}
WHAT = re.compile(r"\b(rocks?|cliffs?|boulders?|caves?|arch|paths?|footpath|trail|walkway|bay|beach|coast\w*|valley|shore\w*|area|road|access|site|park)\b")
WOE = re.compile(r"collaps|rock ?fall|landslide|\bfall(ing|s|en)?\b|\bfell\b|clos(ed|es|ure|ing)\b|cordon|sealed? off|fenced? off|no[- ]entry|off[- ]limits|out of bounds|unstable|\bcrack|danger|hazard|\bunsafe|blaze|wildfire|grass fire|unexploded|blocked")
NOT = re.compile(r"\b(football|stocks?|shares|exchange|bank|court|election|sentenced|murder|homicide|drunk|overdose|airspace|missile)\b")

def plain(s):
    s = html.unescape(re.sub(r"<[^>]+>", " ", s or "")).lower()
    for a, b in zip("ħġżċàèìòù’‘`´", "hgzcaeiou''''"): s = s.replace(a, b)
    return re.sub(r"\s+", " ", s).strip()

def headlines(xml, source):
    """the stories in a feed that name a place on a walk and say something is wrong there"""
    out = []
    for it in ET.fromstring(xml).iter("item"):
        get = lambda k: (it.findtext(k) or "").strip()
        title = re.sub(r"\s+", " ", html.unescape(get("title"))).strip()
        text = plain(title) + ". " + plain(re.sub(r"the post .*? appeared first.*", "", get("description"), flags=re.S | re.I))
        if not (WHAT.search(text) and WOE.search(text)) or NOT.search(text): continue
        on = sorted({w for p, ws in PLACES.items() if re.search(r"(?<![a-z])(?:" + p + ")", text) for w in ws.split()})
        if not on: continue
        try: day = parsedate_to_datetime(get("pubDate").replace(",", ", ")).date().isoformat()
        except Exception: day = datetime.now(timezone.utc).date().isoformat()
        link = get("link")
        if link.startswith("https://"): out.append({"kind": "news", "from": source, "title": title[:160], "day": day, "url": link, "hikes": on})
    return out

# ---- put together ----
def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "MaltaHikes/1.0 (+https://github.com/chetcutijc/chetcutijean.github.io)", "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=60) as r: return r.read(8_000_000)

def check(get, old, now, log=print):
    tracks = walks(); missing = []; items = []
    if len(tracks) != 49: raise SystemExit(f"read {len(tracks)} walks from data.js, not 49")
    was = old.get("items", [])
    try: items += official(get, tracks, log)
    except Exception as e:
        log(f"Transport Malta: {e}"); missing.append("Transport Malta"); items += [i for i in was if i["kind"] == "official"]
    news = {i["url"]: i for i in was if i["kind"] == "news"}
    for name, url in FEEDS.items():
        try:
            got = headlines(get(url), name); log(f"{name}: {len(got)} about a walk")
            for i in got: news[i["url"]] = i
        except Exception as e: log(f"{name}: {e}"); missing.append(name)
    since = (now - timedelta(days=KEEP)).date().isoformat()
    items += sorted((i for i in news.values() if i["day"] >= since), key=lambda i: i["day"], reverse=True)
    return {"checked": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "missing": missing, "items": items}

def main():
    now = datetime.now(timezone.utc).replace(microsecond=0)
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    new = check(fetch, old, now)
    if len(new["missing"]) == 1 + len(FEEDS): sys.exit("nothing could be read, so the file stays as it was")
    same = all(old.get(k) == new[k] for k in ("missing", "items"))
    last = datetime.fromisoformat(old["checked"].replace("Z", "+00:00")) if old.get("checked") else None
    if same and last and now - last < timedelta(hours=20): print("nothing new, checked", old["checked"]); return
    OUT.write_text(json.dumps(new, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(len(new["items"]), "items,", "missing:", new["missing"] or "nothing")

if __name__ == "__main__": main()
