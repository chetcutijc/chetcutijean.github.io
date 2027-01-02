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
| `notices.json` | new closures and falling rocks, written by a job on GitHub |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen and offline use |
| `tools/` | tests and the scripts that make `map.json` and `notices.json` |

The font comes from `../lib/` and the GPX files from `../garmin/`. The iPhone app in `../hikes-app/` uses these same files.

## What it uses

- **Forecast:** [open-meteo.com](https://open-meteo.com/), hour by hour for three spots, free for non-commercial use, no key. Fetched when the page opens if the last one is over an hour old, and on Refresh.
- **Notices:** `.github/workflows/hike-notices.yml` runs `tools/notices.py` twice a day. It reads Transport Malta’s local notices to mariners, where falling-rock areas are published, and measures each new area against every track. It also looks in Newsbook’s and MaltaToday’s feeds for headlines about a place on a walk. If a source can’t be read, the page says so.
- **Map:** OpenStreetMap as of 27 March 2026, with heights from the Copernicus surface model. Nobody has walked these exact lines to check them.

## What it keeps

The plan, packing ticks, walks done and the last forecast stay in the browser, under keys that start with `hikes-`. None of it leaves the phone, your position included, and there is no sign-in. On an iPhone each Home Screen icon has its own storage, so a plan made in one doesn’t show in another.

## Changing things

- **A walk’s words or stops:** edit its line in `data.js`.
- **A walk’s track:** change `t` in `data.js`, its GPX in `../garmin/`, and the name list in `../garmin/index.html`.
- **A file the page needs offline:** add it to `FILES` in `sw.js`. Changes show the second time the page is opened, because it opens from its saved copy first.
- **The map:** `python tools/make_map.py malta-latest.osm.pbf heights.npy`.
- **Once a new official area is worked into the routes:** add its notice number to `DONE` in `tools/notices.py`.

Tests: `node tools/route.test.js` walks all 49 hikes with made-up GPS, and `python tools/notices_test.py` checks the notices without the network.
