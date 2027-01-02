/*
  Draws the live map on a canvas, from map.json, so it works without signal.

  map.json holds encoded polylines by kind (coast, towns, roads, paths, cliffs, walls, houses, height
  lines), the official falling-rock areas and the place names near the 49 hikes, made from
  OpenStreetMap as of March 2026. Everything is put on the same flat grid of metres as route.js.
*/
const Chart = (() => {
  const LOOK = {
    light: { sea: '#0b6580', land: '#f2d58f', edge: '#fff4d3', town: '#e6c479', sand: '#fff3cf', water: '#4fa5b6', house: '#cfa458', height: 'rgba(120,80,20,.2)', height5: 'rgba(120,80,20,.42)', wall: 'rgba(105,70,20,.34)', stream: '#2f8ca5', case: '#a97f35', road: '#ffffff', lane: '#fff6e2', track: '#8f6120', path: '#6e430e', cliff: '#4a2d08', risk: '#d63a00', riskfill: 'rgba(214,58,0,.16)', route: '#c2145c', rim: '#ffffff', ink: '#0f2730', halo: '#fff8e6', soft: '#5a4a25', me: '#0f2730', walked: '#0f2730' },
    dark: { sea: '#052733', land: '#5c4e2e', edge: '#c9aa62', town: '#6d5d39', sand: '#7d6c42', water: '#125365', house: '#83714a', height: 'rgba(255,230,170,.13)', height5: 'rgba(255,230,170,.27)', wall: 'rgba(0,0,0,.28)', stream: '#3b93a8', case: '#2c2413', road: '#d8c594', lane: '#b9a876', track: '#e2c47c', path: '#f4d995', cliff: '#1d1506', risk: '#ff7a45', riskfill: 'rgba(255,122,69,.2)', route: '#ff5c97', rim: '#22060f', ink: '#fdf3d8', halo: '#3a3019', soft: '#e4d3a4', me: '#ffffff', walked: '#ffffff' },
  };
  const LINES = ['big', 'mid', 'road', 'lane', 'track', 'path', 'stream', 'wall', 'height', 'height5', 'cliff', 'tick'];
  const AREAS = ['land', 'town', 'sand', 'water', 'house', 'risk'];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  let raw = null, asking = null;
  const load = () => raw ? Promise.resolve(raw) : asking ||= fetch('map.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((v) => raw = v).finally(() => { asking = null; });

  // Everything near one route, as ready-made paths in metres (x to the east, y to the south).
  const near = (trail) => {
    const M = 1700, xs = trail.xy.map((p) => p[0]), ys = trail.xy.map((p) => p[1]);
    const box = [Math.min(...xs) - M, Math.min(...ys) - M, Math.max(...xs) + M, Math.max(...ys) + M];
    const grid = (text) => Trail.decode(text).map(([lat, lon]) => trail.toXY(lat, lon));
    const meets = (p) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of p) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return a < box[2] && c > box[0] && b < box[3] && d > box[1]; };
    const P = {}; for (const k of [...LINES, ...AREAS]) P[k] = new Path2D();
    const lay = (path, p, close) => { path.moveTo(p[0][0], -p[0][1]); for (let i = 1; i < p.length; i++) path.lineTo(p[i][0], -p[i][1]); if (close) path.closePath(); };
    for (const k of ['big', 'mid', 'road', 'lane', 'track', 'path', 'stream', 'wall']) for (const t of raw[k]) { const p = grid(t); if (meets(p)) lay(P[k], p); }
    for (const k of ['land', 'sand', 'water', 'house']) for (const t of raw[k]) { const p = grid(t); if (meets(p)) lay(P[k], p, true); }
    for (const rings of raw.town) { const r = rings.map(grid); if (meets(r[0])) for (const p of r) lay(P.town, p, true); }
    for (const [h, list] of raw.height) for (const t of list) { const p = grid(t); if (meets(p)) lay(P[h % 50 ? 'height' : 'height5'], p); }
    for (const [, t] of raw.risk) { const p = grid(t); if (meets(p)) lay(P.risk, p, true); }
    // cliffs get little teeth on the low side, which the map data keeps on the right
    for (const t of raw.cliff) {
      const p = grid(t); if (!meets(p)) continue; lay(P.cliff, p); let due = 4;
      for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, l = Math.hypot(dx, dy); if (!l) continue; for (; due < l; due += 9) { const x = ax + dx * due / l, y = ay + dy * due / l; P.tick.moveTo(x, -y); P.tick.lineTo(x + dy / l * 6, -(y - dx / l * 6)); } due -= l; }
    }
    const names = raw.name.map(([lat, lon, kind, text]) => { const [x, y] = trail.toXY(lat, lon); return { x, y: -y, kind, text }; }).filter((n) => n.x > box[0] && n.x < box[2] && -n.y > box[1] && -n.y < box[3]);
    const rank = ['town', 'sea', 'site', 'top', 'field', 'bus', 'wc', 'tap']; names.sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind));
    const plain = (s) => s.toLowerCase().replace(/ (bay|tower|chapel|cliffs|palace)$/, '');
    const spare = names.filter((n) => !trail.stops.some((w) => Math.hypot(w.xy[0] - n.x, -w.xy[1] - n.y) < 500 && plain(w.name) === plain(n.text)));
    return { P, names: spare };
  };

  const on = (canvas, moved) => {
    // The map is drawn on a sheet somewhat larger than the screen. Moving about only slides the sheet,
    // which is quick, and it is drawn afresh when you reach its edge or let go after zooming.
    const screen = canvas.getContext('2d'), sheet = document.createElement('canvas'), V = { x: 0, y: 0, s: 0.3 };
    let ctx = screen, done = null, W = 0, Q = 0, dpr = 1, trail = null, route = null, base = null, now = null, mode = 'all', queued = false, hatch = {};

    const held = new Map();   // fingers on the map
    const size = () => { dpr = Math.min(window.devicePixelRatio || 1, 3); W = canvas.clientWidth; Q = canvas.clientHeight; const w = Math.round(W * dpr), h = Math.round(Q * dpr); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } };
    const look = () => LOOK[matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'];
    const ask = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

    const fit = () => {
      const pts = trail.xy.map(([x, y]) => [x, -y]); if (now && now.fix && now.phase === 'before') { const [x, y] = trail.toXY(now.fix.lat, now.fix.lon); pts.push([x, -y]); }
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys);
      V.s = clamp(Math.min((W - 70) / (b - a || 1), (Q - 130) / (d - c || 1)), 0.01, 1.2); V.x = (a + b) / 2; V.y = (c + d) / 2 + 12 / V.s;
    };
    const centre = () => { if (!now || !now.fix) return false; const [x, y] = trail.toXY(now.fix.lat, now.fix.lon); V.x = x; V.y = -y; return true; };
    const aim = (to) => { mode = to; if (to === 'all' || (to === 'me' && !(now && now.fix))) fit(); else if (to === 'me') { V.s = clamp(V.s, 0.7, 1.6); centre(); } ask(); };

    const hatching = (c) => hatch[c] ||= (() => { const t = document.createElement('canvas'); t.width = t.height = 8 * 2; const k = t.getContext('2d'); k.strokeStyle = c; k.lineWidth = 2.6; k.beginPath(); for (const o of [-16, 0, 16]) { k.moveTo(o - 2, 18); k.lineTo(o + 18, -2); } k.stroke(); return ctx.createPattern(t, 'repeat'); })();
    const at = (x, y) => [(x - V.x) * V.s + W / 2, (y - V.y) * V.s + Q / 2];

    const draw = () => {
      if (!trail) return; size(); if (!W || !Q) return;
      const C = look(), turn = now && now.dir < 0, edge = mode === 'all' ? 0 : 150, f = done ? V.s / done.s : 0, shift = done ? [(done.x - V.x) * V.s, (done.y - V.y) * V.s] : null;
      const covers = done && Math.abs(shift[0]) + W / 2 <= done.W / 2 * f + 0.5 && Math.abs(shift[1]) + Q / 2 <= done.Q / 2 * f + 0.5;
      const fine = done && done.C === C && done.base === base && done.turn === turn && done.dpr === dpr && covers && (f === 1 || held.size > 0 && f > 0.6 && f < 1.7);
      if (fine) compose(C, f, shift); else { render(C, edge, turn); compose(C, 1, [0, 0]); }
    };
    const compose = (C, f, [dx, dy]) => {
      screen.setTransform(1, 0, 0, 1, 0, 0); screen.fillStyle = C.sea; screen.fillRect(0, 0, canvas.width, canvas.height);
      const w = sheet.width * f, h = sheet.height * f; screen.drawImage(sheet, canvas.width / 2 + dx * dpr - w / 2, canvas.height / 2 + dy * dpr - h / 2, w, h);
      screen.setTransform(dpr, 0, 0, dpr, 0, 0); ctx = screen; you(C);
    };
    const render = (C, edge, turn) => {
      const real = [W, Q]; W += edge * 2; Q += edge * 2; sheet.width = Math.round(W * dpr); sheet.height = Math.round(Q * dpr); ctx = sheet.getContext('2d'); hatch = {};
      try { paint(C); } finally { done = { x: V.x, y: V.y, s: V.s, W, Q, C, base, turn, dpr }; [W, Q] = real; ctx = screen; }
    };
    const paint = (C) => {
      const s = V.s, k = clamp(s / 0.8, 0.5, 1.7);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = C.sea; ctx.fillRect(0, 0, W, Q);
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (W / 2 - V.x * s), dpr * (Q / 2 - V.y * s)); ctx.lineJoin = ctx.lineCap = 'round';
      const line = (path, colour, px, dash) => { ctx.strokeStyle = colour; ctx.lineWidth = px / s; ctx.setLineDash(dash ? dash.map((d) => d / s) : []); ctx.stroke(path); };
      if (base) {
        const P = base.P; ctx.fillStyle = C.land; ctx.fill(P.land); line(P.land, C.edge, 1.5);
        ctx.fillStyle = C.sand; ctx.fill(P.sand); ctx.fillStyle = C.town; ctx.fill(P.town, 'evenodd');
        if (s > 0.12) line(P.height, C.height, 1); line(P.height5, C.height5, 1.2);
        ctx.fillStyle = C.water; ctx.fill(P.water);
        if (s > 0.35) { ctx.fillStyle = C.house; ctx.fill(P.house); } if (s > 0.5) line(P.wall, C.wall, 1);
        line(P.stream, C.stream, 1.2, [5, 4]);
        if (s > 0.1) { line(P.lane, C.case, 2.6 * k); line(P.road, C.case, 4.4 * k); } line(P.mid, C.case, 5.6 * k); line(P.big, C.case, 6.8 * k);
        if (s > 0.1) { line(P.lane, C.lane, 1.5 * k); line(P.road, C.road, 2.9 * k); } line(P.mid, C.road, 3.9 * k); line(P.big, C.road, 4.9 * k);
        if (s > 0.16) { line(P.track, C.track, 1.7 * k); line(P.path, C.path, 1.5 * k, [4.5 * k, 3.5 * k]); }
        line(P.cliff, C.cliff, 1.8 * Math.max(k, 0.8)); if (s > 0.28) line(P.tick, C.cliff, 1.3 * k);
        ctx.fillStyle = C.riskfill; ctx.fill(P.risk);
        ctx.save(); ctx.clip(P.risk); ctx.setTransform(dpr / 1.6, 0, 0, dpr / 1.6, 0, 0); ctx.fillStyle = hatching(C.risk); ctx.fillRect(0, 0, W * 1.6 + 2, Q * 1.6 + 2); ctx.restore();
        line(P.risk, C.risk, 1.6);
      }
      const w = clamp(5.2 * k, 3.6, 7); line(route, C.rim, w + 4.5); line(route, C.route, w);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      arrows(C, w); const taken = []; stops(C, taken); if (base) names(C, taken);
    };

    // which way round the route goes
    const arrows = (C, w) => {
      if (V.s < 0.06) return; const gap = 84 / V.s, turn = now && now.dir < 0 ? Math.PI : 0;
      ctx.strokeStyle = C.rim; ctx.lineWidth = 2; ctx.setLineDash([]);
      for (let m = gap / 2; m < trail.total; m += gap) { const a = trail.spot(m), b = trail.spot(Math.min(trail.total, m + 4)), [x, y] = at(a[0], -a[1]); if (x < -9 || y < -9 || x > W + 9 || y > Q + 9) continue; ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(-(b[1] - a[1]), b[0] - a[0]) + turn); const r = w * 0.36; ctx.beginPath(); ctx.moveTo(-r, -r * 1.1); ctx.lineTo(r * 0.7, 0); ctx.lineTo(-r, r * 1.1); ctx.stroke(); ctx.restore(); }
    };
    const clear = (taken, b) => b[0] > 2 && b[1] > 2 && b[0] + b[2] < W - 2 && b[1] + b[3] < Q - 2 && !taken.some((t) => b[0] < t[0] + t[2] && b[0] + b[2] > t[0] && b[1] < t[1] + t[3] && b[1] + b[3] > t[1]);
    const word = (text, x, y, ink, halo) => { ctx.lineWidth = 4; ctx.strokeStyle = halo; ctx.lineJoin = 'round'; ctx.strokeText(text, x, y); ctx.fillStyle = ink; ctx.fillText(text, x, y); };
    const tag = (taken, text, x, y, gap, ink, halo, size, must) => {
      const w = ctx.measureText(text).width + 4, h = size + 5;
      const spots = [[x + gap, y - h / 2], [x - gap - w, y - h / 2], [x - w / 2, y - gap - h], [x - w / 2, y + gap]], free = spots.find((p) => clear(taken, [...p, w, h])) || (must ? spots.find((p) => p[0] > 0 && p[0] + w < W && p[1] > 0 && p[1] + h < Q) : null);
      if (!free) return false; taken.push([free[0] - 2, free[1] - 1, w + 4, h + 2]); word(text, free[0] + 2, free[1] + h / 2 + 1, ink, halo); return true;
    };
    const stops = (C, taken) => {
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const shown = trail.stops.map((w) => ({ ...w, p: at(w.xy[0], -w.xy[1]) })).filter((w) => w.p[0] > -20 && w.p[1] > -20 && w.p[0] < W + 20 && w.p[1] < Q + 20);
      for (const w of shown) { ctx.beginPath(); ctx.arc(...w.p, 7, 0, 7); ctx.fillStyle = w.lunch ? '#ffd45e' : '#fff'; ctx.fill(); ctx.lineWidth = 3.2; ctx.setLineDash([]); ctx.strokeStyle = C.route; ctx.stroke(); taken.push([w.p[0] - 9, w.p[1] - 9, 18, 18]); }
      ctx.font = '800 15px Overpass, sans-serif'; for (const w of shown) tag(taken, w.name, ...w.p, 12, C.ink, C.halo, 15);
    };
    const names = (C, taken) => {
      const s = V.s, SHOW = { town: 0.02, sea: 0.07, site: 0.2, top: 0.15, field: 0.42, bus: 0.3, wc: 0.35, tap: 0.3 };
      for (const n of base.names) {
        if (s < SHOW[n.kind]) continue; const [x, y] = at(n.x, n.y); if (x < 0 || y < 0 || x > W || y > Q) continue;
        if (n.kind === 'bus' || n.kind === 'wc' || n.kind === 'tap') {
          const t = n.kind === 'bus' ? 'B' : n.kind === 'wc' ? 'WC' : 'W', w = t.length * 9 + 8, b = [x - w / 2, y - 9, w, 18]; if (!clear(taken, b)) continue;
          ctx.fillStyle = '#1d4fc4'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(...b, 4) : ctx.rect(...b); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '800 12px Overpass, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(t, x, y + 1); ctx.textAlign = 'left'; taken.push(b); continue;
        }
        if (n.kind === 'town') { ctx.font = '800 16px Overpass, sans-serif'; ctx.textAlign = 'left'; const w = ctx.measureText(n.text).width; if (clear(taken, [x - w / 2 - 3, y - 11, w + 6, 22])) { taken.push([x - w / 2 - 3, y - 11, w + 6, 22]); word(n.text, x - w / 2, y + 1, C.ink, C.halo); } continue; }
        if (n.kind === 'sea') { ctx.font = '700 14px Overpass, sans-serif'; const w = ctx.measureText(n.text).width; if (clear(taken, [x - w / 2 - 2, y - 9, w + 4, 18])) { taken.push([x - w / 2 - 2, y - 9, w + 4, 18]); word(n.text, x - w / 2, y + 1, '#ffffff', C.sea); } continue; }
        if (n.kind === 'field') { ctx.font = '600 13px Overpass, sans-serif'; const w = ctx.measureText(n.text).width; if (clear(taken, [x - w / 2 - 2, y - 8, w + 4, 16])) { taken.push([x - w / 2 - 2, y - 8, w + 4, 16]); word(n.text, x - w / 2, y + 1, C.soft, C.halo); } continue; }
        if (!clear(taken, [x - 4, y - 4, 8, 8])) continue; ctx.font = '700 13px Overpass, sans-serif';
        if (tag(taken, n.text, x, y, 7, C.ink, C.halo, 13)) { ctx.fillStyle = C.ink; ctx.beginPath(); if (n.kind === 'top') { ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y + 4); ctx.lineTo(x - 5, y + 4); } else ctx.rect(x - 3.5, y - 3.5, 7, 7); ctx.fill(); taken.push([x - 4, y - 4, 8, 8]); }
      }
    };
    // what moves: the trail you have left, the line back to the route, and you
    const you = (C) => {
      if (!now) return;
      if (now.path && now.path.length > 1) { ctx.beginPath(); now.path.forEach(([la, lo], i) => { const [x, y] = trail.toXY(la, lo), q = at(x, -y); i ? ctx.lineTo(...q) : ctx.moveTo(...q); }); ctx.strokeStyle = C.walked; ctx.lineWidth = 2; ctx.lineCap = ctx.lineJoin = 'round'; ctx.setLineDash([1, 4.5]); ctx.stroke(); ctx.setLineDash([]); }
      if (!now.fix) return; const [mx, my] = trail.toXY(now.fix.lat, now.fix.lon), [x, y] = at(mx, -my), r = now.fix.acc * V.s;
      if ((now.phase === 'off' || now.phase === 'before') && now.near) { const [nx, ny] = trail.toXY(...now.near), q = at(nx, -ny); ctx.strokeStyle = C.rim; ctx.lineWidth = 6; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(...q); ctx.stroke(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.6; ctx.setLineDash([7, 6]); ctx.stroke(); ctx.setLineDash([]); }
      if (r > 17) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = C.me; ctx.globalAlpha = 0.13; ctx.fill(); ctx.globalAlpha = 1; }
      if (Number.isFinite(now.heading)) { ctx.save(); ctx.translate(x, y); ctx.rotate(now.heading * Math.PI / 180); ctx.beginPath(); ctx.moveTo(0, -25); ctx.lineTo(9, -10); ctx.lineTo(-9, -10); ctx.closePath(); ctx.fillStyle = C.me; ctx.fill(); ctx.restore(); }
      ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.fillStyle = C === LOOK.dark ? '#22060f' : '#fff'; ctx.fill(); ctx.beginPath(); ctx.arc(x, y, 7.5, 0, 7); ctx.fillStyle = now.lost ? '#8b9aa0' : C.me; ctx.fill();
    };

    // fingers: one drags, two zoom
    let pinch = null, tapped = 0;
    const spot = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const zoom = (f, x, y) => { const s = clamp(V.s * f, 0.012, 5), wx = V.x + (x - W / 2) / V.s, wy = V.y + (y - Q / 2) / V.s; V.s = s; if (mode === 'me') centre(); else { V.x = wx - (x - W / 2) / s; V.y = wy - (y - Q / 2) / s; } };
    const free = () => { if (mode !== 'free') { mode = 'free'; moved(mode); } };
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); held.set(e.pointerId, spot(e)); pinch = null; if (held.size === 1) { const t = e.timeStamp; if (t - tapped < 300) { zoom(1.8, ...spot(e)); ask(); tapped = 0; } else tapped = t; } });
    canvas.addEventListener('pointermove', (e) => {
      if (!held.has(e.pointerId)) return; const was = held.get(e.pointerId), is = spot(e); held.set(e.pointerId, is); const all = [...held.values()];
      if (all.length === 1) { if (Math.hypot(is[0] - was[0], is[1] - was[1]) > 0.5) { if (mode !== 'free' && Math.hypot(is[0] - was[0], is[1] - was[1]) < 3 && e.timeStamp - tapped < 120) return; free(); V.x -= (is[0] - was[0]) / V.s; V.y -= (is[1] - was[1]) / V.s; ask(); } return; }
      const [a, b] = all, d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (pinch) { if (mode !== 'me') { free(); V.x -= (c[0] - pinch.c[0]) / V.s; V.y -= (c[1] - pinch.c[1]) / V.s; } zoom(d / pinch.d, ...c); ask(); } pinch = { d, c };
    });
    for (const k of ['pointerup', 'pointercancel']) canvas.addEventListener(k, (e) => { held.delete(e.pointerId); pinch = null; ask(); });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (mode !== 'me') free(); zoom(Math.exp(-e.deltaY * 0.0016), ...spot(e)); ask(); }, { passive: false });
    new ResizeObserver(() => { if (!trail) return; size(); if (mode === 'all') fit(); ask(); }).observe(canvas);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ask);

    return {
      async show(t) { trail = t; base = null; now = null; route = new Path2D(); t.xy.forEach(([x, y], i) => i ? route.lineTo(x, -y) : route.moveTo(x, -y)); size(); done = null; aim('all'); await Promise.all([load(), document.fonts ? document.fonts.load('800 15px Overpass', 'aħ') : null]); if (trail === t) { base = near(t); ask(); } },
      place(v) { now = v; if (mode === 'me') centre(); ask(); },
      aim, draw, mode: () => mode, view: V, hide() { trail = null; base = null; now = null; },
    };
  };

  return { on, load };
})();
