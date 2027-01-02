/*
  Walks every hike through route.js with made-up GPS, and checks that it says the right things.
  Run: node hikes/tools/route.test.js
  Try other luck, worse GPS or another pace with SEED=5 ERROR=9 SPEED=0.8 in front of it.
*/
const fs = require('fs'), path = require('path'), Trail = require('../route.js');
const { H } = new Function(fs.readFileSync(path.join(__dirname, '../data.js'), 'utf8') + ';return { H }')();

// the same "random" numbers on every run
const dice = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const bell = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.28318 * r());

const at = (p, m) => { m = Math.max(0, Math.min(p.total, m)); let i = 1; while (i < p.run.length - 1 && p.run[i] < m) i++; const f = (m - p.run[i - 1]) / (p.run[i] - p.run[i - 1] || 1), a = p.xy[i - 1], b = p.xy[i]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
const away = (p, [x, y]) => { let d = 1e9; for (let i = 1; i < p.xy.length; i++) { const a = p.xy[i - 1], dx = p.xy[i][0] - a[0], dy = p.xy[i][1] - a[1], l = dx * dx + dy * dy, f = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; d = Math.min(d, Math.hypot(x - a[0] - dx * f, y - a[1] - dy * f)); } return d; };

// Turns a list of { xy, wait } into fixes every two seconds, at walking pace, with drifting error.
const error = +process.env.ERROR || 5, speed = +process.env.SPEED || 1.25, luck = (+process.env.SEED || 0) * 1000;
const walk = (p, legs, seed) => {
  const r = dice(seed + luck), out = []; let t = 1.8e12, ex = 0, ey = 0, pos = legs[0].xy;
  const fix = (xy) => { ex = ex * 0.97 + bell(r) * error * 0.24; ey = ey * 0.97 + bell(r) * error * 0.24; const [lat, lon] = p.toLL(xy[0] + ex + bell(r), xy[1] + ey + bell(r)); out.push({ lat, lon, acc: 5 + r() * 7, t, xy }); t += 2000; };
  for (const leg of legs) {
    const dx = leg.xy[0] - pos[0], dy = leg.xy[1] - pos[1], n = Math.round(Math.hypot(dx, dy) / (speed * 2));
    for (let i = 1; i <= n; i++) fix([pos[0] + dx * i / n, pos[1] + dy * i / n]);
    pos = leg.xy;
    for (let i = 0; i < (leg.wait || 0) * 30; i++) { const a = Math.min(i, 250) / 40;   // wander for a few minutes, then sit
      fix([pos[0] + Math.sin(a) * (leg.roam || 0), pos[1] + Math.sin(a * 0.7) * (leg.roam || 0)]); }
  }
  return out;
};
const along = (p, from, to, lunch) => { const out = [], n = Math.ceil(Math.abs(to - from) / 5); let ate = !lunch; for (let i = 0; i <= n; i++) { const m = from + (to - from) * i / n, leg = { xy: at(p, m), m }; if (!ate && Math.abs(m - lunch.m) < 5) { leg.wait = 45; leg.roam = 35; ate = true; } out.push(leg); } return out; };
const run = (p, fixes, each) => { const s = Trail.begin(fixes[0].t), ev = []; for (const f of fixes) { for (const e of Trail.step(p, s, f)) ev.push({ ...e, t: f.t, xy: f.xy }); if (each) each(f, s, Trail.view(p, s)); } return { s, ev, view: Trail.view(p, s) }; };

let bad = 0; const fail = (...a) => { bad++; if (bad < 60) console.log('  FAIL', ...a); }, kinds = (ev) => ev.map((e) => e.kind).join(' ');
const say = (name, n) => console.log((bad ? '     ' : 'ok   ') + name + (n ? ': ' + n : ''));

let worst = 0, late = [], checked = 0;
H.forEach((h, n) => {
  const p = Trail.lay(h), lunch = p.stops.find((w) => w.lunch), legs = along(p, 0, p.total, lunch);
  // 1. as planned
  const fixes = walk(p, legs, n + 1); let gone = 0, prev = null, off = 0, count = 0;
  const end = fixes[fixes.length - 1].t; let half = null;
  const a = run(p, fixes, (f, s, v) => { if (prev) gone += Math.hypot(f.xy[0] - prev[0], f.xy[1] - prev[1]); prev = f.xy; if (s.ate && f.t - s.ate < 46 * 60000) return; const truth = p.total - Math.min(gone - (s.ate ? 0 : 0), p.total); count++; if (!s.ate && Math.abs(v.left - truth) > 150) off++; if (!half && v.left < p.total / 2) half = { said: v.mins, real: (end - f.t) / 60000 }; });
  if (a.ev.some((e) => e.kind === 'off')) fail(h.id, 'said off route on the route', a.ev.filter((e) => e.kind === 'off').map((e) => Math.round(e.metres) + ' m at ' + Math.round(away(p, e.xy))));
  if (a.s.phase !== 'done') fail(h.id, 'never finished', JSON.stringify({ left: a.view.left, at: a.s.at, net: a.s.net, dir: a.s.dir }));
  const due = p.stops.filter((w) => w.m >= 70 && p.total - w.m > 70).map((w) => w.name), got = a.ev.filter((e) => e.kind === 'stop').map((e) => e.name);
  if (due.join() !== got.join()) fail(h.id, 'stops', due.join(), 'but said', got.join());
  const risks = a.ev.filter((e) => e.kind === 'risk').map((e) => e.name); if (risks.join() !== p.risks.map((r) => r.name).join()) fail(h.id, 'falling-rock areas', p.risks.map((r) => r.name).join(), 'but said', risks.join());
  if (off / count > 0.02) fail(h.id, 'distance left was wrong for', off, 'of', count, 'fixes');
  if (Math.abs(a.s.walked - p.total) > p.total * 0.12 + 350) fail(h.id, 'walked', Math.round(a.s.walked), 'of', Math.round(p.total));
  if (half) { const d = Math.abs(half.said - half.real) / half.real; worst = Math.max(worst, d); }
  checked++;
  // 2. the other way round
  const b = run(p, walk(p, along(p, p.total, 0, lunch), n + 101));
  if (b.ev.some((e) => e.kind === 'off')) fail(h.id, 'backwards: said off route'); if (b.s.phase !== 'done') fail(h.id, 'backwards: never finished', JSON.stringify({ left: b.view.left, at: b.s.at, net: b.s.net, dir: b.s.dir }));
  // 3. turning back part-way
  const c = run(p, walk(p, [...along(p, 0, p.total * 0.4), ...along(p, p.total * 0.4, 0)], n + 201));
  if (c.ev.some((e) => e.kind === 'off')) fail(h.id, 'turning back: said off route'); if (c.s.phase !== 'done') fail(h.id, 'turning back: never finished', JSON.stringify({ left: c.view.left, at: c.s.at, net: c.s.net, dir: c.s.dir }));
  // 4. wrong turns: leave at a right angle for 300 m, then come back
  for (const f of [0.15, 0.35, 0.55, 0.8]) { const m = p.total * f, q = at(p, m), u = at(p, m + 8), l = Math.hypot(u[0] - q[0], u[1] - q[1]) || 1;
    for (const side of [1, -1]) { const nx = -(u[1] - q[1]) / l * side, ny = (u[0] - q[0]) / l * side, out = [q[0] + nx * 300, q[1] + ny * 300];
      const w = walk(p, [...along(p, Math.max(0, m - 700), m), { xy: out }, { xy: q }, ...along(p, m, Math.min(p.total, m + 300))], n * 9 + f * 100 + side + 301);
      let since = null, should = null; for (const x of w) { const d = away(p, x.xy); if (d > 105) { since ??= x.t; if (!should && x.t - since > 12000) should = x.t; } else since = null; }
      const g = run(p, w), first = g.ev.find((e) => e.kind === 'off');
      if (should && !first) fail(h.id, 'missed a wrong turn at', f, side); if (should && first) late.push(away(p, first.xy)); if (first && !g.ev.some((e) => e.kind === 'back')) fail(h.id, 'never said back on', f, side); if (first && away(p, first.xy) < 12) fail(h.id, 'warned too soon, at', Math.round(away(p, first.xy)), 'm'); } }
  // 5. bad GPS: lone jumps, and useless fixes
  const r = dice(n + 401), d = run(p, walk(p, along(p, 0, p.total * 0.5), n + 401).map((x) => { const z = r(); if (z < 0.01) { const [la, lo] = p.toLL(x.xy[0] + 180 * (r() - 0.5) * 2, x.xy[1] + 180); return { ...x, lat: la, lon: lo }; } if (z < 0.05) { const [la, lo] = p.toLL(x.xy[0] + 900, x.xy[1] - 400); return { ...x, lat: la, lon: lo, acc: 800 }; } return x; }));
  if (d.ev.some((e) => e.kind === 'off')) fail(h.id, 'bad GPS: said off route'); if (Math.abs(d.view.left - p.total / 2) > 200) fail(h.id, 'bad GPS: lost its place', Math.round(d.view.left), 'of', Math.round(p.total / 2));
  // 6. setting off from 400 m away
  const q = at(p, 0), e = run(p, walk(p, [{ xy: [q[0] + 300, q[1] + 260] }, { xy: q }, ...along(p, 0, 500)], n + 501)), early = e.ev.findIndex((x) => x.kind === 'off'); if (early >= 0) fail(h.id, 'warned before the start'); if (e.s.at === null) fail(h.id, 'never joined');
});
say('walked as planned, backwards, turned back, strayed, with bad GPS and from 400 m away', checked + ' hikes');
late.sort((a, b) => a - b); console.log('     a wrong turn is called at', Math.round(late[0]) + ' to ' + Math.round(late[late.length - 1]) + ' m off the route, usually ' + Math.round(late[late.length >> 1]) + ' m (' + late.length + ' turns)');
console.log('     time left at half way is at worst', Math.round(worst * 100) + '% out');

// 7. cutting a loop short
let cuts = 0; for (const h of H.filter((x) => x.loop)) { const p = Trail.lay(h), A = p.total * 0.25, B = p.total * 0.6, g = run(p, walk(p, [...along(p, 0, A), { xy: at(p, B) }, ...along(p, B, p.total)], 701)); cuts++; if (g.s.phase !== 'done') fail(h.id, 'short cut: never finished', JSON.stringify({ left: g.view.left, net: g.s.net, at: g.s.at, dir: g.s.dir })); }
say('cut a loop short', cuts + ' loops');

// 8. state survives being saved and loaded half way
{ const p = Trail.lay(H[6]), f = walk(p, along(p, 0, p.total), 801), s1 = Trail.begin(f[0].t); let s2 = Trail.begin(f[0].t); const e1 = [], e2 = []; f.forEach((x, i) => { e1.push(...Trail.step(p, s1, x)); if (i % 50 === 0) s2 = JSON.parse(JSON.stringify(s2)); e2.push(...Trail.step(p, s2, x)); }); if (JSON.stringify(e1) !== JSON.stringify(e2)) fail('a saved walk carried on differently'); say('carries on after being saved'); }

console.log(bad ? bad + ' problems' : 'all good'); process.exit(bad ? 1 : 0);
