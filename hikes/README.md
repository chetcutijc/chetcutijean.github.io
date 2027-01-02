# Malta Hikes

49 walks in Malta, Gozo and Comino: pick one, see what the weather does in the hours you’d be out, plan lunch, and follow the route on a live map that works without signal.

Live at https://chetcutijc.github.io/chetcutijean.github.io/hikes/. Add `#selmun` (or any id from `data.js`) to open a walk.

## The files

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | the page |
| `app.js` | areas, hikes, plan, lunch and bag |
| `data.js` | the walks and the lunches |
| `route.js` | works out where you are on a route and whether you strayed |
| `live.js`, `chart.js` | the live map screen, and how the map is drawn |
| `outside.js` | the forecast and new notices |
| `map.json` | the offline map |
| `notices.json` | closures in the news and new official areas, written by a job on GitHub |
| `official.json` | falling-rock areas Transport Malta published after the routes were checked, kept by hand |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen and offline use |
| `tools/` | tests and the scripts that make `map.json` and `notices.json` |

The font comes from `../lib/` and the GPX files from `../garmin/`. The iPhone app in `../hikes-app/` uses these same files.

## What it uses

- **Forecast:** [open-meteo.com](https://open-meteo.com/), hour by hour for three spots, free for non-commercial use, no key. Fetched when the page opens if the last one is over an hour old, and on Refresh.
- **News of closures:** `.github/workflows/hike-notices.yml` runs `tools/notices.py` four times a day. It reads the feeds of Newsbook, Times of Malta, TVM News, Lovin Malta and Gozo News for headlines that name a place on a walk and say that something fell, closed or is dangerous there. If a feed can’t be read, the page says so.
- **Official falling-rock areas:** Transport Malta publishes them as [local notices to mariners](https://www.transport.gov.mt/maritime/notices-to-mariners/local-notice-to-mariners-2336). Its website turns automatic checks away, so someone has to look. Notices 205 and 213 of 2026 are built into the routes. For a newer one, save its text, run `python tools/notices.py measure notice.txt` to see which walks it touches, and add it to `official.json`. Change `looked` each time you check.
- **Map:** OpenStreetMap as of 27 March 2026, with heights from the Copernicus surface model. Nobody has walked these exact lines to check them.

## What it keeps

The plan, packing ticks, walks done and the last forecast stay in the browser, under keys that start with `hikes-`. None of it leaves the phone, your position included, and there is no sign-in. On an iPhone each Home Screen icon has its own storage, so a plan made in one doesn’t show in another.

## Changing things

- **A walk’s words or stops:** edit its line in `data.js`.
- **A walk’s track:** change `t` in `data.js`, its GPX in `../garmin/`, and the name list in `../garmin/index.html`.
- **A file the page needs offline:** add it to `FILES` in `sw.js`. Changes show the second time the page is opened, because it opens from its saved copy first.
- **The map:** `python tools/make_map.py malta-latest.osm.pbf heights.npy`.
- **Once a new official area is worked into the routes:** take it out of `official.json`.

Tests: `node tools/route.test.js` walks all 49 hikes with made-up GPS, and `python tools/notices_test.py` checks the notices without the network.
