/*
  The page: pick an area, a hike, a day and a start time, keep a plan, choose lunch and pack for it.

  data.js     the hikes and the lunches            outside.js  the forecast and new notices
  route.js    where you are on a route             chart.js    the live map's drawing
  live.js     the live map screen                  sw.js       keeps it all for use without signal

  Everything you save stays in this browser, under keys that start with "hikes-".
*/
const $ = (id) => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const WORD = ['Good to go', 'Think twice', 'Skip'];
const HOLIDAYS = ['09-08', '09-21', '12-08', '12-13', '12-25', '01-01'];   // the ones that end hunting at 13:00
const BLAZE = ['#c2145c', '#1d4fc4', '#137a48', '#c24a00', '#7a2fc0', '#0f2730', '#7d5600'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LUNCH = Trail.LUNCH;
const hikeOf = (id) => H.find((h) => h.id === id), inside = (area) => H.filter((h) => h.area === area), areaName = (id) => AREA.find((a) => a[0] === id)[1], lunchAt = (h) => h.w.find((w) => w[2]);

/* ---- what is saved ---- */
// The iPhone app keeps its own copy too, because iOS may clear a web view's storage.
const store = {
  get(k) { try { const v = localStorage.getItem('hikes-' + k); return JSON.parse(v ?? (window.Phone && window.Phone.kept && window.Phone.kept[k]) ?? 'null'); } catch { return null; } },
  set(k, v) {
    const text = v === null || v === undefined ? null : JSON.stringify(v);
    try { if (window.Phone && window.Phone.keep) window.Phone.keep(k, text); } catch { /* the browser copy still counts */ }
    try { text === null ? localStorage.removeItem('hikes-' + k) : localStorage.setItem('hikes-' + k, text); return true; } catch { $('msg').textContent = 'This browser won’t save anything, so your plan and walks go when you close the page.'; return false; }
  },
};

/* ---- dates, daylight and hunting ---- */
const two = (n) => String(n).padStart(2, '0'), key = (y, m, d) => y + '-' + two(m) + '-' + two(d), cut = (k) => k.split('-').map(Number);
const utc = (k) => { const [y, m, d] = cut(k); return Date.UTC(y, m - 1, d); }, weekday = (k) => new Date(utc(k)).getUTCDay();
const add = (k, n) => { const t = new Date(utc(k) + n * 864e5); return key(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
const nice = (k) => { const [, m, d] = cut(k); return DAY[weekday(k)] + ' ' + d + ' ' + MONTH[m - 1]; }, isDay = (k) => /^\d{4}-\d\d-\d\d$/.test(k || '');
// Malta's own clock, wherever the phone is set to
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Malta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const local = (t = Date.now()) => { const p = Object.fromEntries(clock.formatToParts(t).map((x) => [x.type, x.value])); return { day: p.year + '-' + p.month + '-' + p.day, min: +p.hour * 60 + +p.minute }; };
const today = () => local().day, hm = (t) => { t = Math.round(t); return two(Math.floor(t / 60)) + ':' + two(t % 60); }, stamp = (t) => { const l = local(t); return (l.day === today() ? '' : nice(l.day) + ', ') + hm(l.min); };
const span = (t) => { t = Math.round(t); const h = Math.floor(t / 60), m = t % 60; return h ? (m ? h + ' h ' + two(m) : h + ' h') : m + ' min'; };
const lastSunday = (y, m) => { const d = new Date(Date.UTC(y, m, 0)); return key(y, m, d.getUTCDate() - d.getUTCDay()); };
// sunrise and sunset in Malta, in minutes after midnight (NOAA's formula, good to a minute or two)
const sun = (k) => {
  const [y] = cut(k), r = Math.PI / 180, { sin, cos, tan, acos } = Math, n = (utc(k) - Date.UTC(y, 0, 1)) / 864e5, g = 2 * Math.PI / 365 * n;
  const eq = 229.18 * (0.000075 + 0.001868 * cos(g) - 0.032077 * sin(g) - 0.014615 * cos(2 * g) - 0.040849 * sin(2 * g));
  const dc = 0.006918 - 0.399912 * cos(g) + 0.070257 * sin(g) - 0.006758 * cos(2 * g) + 0.000907 * sin(2 * g) - 0.002697 * cos(3 * g) + 0.00148 * sin(3 * g);
  const ha = acos(cos(90.833 * r) / (cos(35.93 * r) * cos(dc)) - tan(35.93 * r) * tan(dc)) / r, off = k >= lastSunday(y, 3) && k < lastSunday(y, 10) ? 120 : 60;
  return { up: 720 - 4 * (14.38 + ha) - eq + off, down: 720 - 4 * (14.38 - ha) - eq + off };
};
const total = (h) => h.min + LUNCH;
const guns = (h, k) => {
  const m = cut(k)[1], s = sun(k), holiday = HOLIDAYS.includes(k.slice(5));
  if (m > 1 && m < 9) return { text: m < 4 ? 'The bird season is closed.' : m < 6 ? 'The bird season is closed, apart from a short spring season that can run from mid-April to early May.' : 'The bird season is closed until 1 September, but rabbit hunting can be open.' };
  let b = weekday(k) === 0 || holiday ? 780 : s.down + 120; if (h.park) b = Math.min(b, weekday(k) === 3 || holiday ? 600 : 720);
  return { a: s.up - 120, b, all: b > s.down, text: b > s.down ? 'Legal all day, up to two hours after sunset.' : 'Legal until ' + hm(b) + (h.park ? ' in the park.' : ', then it stops.') };
};

/* ---- what the day means for a hike ---- */
let F = null, N = null, PLAN = null, WALKS = [], TICKS = new Set(), LIVE = null, touched = false, fetching = false;   // LIVE: a walk you stopped following half way
const notes = (h) => N ? N.items.filter((n) => h.id in n.hikes && n.day >= add(today(), n.official ? -120 : -45)) : [];
const judge = (h, k, start) => {
  const end = start + total(h), w = Outside.during(F, h.area, k, start, end), s = sun(k), left = s.down - end, say = []; let v = 0;
  const worse = (n, t, first) => { v = Math.max(v, n); first ? say.unshift(t) : say.push(t); };
  if (w) {
    const wet = w.mm >= 0.5 || w.rain >= 40, when = w.rain === null || w.rain < 40 ? '' : w.soaked ? ' most of the way' : ' around ' + hm(w.at * 60);
    if (w.storm) worse(2, 'Thunderstorms are forecast while you’d be out.');
    else if (wet && h.wet === 2) worse(2, 'Rain is likely' + when + ', and the coast path is bare clay.');
    else if (wet && h.wet) worse(1, 'Rain is likely' + when + ', so expect mud on the dirt paths.');
    else if (wet) worse(1, 'Rain is likely' + when + ', but it is mostly road underfoot.');
    else if (w.before >= 2 && h.wet === 2) worse(1, 'Dry, but the clay may still be slick from earlier rain.');
    if (w.gust >= 75) worse(2, 'Gusts reach ' + w.gust + ' km/h, too much for a cliff or a ridge.'); else if (w.gust >= 50) worse(1, 'Gusts reach ' + w.gust + ' km/h, so stay back from the edge.');
    if (w.fog) worse(1, 'Fog is forecast, so the cliff edge can be hard to see.');
    if (w.hi >= 29) worse(1, 'It reaches ' + w.hi + '° while you walk. Start at first light.');
  }
  for (const n of notes(h)) if (n.official) { worse(1, 'There’s a new official notice about this walk, see below.', true); break; }
  if (left < 0) worse(2, 'You would finish ' + span(-left) + ' after sunset.', true); else if (left < 45) worse(1, 'Only ' + span(left) + ' of light left at the end.', true);
  if (!w && !v) return { v: -1, say: 'No forecast for this day yet, so this only checks the daylight.' };
  return { v, w, say: say.length ? say.join(' ') : 'Dry, and the wind is manageable.' };
};
// the nearest other start on the same day that turns the verdict to "Good to go"
const better = (h, k, start) => { const [lo, hi] = limits(k), from = k === today() ? Math.max(lo, local().min + 15) : lo; let best = null; for (let t = Math.ceil(from / 30) * 30; t <= hi; t += 30) if (judge(h, k, t).v === 0 && (best === null || Math.abs(t - start) < Math.abs(best - start))) best = t; return best; };
const wind = (w) => 'gusts ' + w.gust + ' km/h' + (w.wind ? ' from ' + w.wind : '');
const weather = (w) => w ? w.sky + ', ' + w.hi + '°, ' + (w.rain === null ? w.mm + ' mm of rain' : w.rain + '% chance of rain') + ', ' + wind(w) + '.' : '';

/* ---- where you are on the page: lv 0 the islands, 1 an area, 2 a hike ---- */
const S = { lv: 0, area: null, id: null, day: '', start: 630 };
const cur = () => hikeOf(S.id), limits = (k = S.day) => { const s = sun(k); return [Math.ceil((s.up - 60) / 15) * 15, Math.floor((s.down - 60) / 15) * 15]; };

/* ---- the small map ---- */
const NS = 'http://www.w3.org/2000/svg', map = $('map'), g = $('g'), px = (la, lo) => [(lo - 14.38) * 9014, (35.94 - la) * 11095];
for (const c of ['far', 'shore', 'shade', 'land']) g.querySelector('.' + c).setAttribute('d', LAND);
const along = (h, km) => {   // the point this many km along the track
  let left = km / h.km * h.run[h.run.length - 1], i = 1; while (i < h.run.length - 1 && h.run[i] < left) i++;
  const a = h.pts[i - 1], b = h.pts[i], f = (left - h.run[i - 1]) / (h.run[i] - h.run[i - 1] || 1); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
};
const sign = (text, say, cls, go) => { const b = make('button', 'sign ' + cls); b.type = 'button'; b.append(make('b', '', text)); b.setAttribute('aria-label', say); b.onclick = go; $('pins').append(b); return b; };
for (const h of H) {
  h.pts = Trail.decode(h.t).map(([la, lo]) => px(la, lo)); h.run = [0]; h.pts.forEach((p, i) => { if (i) h.run.push(h.run[i - 1] + Math.hypot(p[0] - h.pts[i - 1][0], p[1] - h.pts[i - 1][1])); });
  h.d = 'M' + h.pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'); h.path = document.createElementNS(NS, 'path'); h.path.setAttribute('d', h.d); g.append(h.path);
}
// where each area's sign may point
const AT = { marfa: [[35.983, 14.325]], selmun: [[35.965, 14.397]], golden: [[35.932, 14.339]], bahrija: [[35.887, 14.336]], lines: [[35.932, 14.462], [35.938, 14.45]], dingli: [[35.85, 14.382]], zurrieq: [[35.818, 14.447]], marsaskala: [[35.852, 14.548], [35.835, 14.55]], gozow: [[36.088, 14.236], [36.074, 14.19]], gozoe: [[36.048, 14.325], [36.03, 14.33]], comino: [[36.013, 14.347]] };
const areas = AREA.map(([id, n, s]) => {
  const mine = inside(id), el = sign(s, 'Show hikes in ' + n, 'a', () => go(1, id)); el.append(make('span', '', mine.length));
  mine.forEach((h, i) => {
    h.b = BLAZE[i % BLAZE.length]; h.path.style.setProperty('--b', h.b); h.el = sign(h.sign, 'Show ' + h.n, 'h', () => go(2, id, h.id)); h.el.style.setProperty('--b', h.b); h.gap = 3;
    h.ps = (h.loop ? [0.5, 0.35, 0.65, 0.2, 0.8, 0.1] : [0.5, 0.35, 0.65, 0.2, 0.8, 0.95, 0.05]).map((f) => along(h, h.km * f));
  });
  return { id, n, hikes: mine, el, gap: 2, ps: AT[id].map((p) => px(...p)) };
});
let V = null, W = 0, Q = 0, raf = 0, tags = [];
const fit = (p, [t, r, b, l], most = 1.3) => {
  const x = p.map((q) => q[0]), y = p.map((q) => q[1]), x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y);
  const s = Math.min((W - l - r) / (x1 - x0), (Q - t - b) / (y1 - y0), most); return { s, x: (x0 + x1) / 2 + (r - l) / 2 / s, y: (y0 + y1) / 2 + (b - t) / 2 / s };
};
const target = () => {
  const k = W > 560 ? 40 : 0;
  if (S.lv === 2) return fit(cur().pts, [66 + k / 2, 46 + k, 40 + k, 46 + k], k ? 1.9 : 1.3);
  if (S.lv === 1) return fit(inside(S.area).flatMap((h) => h.pts), [66 + k / 2, 40 + k, 36 + k, 40 + k], 0.9);
  return fit([px(36.085, 14.18), px(35.8, 14.582)], W > 560 ? [40, 40, 40, 40] : [12, 14, 12, 14]);
};
const on = (p, v = V) => [(p[0] - v.x) * v.s + W / 2, (p[1] - v.y) * v.s + Q / 2];
// picks a side and an anchor for each label so they stay clear of each other, the buttons and the track
const settle = (v, list, sides, line) => {
  const put = [[W - 196, Q - 22, 196, 22]]; if (!$('out').hidden) put.push([12, 12, $('out').offsetWidth, 44]);
  const many = sides.length > 2, dots = line.map((p) => on(p, v)), marks = many ? list.map((t) => on(t.ps[0], v)) : [];
  for (const t of many ? [...list].sort((a, b) => a.rank - b.rank) : list) {
    t.el.hidden = false; const w = t.el.offsetWidth, h = t.el.offsetHeight; let best = null;
    t.ps.forEach((p, n) => {
      const [x, y] = on(p, v);
      for (const s of sides) {
        const a = s === 'l' ? x - t.gap - w : s === 'r' ? x + t.gap : x - w / 2, b = s === 't' ? y - t.gap - h : s === 'b' ? y + t.gap : y - h / 2;
        const A = Math.max(6, Math.min(W - w - 6, a)), B = Math.max(4, Math.min(Q - h - 4, b)); let c = n * 5 + (Math.abs(a - A) + Math.abs(b - B)) * 4, bad = 0;
        for (const r of put) bad += Math.max(0, Math.min(A + w + 4, r[0] + r[2]) - Math.max(A - 4, r[0])) * Math.max(0, Math.min(B + h + 3, r[1] + r[3]) - Math.max(B - 3, r[1])) * 0.6;
        for (const q of dots) if (q[0] > A - 3 && q[0] < A + w + 3 && q[1] > B - 3 && q[1] < B + h + 3) c += 1.6;
        for (const q of marks) if (q[0] > A - 7 && q[0] < A + w + 7 && q[1] > B - 7 && q[1] < B + h + 7) bad += 70;
        c += bad; if (!best || c < best.c) best = { c, bad, p, s, A, B, x, y };
      }
    });
    t.p = best.p; t.dx = best.A - best.x; t.dy = best.B - best.y; t.el.classList.toggle('l', best.s === 'l');
    // a stop that has no room on the map keeps its dot, and its name stays in the list
    if (many && t.rank && best.bad > 30) t.el.hidden = true; else put.push([best.A, best.B, w, h]);
  }
};
const draw = () => {
  g.setAttribute('transform', 'translate(' + (W / 2 - V.x * V.s) + ' ' + (Q / 2 - V.y * V.s) + ') scale(' + V.s + ')');
  const o = 3 / V.s; g.querySelector('.shade').setAttribute('transform', 'translate(' + o + ' ' + 1.6 * o + ')');
  for (const t of S.lv === 0 ? areas : S.lv === 1 ? inside(S.area) : tags) { const [x, y] = on(t.p || t.ps[0]); t.el.style.transform = 'translate(' + (x + (t.dx || 0)) + 'px,' + (y + (t.dy || 0)) + 'px)'; if (t.dot) t.dot.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
};
const thin = (p) => { const n = Math.ceil(p.length / 160); return p.filter((q, i) => i % n === 0); };
const arrange = (v) => {
  if (S.lv === 0) settle(v, areas, ['l', 'r'], H.flatMap((h) => h.pts.filter((p, i) => i % 14 === 0)));
  else if (S.lv === 1) settle(v, inside(S.area), ['r', 'l'], inside(S.area).flatMap((h) => thin(h.pts)));
  else settle(v, tags, ['r', 'l', 't', 'b'], thin(cur().pts));
};
const fly = () => {
  if (!W || !Q) return; cancelAnimationFrame(raf); $('me').className = ''; const to = target(); arrange(to); if (!V) { V = to; draw(); return; }
  const a = V, t0 = performance.now(), T = still ? 0 : 850;
  const step = (now) => {
    const u = T ? Math.min(1, Math.max(0, (now - t0) / T)) : 1, e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(2 - 2 * u, 3) / 2, s = Math.exp(Math.log(a.s) + Math.log(to.s / a.s) * e);
    const k = Math.abs(a.s - to.s) < 1e-6 ? e : (1 / a.s - 1 / s) / (1 / a.s - 1 / to.s); V = { s, x: a.x + (to.x - a.x) * k, y: a.y + (to.y - a.y) * k }; draw();
    if (u < 1) raf = requestAnimationFrame(step); else if (S.lv === 2 && !still) stroll();
  };
  raf = requestAnimationFrame(step);
};
const stroll = () => {   // a dot runs round the route once
  const p = cur().path, L = p.getTotalLength(), me = $('me'), t0 = performance.now(); me.className = 'go';
  const step = (now) => { const u = Math.min(1, Math.max(0, (now - t0) / 3200)), q = p.getPointAtLength(L * u), [x, y] = on([q.x, q.y]); me.style.transform = 'translate(' + x + 'px,' + y + 'px)'; if (u < 1) raf = requestAnimationFrame(step); else me.className = ''; };
  raf = requestAnimationFrame(step);
};
const label = () => {
  for (const t of tags) { t.dot.remove(); t.el.remove(); } tags = []; const h = cur(); if (!h) return;
  tags = h.w.map((w, i) => { const dot = make('i', 'dot' + (w[2] ? ' eat' : '')), el = make('span', 'tag'); el.append(make('b'), make('span', '', w[1])); $('pins').append(dot, el); return { ps: [along(h, w[0])], dot, el, gap: 11, km: w[0], rank: !i || w[2] ? 0 : i === h.w.length - 1 ? 1 : 2 }; });
};

/* ---- the lists ---- */
const row = (name, right, left, go) => { const b = make('button', 'row'); b.type = 'button'; b.append(make('b', '', name), make('strong', '', right), make('span', '', left), make('em')); b.onclick = go; return b; };
const kms = (n) => n.toFixed(1) + ' km', paint = (em, v, t) => { em.className = 'v' + v; em.textContent = t; };
for (const a of areas) {
  const k = a.hikes.map((h) => h.km); a.row = row(a.n, k.length > 1 ? k.length + ' hikes' : '1 hike', k.length > 1 ? Math.min(...k).toFixed(1) + ' to ' + kms(Math.max(...k)) : kms(k[0]), () => go(1, a.id));
  for (const h of a.hikes) { h.row = row(h.n, span(h.min), kms(h.km) + ', ' + h.up + ' m up' + (h.loop ? '' : ', one way'), () => go(2, a.id, h.id)); const i = make('i'); h.row.firstChild.prepend(i); i.style.setProperty('--b', h.b); }
}
const lists = () => { $('lt').textContent = S.lv ? areaName(S.area) : 'Pick an area'; $('up0').hidden = !S.lv; $('rows').replaceChildren(...(S.lv ? inside(S.area) : areas).map((x) => x.row)); };
const rate = () => {
  for (const a of areas) {
    let good = 0, none = 0;
    for (const h of a.hikes) {
      const v = judge(h, S.day, S.start).v, mine = h.id === S.id, done = WALKS.some((w) => w.hike === h.id); if (v === 0) good++; if (v < 0) none++;
      h.row.setAttribute('aria-pressed', mine); paint(h.row.lastChild, v, v < 0 ? 'No forecast' : WORD[v]);
      h.el.classList.toggle('v1', v === 1); h.el.classList.toggle('v2', v === 2); h.el.classList.toggle('done', done); h.el.classList.toggle('in', h.area === S.area); h.path.setAttribute('class', 'r' + (h.area === S.area ? ' in' : '') + (mine ? ' on' : ''));
    }
    const n = a.hikes.length; if (none === n) paint(a.row.lastChild, -1, 'No forecast'); else paint(a.row.lastChild, good ? 0 : 1, good === n ? (n > 1 ? 'All good to go' : WORD[0]) : good ? good + ' good to go' : 'Think twice');
  }
};

/* ---- the chosen hike on the chosen day ---- */
const when = (h, km, from = S.start) => from + km / h.km * h.min + (km > lunchAt(h)[0] ? LUNCH : 0);
const out = (url) => { const a = make('a', '', new URL(url).hostname.replace(/^www\./, '')); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
const show = () => {
  rate(); strip(); wx(); const h = cur(); if (!h) return;
  const s = sun(S.day), G = guns(h, S.day), end = S.start + total(h), A = Math.floor((s.up - 50) / 60) * 60, B = Math.ceil((s.down + 70) / 60) * 60, pc = (t) => (t - A) / (B - A) * 100 + '%';
  const [lo, hi] = limits(), r = $('start'); r.min = lo; r.max = hi; r.value = S.start; r.setAttribute('aria-valuetext', hm(S.start) + ', back at ' + hm(end)); $('t0').textContent = hm(S.start); $('t1').textContent = hm(end);
  const sky = $('sky'); sky.A = A; sky.B = B;
  sky.style.background = 'linear-gradient(90deg,' + [['#14294a', A], ['#14294a', s.up - 55], ['#a8506f', s.up - 18], ['#f5ab72', s.up + 4], ['#b9e0ec', s.up + 60], ['#7cc6e3', (s.up + s.down) / 2], ['#b9e0ec', s.down - 75], ['#f8bb62', s.down - 8], ['#a8506f', s.down + 18], ['#14294a', s.down + 55], ['#14294a', B]].map((c) => c[0] + ' ' + pc(c[1])) + ')';
  $('up').textContent = 'Sunrise ' + hm(s.up); $('up').style.left = 'calc(' + pc(s.up) + ' + 6px)'; $('down').textContent = 'Sunset ' + hm(s.down); $('down').style.right = 'calc(' + (100 - parseFloat(pc(s.down))) + '% + 6px)';
  const w = $('walk').style; w.left = pc(S.start); w.width = total(h) / (B - A) * 100 + '%'; const e = $('eat').style; e.left = (lunchAt(h)[0] / h.km * h.min) / total(h) * 100 + '%'; e.width = LUNCH / total(h) * 100 + '%';
  const q = $('guns'); q.hidden = G.a === undefined; if (!q.hidden) { const a = Math.max(A, G.a), b = Math.min(B, G.b); q.style.left = pc(a); q.style.width = (b - a) / (B - A) * 100 + '%'; q.textContent = G.all ? 'Hunting legal all day' : 'Hunting until ' + hm(G.b); }
  // rain chance, hour by hour
  const chance = Outside.hours(F, h.area, S.day), drops = []; for (let t = A; t < B; t += 60) { const i = make('i'); i.style.height = (chance && chance[t / 60] >= 10 ? chance[t / 60] : 0) + '%'; drops.push(i); } $('drops').replaceChildren(...drops); $('drops').className = q.hidden ? '' : 'gun';
  const ticks = []; for (let i = A + 60; i < B; i += B - A > 780 ? 180 : 120) { const t = make('i', '', hm(i)); t.style.left = pc(i); ticks.push(t); } $('hours').replaceChildren(...ticks);
  const over = G.a === undefined ? 0 : Math.max(0, Math.min(G.b, end) - Math.max(G.a, S.start)), left = s.down - end, peak = chance ? Math.max(0, ...chance.slice(A / 60, B / 60).filter((x) => x !== null)) : 0;
  $('light').textContent = (left >= 0 ? span(left) + ' of light to spare. ' : 'The last ' + span(-left) + ' is after sunset. ') + (peak >= 10 ? 'The blue bars are the chance of rain, up to ' + Math.round(peak) + '%. ' : '') + (G.a === undefined || h.safe ? '' : over < 1 ? 'You miss hunting hours completely.' : over >= total(h) - 1 ? 'The whole walk is inside hunting hours.' : 'The first ' + span(over) + ' is inside hunting hours.');
  const list = h.loop ? [...h.w, [h.km, 'Back at the start']] : h.w;
  $('stops').replaceChildren(...list.map((p) => { const li = make('li'), d = make('div', '', p[1]); if (p[2]) d.append(make('small', '', '45 minutes for lunch')); li.append(make('b', '', hm(when(h, p[0]))), d, make('span', '', p[0] ? kms(p[0]) : '')); return li; }));
  for (const x of tags) x.el.firstChild.textContent = hm(when(h, x.km));
  const j = judge(h, S.day, S.start); $('say').replaceChildren(make('b', '', j.v < 0 ? 'No verdict yet.' : WORD[j.v] + '.'), ' ' + j.say + (j.w ? ' ' + weather(j.w) : ''));
  const t = j.v > 0 && S.day >= today() ? better(h, S.day, S.start) : null; $('sooner').hidden = t === null; if (t !== null) { $('sooner').textContent = 'Good to go if you start at ' + hm(t); $('sooner').onclick = () => { touched = true; setStart(t); }; }
  const list2 = notes(h); $('note').hidden = !list2.length;
  $('note').replaceChildren(...list2.slice(0, 5).map((n) => { const li = make('li'), m = n.hikes[h.id]; li.append(make('b', '', n.official ? 'Official notice, ' : 'In the news, '), nice(n.day) + ': ' + n.title + (/[.!?]$/.test(n.title) ? ' ' : '. ') + (n.official ? 'The area is ' + (m ? m + ' m from' : 'on') + ' this route. ' : '')); if (n.url) li.append(out(n.url)); return li; }));
  const same = PLAN && PLAN.hike === h.id && PLAN.day === S.day && PLAN.start === S.start; $('take').disabled = !!same; $('take').textContent = same ? 'This is the plan' : PLAN && PLAN.hike === h.id && PLAN.day >= today() ? 'Update the plan to ' + nice(S.day) + ', ' + hm(S.start) : 'Make this the plan';
  const soon = S.day === today(); $('take').className = soon && same ? '' : 'main'; $('follow').className = soon && same ? 'main' : '';
};
const about = () => {
  const h = cur(); $('hike').hidden = !h; map.className = 'z' + S.lv; const o = $('out'); o.hidden = !S.lv; o.textContent = S.lv === 2 ? 'All of ' + AREA.find((a) => a[0] === S.area)[2] : 'All areas';
  g.querySelector('.case').setAttribute('d', h ? h.d : S.lv ? inside(S.area).map((x) => x.d).join('') : 'M0 0'); if (!h) return; const G = guns(h, S.day);
  $('name').textContent = h.n; $('why').textContent = h.why; $('gpx').href = '../garmin/#' + h.id; $('warn').hidden = !h.warn; $('warn').replaceChildren(make('b', '', 'Watch out. '), h.warn || '');
  $('facts').replaceChildren(...[['Start', h.start], ['Underfoot', h.ground], ['Stove', h.stove], ['Hunters', h.safe || G.text]].map(([a, b]) => { const d = make('div'); d.append(make('dt', '', a), make('dd', '', b)); return d; }));
  // the climb, drawn from heights packed one letter per sample
  const v = [...h.e].map((c) => (c.charCodeAt(0) - 40) * 3), top = Math.max(...v), m = Math.max(60, top) * 1.45, y = (u) => 100 - u / m * 100 - 6, at = (km) => { const x = Math.min(v.length - 1, km / h.km * (v.length - 1)), i = Math.floor(x); return v[i] + ((v[i + 1] ?? v[i]) - v[i]) * (x - i); };
  const svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); svg.setAttribute('viewBox', '0 0 ' + (v.length - 1) + ' 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true'); p.setAttribute('d', 'M-1 110L-1 ' + y(v[0]) + v.map((u, i) => 'L' + i + ' ' + y(u).toFixed(1)).join('') + 'L' + v.length + ' ' + y(v[v.length - 1]) + 'L' + v.length + ' 110Z'); svg.append(p);
  $('hills').replaceChildren(svg, make('span', '', h.up + ' m of climbing, highest point ' + top + ' m'), ...h.w.map((w) => { const i = make('i', w[2] ? 'eat' : ''); i.style.left = Math.max(2, Math.min(98, w[0] / h.km * 100)) + '%'; i.style.top = Math.min(90, y(at(w[0]))).toFixed(1) + '%'; return i; }));
};
const logs = () => {
  $('count').textContent = H.filter((x) => WALKS.some((w) => w.hike === x.id)).length + ' of ' + H.length + ' walked'; const h = cur(); if (!h) return;
  const k = S.day < today() ? S.day : today(), mine = WALKS.filter((w) => w.hike === h.id).sort((a, b) => a.day < b.day ? 1 : -1); $('did').hidden = mine.some((w) => w.day === k); $('did').textContent = k === today() ? 'Mark as walked today' : 'Mark as walked ' + nice(k);
  $('log').replaceChildren(...mine.map((w) => { const li = make('li', '', 'Walked ' + nice(w.day) + ' ' + cut(w.day)[0] + (w.km ? ', ' + kms(w.km) + (w.mins ? ' in ' + span(w.mins) : '') : '')), b = make('button', 'bare', 'Undo'); b.type = 'button'; b.onclick = () => { WALKS = WALKS.filter((x) => x !== w); store.set('walks', WALKS); show(); logs(); }; li.append(b); return li; }));
};
// the line under the days: nine to five, where the open hike is
const wx = () => {
  const h = cur(), w = Outside.during(F, h ? h.area : 'golden', S.day, 540, 1020);
  $('wx').textContent = w ? weather(w) + ' Checked ' + stamp(F.at) + '.' : F ? 'The forecast for ' + nice(S.day) + ' isn’t out yet. It reaches ten days ahead.' : fetching ? 'Loading the forecast…' : 'No forecast yet. Tap Refresh when you have signal.';
};
const days = () => {
  const t = today(), w = [0, 1, 2, 3, 4, 5, 6].map((n) => add(t, n)).filter((k) => weekday(k) % 6 === 0); w.forEach((k, i) => { const b = $('d' + i); b.textContent = nice(k); b.setAttribute('aria-pressed', S.day === k); b.onclick = () => { touched = true; setDay(k); }; });
  $('day').value = S.day; $('day').classList.toggle('on', !w.includes(S.day)); wx();
};

/* ---- moving between the islands, an area and a hike ---- */
const to = (id) => { if (innerWidth < 900) $(id).scrollIntoView({ behavior: still ? 'auto' : 'smooth' }); };
const go = (lv, area, id) => { touched = true; S.lv = lv; S.area = area || null; S.id = id || null; label(); lists(); about(); show(); logs(); kitchen(); fly(); to(lv === 2 ? 'hike' : 'list'); };
$('out').onclick = () => S.lv === 2 ? go(1, S.area) : go(0); $('up0').onclick = () => go(0);
const setStart = (t) => { const [lo, hi] = limits(); S.start = Math.max(lo, Math.min(hi, Math.round(t / 15) * 15)); store.set('start', S.start); show(); };
const setDay = (k) => { S.day = k; days(); about(); setStart(S.start); logs(); };
$('day').onchange = (e) => { if (isDay(e.target.value)) { touched = true; setDay(e.target.value); } };
$('less').onclick = () => setStart(S.start - 15); $('more').onclick = () => setStart(S.start + 15); $('start').oninput = (e) => setStart(+e.target.value);
{ const sky = $('sky'); let grab = null; const at = (e) => { const r = sky.getBoundingClientRect(); return sky.A + (e.clientX - r.left) / r.width * (sky.B - sky.A); };
  sky.onpointerdown = (e) => { const t = at(e), d = total(cur()); grab = t >= S.start && t <= S.start + d ? t - S.start : d / 2; sky.setPointerCapture(e.pointerId); setStart(t - grab); };
  sky.onpointermove = (e) => { if (grab !== null) setStart(at(e) - grab); }; sky.onpointerup = sky.onpointercancel = () => { grab = null; }; }

/* ---- the plan ---- */
const meal = () => PLAN && MEAL.find((m) => m.id === PLAN.meal) || null, coming = () => PLAN && hikeOf(PLAN.hike) && PLAN.day >= today() ? PLAN : null, low = (n) => /^(Ħ|Maltese)/.test(n) ? n : n[0].toLowerCase() + n.slice(1);
const strip = () => {
  const live = LIVE, over = live && live.state.phase === 'done', p = coming(), h = live ? hikeOf(live.hike) : p && hikeOf(p.hike), m = meal(); $('popen').hidden = !h; $('pfood').textContent = m ? 'Change lunch' : 'Pick a lunch';
  $('pn').textContent = h ? h.n : 'No plan yet'; $('pgo').hidden = !live && !(p && p.day === today()); $('pgo').textContent = over ? 'Open the walk' : live ? 'Carry on with the walk' : 'Follow the route';
  $('pw').textContent = over ? 'You finished at ' + stamp(live.state.fix.t) + ', but it isn’t saved yet.' : live ? 'You’re part-way round. You started at ' + stamp(live.state.started) + '.' : h ? nice(p.day) + ', ' + hm(p.start) + ' to ' + hm(p.start + total(h)) + '. Lunch at ' + hm(when(h, lunchAt(h)[0], p.start)) + ', ' + lunchAt(h)[1] + (m ? ': ' + low(m.n) + '.' : '.') : 'Pick an area, open a hike and tap Make this the plan.' + (m ? ' Lunch is ' + low(m.n) + '.' : '');
  $('pv').hidden = !h || !!live; if (h && !live) { const j = judge(h, p.day, p.start); $('pv').replaceChildren(make('b', '', j.v < 0 ? 'No verdict yet.' : WORD[j.v] + '.'), ' ' + (j.v === 0 ? '' : j.say + ' ') + weather(j.w)); }
};
const planOf = (v) => { if (!v) return null; const h = hikeOf(v.hike), m = MEAL.find((x) => x.id === v.meal); return { hike: h ? h.id : null, day: isDay(v.day) ? v.day : '', start: Number.isFinite(v.start) ? Math.max(240, Math.min(1200, v.start)) : 630, meal: m ? m.id : null, heat: m && m.heat.includes(v.heat) ? v.heat : m ? m.heat[0] : null }; };
const savePlan = (p) => { PLAN = { hike: null, day: '', start: 630, meal: null, heat: null, ...(PLAN || {}), ...p }; store.set('plan', PLAN); lasting(); strip(); show(); kitchen(); };
$('take').onclick = () => { savePlan({ hike: cur().id, day: S.day, start: S.start }); say('Saved as the plan.'); };
$('popen').onclick = () => { const live = LIVE, p = live || coming(); if (!p) return; S.day = live ? today() : p.day; if (!live) S.start = p.start; days(); go(2, hikeOf(p.hike).area, p.hike); };
$('pfood').onclick = () => $('food').scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
$('pgo').onclick = () => Live.open(hikeOf(LIVE ? LIVE.hike : PLAN.hike), LIVE);
$('follow').onclick = () => Live.open(cur(), LIVE && LIVE.hike === S.id ? LIVE : null);

/* ---- refresh: the newest forecast and notices ---- */
const say = (t) => { $('ps').textContent = t; }; let busy = null;
const HOME = !window.Phone ? '' : 'https://chetcutijc.github.io/chetcutijean.github.io/hikes/';   // the iPhone app reads notices from the web
const refresh = async (asked) => {
  if (busy) return; const p = coming(), h = p ? hikeOf(p.hike) : cur(), day = p ? p.day : S.day, start = p ? p.start : S.start, was = h ? judge(h, day, start) : null, b = $('fresh');
  busy = fetching = true; b.textContent = 'Checking…'; b.setAttribute('aria-busy', 'true'); if (asked) say('Checking the forecast and the notices.'); wx();
  const [f, n] = await Promise.allSettled([Outside.forecast(), Outside.notices(HOME + 'notices.json', H.map((x) => x.id))]);
  if (f.status === 'fulfilled') { F = f.value; store.set('forecast', F); } if (n.status === 'fulfilled') { N = n.value; store.set('notices', N); }
  busy = null; fetching = false; b.textContent = 'Refresh'; b.removeAttribute('aria-busy'); days(); about(); show(); checked();
  if (!asked) return; const is = h ? judge(h, day, start) : null, fresh = h ? notes(h) : [];
  if (f.status !== 'fulfilled') { say((navigator.onLine === false ? 'There’s no signal' : 'The forecast didn’t load') + (F ? ', so this is the one from ' + stamp(F.at) + '.' : '. Try again when you have signal.')); return; }
  say('Checked ' + stamp() + '. ' + (was && is && was.v >= 0 && is.v >= 0 && was.v !== is.v ? 'Changed from ' + WORD[was.v].toLowerCase() + ' to ' + WORD[is.v].toLowerCase() + '. ' : '') + (n.status !== 'fulfilled' ? 'The notices didn’t load.' : !h ? '' : fresh.length ? 'There ' + (fresh.length === 1 ? 'is a notice' : 'are ' + fresh.length + ' notices') + ' about this walk. Open the hike to read ' + (fresh.length === 1 ? 'it.' : 'them.') : 'Nothing new about this walk.'));
};
$('fresh').onclick = () => refresh(true);
const checked = () => { const old = N && Date.now() - N.checked > 4 * 864e5; $('checked').textContent = N ? 'They were last read ' + stamp(N.checked).replace(/^(\d\d:)/, 'today at $1') + (old ? ', which is late, so look yourself before you go' : '') + (N.missing.length ? ', without ' + N.missing.join(' and ') : '') + '.' : ''; if (N && N.looked) $('looked').textContent = nice(N.looked) + ' ' + cut(N.looked)[0]; };

/* ---- lunch: each answer narrows the list ---- */
let A = {}; const left = () => MEAL.filter((m) => ASK.every((q) => !(q.k in A) || q.ok(m, A[q.k], A))), forHike = () => { const p = coming(); return cur() || p && hikeOf(p.hike); };
const warmth = (m) => A.heat && m.heat.includes(A.heat) ? A.heat : PLAN && PLAN.meal === m.id && m.heat.includes(PLAN.heat) ? PLAN.heat : m.heat.includes('n') ? 'n' : !forHike() || !forHike().heat ? (m.heat.includes('f') ? 'f' : 's') : m.heat.includes('s') ? 's' : 'f';
for (const m of MEAL) { const li = make('li'), d = make('details'), s = make('summary'), how = make('div', 'how'), box = make('div'); d.name = 'meal'; s.append(make('b', '', m.n), make('span', '', m.why), make('em')); d.append(s, how); box.append(d); li.append(box); $('meals').append(li); Object.assign(m, { li, det: d, how, em: s.lastChild }); }
const recipe = (m) => {
  const w = warmth(m), block = (t, a) => { if (!a.length) return ''; const d = make('div'), u = make('ul'); u.append(...a.map((x) => make('li', '', x))); d.append(make('h4', '', t), u); return d; }, b = make('button'), same = PLAN && PLAN.meal === m.id && PLAN.heat === w;
  b.type = 'button'; b.disabled = !!same; b.textContent = same ? 'This is lunch' : 'Use this for lunch'; b.onclick = () => savePlan({ meal: m.id, heat: w });
  const other = m.heat.length > 1 && !A.heat ? m.heat.replace(w, '') : '', swap = other ? make('button', 'bare', 'Show it ' + { s: 'on the stove', f: 'with a flask', n: 'without heat' }[other]) : ''; if (swap) { swap.type = 'button'; swap.onclick = () => { A.heat = other; kitchen(); m.det.open = true; }; }
  m.how.replaceChildren(...[block('Before', m.before), block('At lunch, ' + { s: 'on the stove', f: 'from the flask', n: 'no heat' }[w], [...(m.lunch[w] || []), ...m.lunch.all]), b, swap].filter(Boolean));
};
const kitchen = () => {
  const L = left(), h = forHike(), q = ASK.find((q) => !(q.k in A) && L.length > 1 && q.o.some(([v]) => { const n = L.filter((m) => q.ok(m, v, A)).length; return n && n < L.length; }));
  $('left').textContent = L.length === MEAL.length ? L.length + ' to choose from' : L.length + ' left'; $('again').hidden = !Object.keys(A).length;
  $('so').replaceChildren(...ASK.filter((x) => x.k in A).map((x) => { const b = make('button', '', x.chip[A[x.k]]); b.type = 'button'; b.setAttribute('aria-label', 'Undo ' + x.chip[A[x.k]]); b.onclick = () => { delete A[x.k]; kitchen(); }; return b; }));
  $('ask').hidden = !q; if (q) {
    $('q').textContent = q.q; const tip = $('hint'); tip.hidden = !(q.k === 'heat' && h); if (!tip.hidden) tip.textContent = h.heat ? h.n + ' has a spot where a stove is fine.' : /permit/.test(h.stove) ? 'A flame on ' + h.n + ' needs a council permit, so a flask is the simple pick.' : 'No clear spot for a flame on ' + h.n + ', so a flask is the safe pick.';
    $('opts').replaceChildren(...q.o.map(([v, t]) => [v, t, L.filter((m) => q.ok(m, v, { ...A, [q.k]: v })).length]).filter((x) => x[2]).map(([v, t, n]) => { const b = make('button', '', t); b.type = 'button'; b.append(make('i', '', n)); b.setAttribute('aria-label', t + ', ' + n + (n === 1 ? ' lunch' : ' lunches')); b.onclick = () => { A[q.k] = v; kitchen(); }; return b; }));
  }
  for (const m of MEAL) { const yes = L.includes(m), mine = PLAN && PLAN.meal === m.id; m.li.className = yes ? '' : 'no'; if (!yes) m.det.open = false; m.det.classList.toggle('on', !!mine); m.em.textContent = mine ? 'Your lunch' : WORK[m.work]; recipe(m); }
  if (L.length === 1 && Object.keys(A).length) L[0].det.open = true; bag();
};
$('again').onclick = () => { A = {}; for (const m of MEAL) m.det.open = false; kitchen(); };

/* ---- the bag: the chosen lunch brings its own kit ---- */
const packing = () => {
  const m = meal(), list = []; if (m) { const w = m.heat.includes(PLAN.heat) ? PLAN.heat : m.heat[0]; for (const k of m.gear[w] || []) list.push([k, GEAR[k]]); m.kit.forEach((t, i) => list.push([m.id + '-' + i, t])); }
  const month = cut(S.day || today())[1]; list.push(['v60', 'V60, paper filter, ground coffee and 250 ml more hot water'], ['spoon', 'Spoon and mug'], ['water', '2 litres of water'], ['snacks', 'Dates, nuts, mandarins and galletti'], ['wind', 'Windproof layer'], ['phone', 'Charged phone']); if (month < 2 || month > 8) list.push(['bright', 'Something bright, for hunting season']); list.push(['shoes', 'Shoes with grip'], ['rubbish', 'Rubbish bag']); return list;
};
const bag = () => {
  const L = packing(), m = meal(), sig = JSON.stringify(L); $('bagfor').textContent = m ? 'With the kit for ' + low(m.n) + '.' : 'Pick a lunch above and its kit lands here.';
  if ($('pack').dataset.sig !== sig) { $('pack').dataset.sig = sig; $('pack').replaceChildren(...L.map(([i, t]) => { const li = make('li'), l = make('label'), c = make('input'); c.type = 'checkbox'; c.dataset.k = i; c.onchange = () => { c.checked ? TICKS.add(i) : TICKS.delete(i); store.set('pack', [...TICKS]); bag(); }; l.append(c, make('span', '', t)); li.append(l); return li; })); }
  for (const c of $('pack').querySelectorAll('input')) c.checked = TICKS.has(c.dataset.k); $('clear').hidden = !TICKS.size;
};
$('clear').onclick = () => { TICKS.clear(); store.set('pack', []); bag(); };

/* ---- walks done ---- */
const walked = (w) => { WALKS = [...WALKS.filter((x) => !(x.hike === w.hike && x.day === w.day)), w]; store.set('walks', WALKS); lasting(); show(); logs(); };
$('did').onclick = () => walked({ hike: S.id, day: S.day < today() ? S.day : today() });

/* ---- on the phone: Home Screen, offline, Garmin ---- */
const alone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches, inApp = !!window.Phone;
const lasting = () => { try { navigator.storage?.persist?.().catch(() => {}); } catch { /* not offered here */ } };
$('gpxtip').textContent = inApp ? 'Add to Garmin opens the share sheet. Pick Garmin Connect, save the course, then send it to the watch.' : 'Add to Garmin opens this route to download. Share the download to Garmin Connect, then send it to the watch. Each hike needs this once.';
if (inApp && window.Phone.share) $('gpx').onclick = (e) => { e.preventDefault(); window.Phone.share(S.id).catch(() => { $('gpxtip').textContent = 'The share sheet didn’t open. Close the app, open it again and try once more.'; }); };
if (!inApp && /\/chetcutijean\.github\.io\/?$/.test((() => { try { return new URL(document.referrer).pathname; } catch { return ''; } })())) $('projects').hidden = false;
const iPhone = /iPhone|iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
if (iPhone && !alone && !inApp && !store.get('tipoff')) $('tip').hidden = false; $('tipoff').onclick = () => { $('tip').hidden = true; store.set('tipoff', true); };
if (!inApp && 'serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready).then(() => { $('offline').textContent = 'The page is saved on it too, and works without signal.'; }).catch(() => {});
}

/* ---- start ---- */
const all = () => { days(); lists(); about(); show(); logs(); kitchen(); checked(); };
{
  const f = store.get('forecast'), n = store.get('notices'), t = today(); if (f && f.spots && Number.isFinite(f.at)) F = f; if (n && Array.isArray(n.items) && Number.isFinite(n.checked)) N = n;
  PLAN = planOf(store.get('plan')); WALKS = (Array.isArray(store.get('walks')) ? store.get('walks') : []).filter((w) => w && hikeOf(w.hike) && isDay(w.day)); TICKS = new Set(Array.isArray(store.get('pack')) ? store.get('pack') : []);
  Live.setup({ store, sun, hm, span, today, dayOf: (x) => local(x).day, minutes: (x) => local(x).min, walked, closed: (h, log) => { LIVE = Live.going(); if (log && h) { S.day = today(); go(2, h.area, h.id); } else { strip(); show(); } } });
  LIVE = Live.going(); const p = coming(), start = store.get('start'), now = local().min; S.day = p ? p.day : [0, 1, 2, 3, 4, 5, 6].map((d) => add(t, d)).find((k) => weekday(k) % 6 === 0 && (k > t || now < sun(k).down - 150)); S.start = p ? p.start : Number.isFinite(start) ? start : 630;
  const at = hikeOf(location.hash.slice(1)); if (at) { S.lv = 2; S.id = at.id; S.area = at.area; }
  label(); all(); setStart(S.start);
  new ResizeObserver(() => { W = map.clientWidth; Q = map.clientHeight; if (!W || !Q) return; cancelAnimationFrame(raf); $('me').className = ''; V = null; fly(); }).observe(map); document.fonts?.ready.then(() => { if (V) { V = null; fly(); } });
  // a forecast older than an hour is fetched again on opening, and when you come back to the page
  const stale = () => !F || Date.now() - F.at > 36e5; if (stale()) refresh(false); let shown = t;
  document.addEventListener('visibilitychange', () => { if (document.hidden || Live.on) return; if (today() !== shown) { shown = today(); if (S.day < shown && !touched) S.day = shown; } all(); if (stale()) refresh(false); });
  if (LIVE && window.Phone && window.Phone.going) Live.open(hikeOf(LIVE.hike), LIVE);   // iOS reloaded the page while the iPhone app went on following
  addEventListener('load', () => { const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500)); idle(() => Chart.load().catch(() => {})); });
}
