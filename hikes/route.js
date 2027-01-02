/*
  Works out where you are on a hike: how far along, how far to go, and whether you have strayed.

  It knows nothing about the page, the clock or the GPS. The web page feeds it positions while the
  screen is on, and the iPhone app feeds it the same way while the phone is locked, so both always
  give the same answer. tools/route.test.js walks all 49 hikes through it.
*/
const Trail = (() => {
  const RAD = Math.PI / 180;

  const FAR = 50;       // metres off the line before it counts as strayed
  const BACK = 30;      // this close counts as back on it
  const ROAM = 90;      // near a stop people wander about, so allow more
  const POOR = 65;      // a fix less accurate than this is shown, but not judged
  const AGAIN = 120;    // seconds before it may warn about the same mistake again
  const LUNCH = 45;     // minutes, as in the plan

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // A track is stored as an encoded polyline: [lat, lon] pairs to five decimals.
  const decode = (text) => {
    const out = [];
    let i = 0, lat = 0, lon = 0;
    const next = () => {
      let r = 0, n = 0, b;
      do { b = text.charCodeAt(i++) - 63; r |= (b & 31) << n; n += 5; } while (b > 31);
      return r & 1 ? ~(r >> 1) : r >> 1;
    };
    while (i < text.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); }
    return out;
  };

  // Gets a hike ready: metres on a flat grid, and everything measured along the line.
  const lay = (hike) => {
    const line = decode(hike.t), [lat0, lon0] = line[0];
    const ky = 110950, kx = 111320 * Math.cos(lat0 * RAD);
    const xy = line.map(([lat, lon]) => [(lon - lon0) * kx, (lat - lat0) * ky]), run = [0];
    for (let i = 1; i < xy.length; i++) run.push(run[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    const total = run[run.length - 1], k = total / hike.km;
    const spot = (m) => { let i = 1; while (i < run.length - 1 && run[i] < m) i++; const f = clamp((m - run[i - 1]) / (run[i] - run[i - 1] || 1), 0, 1); return [xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * f, xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * f]; };
    return {
      line, xy, run, total, spot, loop: !!hike.loop, min: hike.min,
      toXY: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
      toLL: (x, y) => [y / ky + lat0, x / kx + lon0],
      stops: hike.w.map(([km, name, lunch]) => ({ m: km * k, xy: spot(km * k), name, lunch: !!lunch })),
      risks: (hike.z || []).map(([a, b, name]) => ({ a: a * k, b: b * k, name })),
    };
  };

  // The same place on a loop can be "behind" or "ahead", so gaps go the short way round.
  const gapOn = (p, a, b) => {
    let d = b - a;
    if (p.loop) { d = ((d % p.total) + p.total) % p.total; if (d > p.total / 2) d -= p.total; }
    return d;
  };
  const ahead = (p, from, to, dir) => {
    const d = (to - from) * dir;
    return p.loop ? ((d % p.total) + p.total) % p.total : d;
  };

  // The point on the line that best explains a position. Where the line runs close to itself, the bit
  // you were due to reach wins, a bit behind you costs a little (so an out-and-back leg is read as
  // coming back, not as walking backwards), and a bit far along needs to be clearly nearer.
  const snap = (p, x, y, want, reach, dir) => {
    let best = null;
    for (let i = 1; i < p.xy.length; i++) {
      const [ax, ay] = p.xy[i - 1], dx = p.xy[i][0] - ax, dy = p.xy[i][1] - ay, len = dx * dx + dy * dy;
      const f = len ? clamp(((x - ax) * dx + (y - ay) * dy) / len, 0, 1) : 0;
      const px = ax + dx * f, py = ay + dy * f, d = Math.hypot(x - px, y - py), at = p.run[i - 1] + Math.sqrt(len) * f;
      let cost = d;
      if (want !== null) {
        const g = gapOn(p, want, at), gap = Math.abs(g);
        cost += Math.min(40, (gap <= reach ? gap * 0.02 : reach * 0.02 + (gap - reach) * 0.2) + (g * dir < 0 ? Math.min(15, gap * 0.25) : 0));
      }
      if (!best || cost < best.cost) best = { cost, d, at, x: px, y: py };
    }
    return best;
  };

  const begin = (t) => ({
    phase: 'wait',      // wait, before, on, off, done
    at: null, dir: 0, trend: 0, net: 0, lo: 0, hi: 0, ate: 0,
    off: 0, near: null, odd: 0, oddSince: 0, good: 0, warned: 0, warnedAt: 0, warnedOff: 0,
    walked: 0, moving: 0, started: t, fix: null, anchor: null, mark: null, home: null, judged: null, doubt: null, lead: 0, mid: false, weak: false,
    seen: [], told: [], path: [],
  });

  // Takes one position and returns what just happened, as a list of { kind, ... }.
  const step = (p, s, fix) => {
    const out = [], [x, y] = p.toXY(fix.lat, fix.lon), acc = Number.isFinite(fix.acc) ? fix.acc : 30;
    if (s.phase === 'done' || (s.fix && fix.t < s.fix.t)) return out;
    const secs = s.judged ? (fix.t - s.judged[2]) / 1000 : 0, moved = s.judged ? Math.hypot(x - s.judged[0], y - s.judged[1]) : 0;
    s.weak = acc > POOR;
    if (s.weak) { s.fix = { lat: fix.lat, lon: fix.lon, acc, t: fix.t }; return out; }

    // a lone leap is the GPS, not you: wait for a second fix to say the same
    if (s.judged && moved > 40 && moved > secs * 7 && !(s.doubt && Math.hypot(x - s.doubt[0], y - s.doubt[1]) < 40)) { s.doubt = [x, y]; return out; }
    s.doubt = null;
    s.fix = { lat: fix.lat, lon: fix.lon, acc, t: fix.t };

    // the trail you leave on the map, without the jitter of standing still
    if (!s.anchor) s.anchor = [x, y, fix.t];
    else {
      const d = Math.hypot(x - s.anchor[0], y - s.anchor[1]), dt = (fix.t - s.anchor[2]) / 1000;
      if (d >= Math.max(12, Math.min(acc, 40))) {
        if (s.at !== null) {
          s.path.push([+fix.lat.toFixed(5), +fix.lon.toFixed(5)]);
          if (s.path.length > 4000) s.path = s.path.filter((q, n) => n % 2 === 0);
          if (s.phase === 'off' && d / dt > 0.35 && d / dt < 4) { s.walked += d; s.moving += dt; }
        }
        s.anchor = [x, y, fix.t];
      }
    }

    // not on the route yet: you join it at either end, or by walking along it for a bit
    if (s.at === null) {
      const c = snap(p, x, y, null, 0, 0), last = p.xy[p.xy.length - 1];
      s.judged = [x, y, fix.t]; s.off = c.d; s.near = p.toLL(c.x, c.y);
      s.lead = c.d < 35 ? s.lead + moved : 0;
      const end = Math.min(Math.hypot(x - p.xy[0][0], y - p.xy[0][1]), Math.hypot(x - last[0], y - last[1]));
      if (end > Math.max(FAR, acc + 25) && s.lead < 80) { s.phase = 'before'; return out; }
      s.at = p.loop && c.at > p.total - 60 ? 0 : c.at;
      s.dir = s.at < 60 ? 1 : !p.loop && s.at > p.total - 60 ? -1 : 0; s.mid = s.dir === 0;
      s.phase = 'on'; s.mark = [s.at, fix.t]; s.home = [x, y]; s.path = [[+fix.lat.toFixed(5), +fix.lon.toFixed(5)]];
      p.stops.forEach((w, n) => { if (Math.abs(gapOn(p, s.at, w.m)) < 60) s.seen.push(n); });
      out.push({ kind: 'join' });
      return out;
    }

    s.judged = [x, y, fix.t];
    const reach = 60 + 1.6 * moved, c = snap(p, x, y, s.at + moved * s.dir, reach, s.dir);
    const byStop = p.stops.some((w) => Math.hypot(x - w.xy[0], y - w.xy[1]) < 130);
    const limit = Math.max(FAR, acc + 25, byStop ? ROAM : 0);
    s.off = c.d; s.near = p.toLL(c.x, c.y);

    // strayed
    if (c.d > limit || (s.phase === 'off' && c.d > BACK)) {
      s.good = 0;
      if (c.d > limit) { if (!s.odd++) s.oddSince = fix.t; }
      const sure = s.odd >= 3 && fix.t - s.oddSince >= 8000;
      if (s.phase !== 'off' && sure && s.mid && s.walked < 300) {
        // it only looked like the route for a moment, on the way to the start
        Object.assign(s, { phase: 'before', at: null, dir: 0, trend: 0, net: 0, lo: 0, hi: 0, walked: 0, moving: 0, odd: 0, lead: 0, seen: [], told: [], path: [] });
      } else if (s.phase !== 'off' && sure) {
        s.phase = 'off'; s.warned = 1; s.warnedAt = fix.t; s.warnedOff = c.d;
        out.push({ kind: 'off', metres: c.d, where: compass(x, y, c.x, c.y) });
      } else if (s.phase === 'off' && s.warned < 4 && fix.t - s.warnedAt >= AGAIN * 1000 && c.d > s.warnedOff + 30) {
        s.warned++; s.warnedAt = fix.t; s.warnedOff = c.d;
        out.push({ kind: 'off', metres: c.d, where: compass(x, y, c.x, c.y), again: true });
      }
      return out;
    }
    if (s.phase === 'off') {
      if (++s.good < 2) return out;
      s.phase = 'on'; s.mark = [c.at, fix.t]; out.push({ kind: 'back' });
    }
    s.odd = 0; s.good = 0;

    // how far along, which way, and how much of the route is behind you
    const d = gapOn(p, s.at, c.at);
    const leap = Math.abs(d) > reach;
    s.at = c.at;
    if (leap && s.mid && s.walked < 1200) s.net = s.lo = s.hi = 0;   // you joined on the other leg, where two run side by side
    else { s.net += d; s.lo = Math.min(s.lo, s.net); s.hi = Math.max(s.hi, s.net); }
    // distance walked goes by the line, in steps long enough that GPS drift over lunch doesn't add up
    const gone = Math.abs(gapOn(p, s.mark[0], s.at)), took = (fix.t - s.mark[1]) / 1000;
    if (leap) s.mark = [s.at, fix.t];
    else if (gone >= 20) { s.walked += gone; if (gone / took > 0.35) s.moving += took; s.mark = [s.at, fix.t]; }
    if (!leap) { s.trend = clamp(s.trend + d, -220, 220); if (s.trend > 60) s.dir = 1; else if (s.trend < -110) s.dir = -1; }

    p.stops.forEach((w, i) => {
      if (!p.loop && (w.m < 70 || p.total - w.m < 70)) return;   // the two ends speak for themselves
      if (!s.seen.includes(i) && Math.abs(gapOn(p, s.at, w.m)) < 35) {
        s.seen.push(i); if (w.lunch) s.ate = fix.t;
        out.push({ kind: 'stop', name: w.name, lunch: w.lunch });
      }
    });
    const dir = s.dir || 1;
    p.risks.forEach((r, i) => {
      if (s.told.includes(i)) return;
      const inside = s.at >= r.a && s.at <= r.b, gap = ahead(p, s.at, dir > 0 ? r.a : r.b, dir);
      if (inside || (gap >= 0 && gap < 120)) { s.told.push(i); out.push({ kind: 'risk', name: r.name, metres: inside ? 0 : gap, length: r.b - r.a }); }
    });

    // the end: nothing left to walk, and on a loop you really are back where you joined it
    const home = !p.loop || Math.hypot(x - s.home[0], y - s.home[1]) < 50, far = s.hi - s.lo > 250;
    const back = p.loop && far && (s.net * dir < 0 || Math.max(s.hi, -s.lo) > p.total * 0.8);
    if (home && (back || (far && view(p, s).left < (p.loop ? 90 : 40)))) { s.phase = 'done'; out.push({ kind: 'done' }); }
    return out;
  };

  const WIND = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const compass = (x, y, tx, ty) => WIND[Math.round(((Math.atan2(tx - x, ty - y) / RAD) + 360) % 360 / 45) % 8];

  // What to show. Everything here is worked out from the state, and nothing is stored.
  const view = (p, s) => {
    const dir = s.dir || 1, on = s.at !== null;
    // A loop ends where you joined it. Going on from there means all the way round, unless you have
    // already come from the other side: you turned back, or cut across and only the last bit is left.
    const goal = dir > 0 ? (s.lo < -250 ? 0 : p.total) : (s.hi > 250 ? 0 : -p.total), lap = (goal - s.net) * dir;
    const left = Math.max(0, !on ? p.total : p.loop ? lap : dir > 0 ? p.total - s.at : s.at);

    // the next named place ahead, or the finish
    const todo = (w) => { const m = ahead(p, s.at, w.m, dir); return Math.abs(gapOn(p, s.at, w.m)) <= 20 ? 0 : m > 0 && m < left - 20 ? m : -1; };
    let next = { name: null, lunch: false, metres: left };
    if (on) for (const w of p.stops) { const m = todo(w); if (m > 0 && m < next.metres) next = { name: w.name, lunch: w.lunch, metres: m }; }

    // time left: the planned pace, pulled towards yours once you have walked a while
    const gone = Math.abs(s.net), due = p.min * 60 * (gone / p.total);
    const own = gone > 500 ? clamp(s.moving / due, 0.35, 1.9) : 1, pace = 1 + (own - 1) * clamp(gone / 2500, 0, 1);
    const walk = (m) => p.min * (m / p.total) * pace;
    const meal = p.stops.find((w) => w.lunch), rest = !meal ? 0 : !on ? LUNCH : todo(meal) < 0 ? 0 : s.ate && s.fix ? clamp(LUNCH - (s.fix.t - s.ate) / 60000, 0, LUNCH) : LUNCH;
    return {
      phase: s.phase, left, next, mins: walk(left) + (s.phase === 'done' ? 0 : rest), toNext: walk(next.metres),
      off: s.off, near: s.near, where: s.fix && s.near ? compass(...p.toXY(s.fix.lat, s.fix.lon), ...p.toXY(...s.near)) : null,
      walked: s.walked, moving: s.moving, at: s.at, dir: s.dir, weak: s.weak, fix: s.fix,
    };
  };

  // You said the walk isn't over after all.
  const resume = (s) => Object.assign(s, { phase: 'on', net: 0, lo: 0, hi: 0, trend: 0, odd: 0 });

  return { decode, lay, begin, step, view, resume, LUNCH };
})();

if (typeof module !== 'undefined') module.exports = Trail;
