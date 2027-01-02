/*
  What it is like outside: the forecast, and anything new about the walks.

  The forecast comes hour by hour from open-meteo.com (free, no key) for three spots, so a verdict can
  look at the hours you would be walking. Notices come from notices.json, which a job on GitHub
  refreshes four times a day (see tools/notices.py). Nothing here touches the page.
*/
const Outside = (() => {
  const SPOTS = { north: [35.95, 14.37], south: [35.84, 14.47], gozo: [36.045, 14.27] };
  const SPOT_OF = { dingli: 'south', zurrieq: 'south', marsaskala: 'south', gozow: 'gozo', gozoe: 'gozo', comino: 'gozo' };
  const DAYS = 10;
  const FIELDS = { t: ['temperature_2m', -10, 55], p: ['precipitation_probability', 0, 100], m: ['precipitation', 0, 200], c: ['weather_code', 0, 99], g: ['wind_gusts_10m', 0, 260], d: ['wind_direction_10m', 0, 360] };
  const WIND = ['the north', 'the north-east', 'the east', 'the south-east', 'the south', 'the south-west', 'the west', 'the north-west'];

  const address = () => 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
    latitude: Object.values(SPOTS).map((s) => s[0]).join(), longitude: Object.values(SPOTS).map((s) => s[1]).join(),
    hourly: Object.values(FIELDS).map((f) => f[0]).join(), wind_speed_unit: 'kmh', timezone: 'Europe/Malta', past_days: 1, forecast_days: DAYS,
  });

  // Keeps only numbers that make sense, filed by day and hour: { north: { '2027-01-02': { t: [24], ... } } }
  const read = (answer) => {
    const list = Array.isArray(answer) ? answer : [answer], out = {};
    Object.keys(SPOTS).forEach((spot, n) => {
      const h = list[n] && list[n].hourly, days = {};
      if (!h || !Array.isArray(h.time)) return;
      h.time.forEach((stamp, i) => {
        const hit = /^(\d{4}-\d\d-\d\d)T(\d\d):/.exec(stamp); if (!hit) return;
        const day = days[hit[1]] ||= Object.fromEntries(Object.keys(FIELDS).map((k) => [k, Array(24).fill(null)]));
        for (const [k, [name, lo, hi]] of Object.entries(FIELDS)) { const v = h[name] && h[name][i]; if (typeof v === 'number' && v >= lo && v <= hi) day[k][+hit[2]] = Math.round(v * 10) / 10; }
      });
      if (Object.keys(days).length) out[spot] = days;
    });
    if (Object.keys(out).length < 3) throw new Error('The forecast came back incomplete');
    return out;
  };

  const sky = (codes) => {
    const worst = Math.max(...codes);
    if (worst >= 95) return 'Thunderstorms';
    if (worst >= 71 && worst <= 77) return 'Hail or snow';
    if (worst >= 80) return 'Showers';
    if (worst >= 61) return worst >= 65 ? 'Heavy rain' : 'Rain';
    if (worst >= 51) return 'Drizzle';
    if (codes.filter((c) => c === 45 || c === 48).length * 2 >= codes.length) return 'Fog';
    const mean = codes.reduce((a, c) => a + Math.min(c, 3), 0) / codes.length;
    return mean < 0.8 ? 'Clear' : mean < 1.8 ? 'Mostly clear' : mean < 2.6 ? 'Some cloud' : 'Cloudy';
  };

  // The weather between two times of a day, in minutes after midnight. Null if it isn't covered.
  const during = (forecast, area, day, from, to) => {
    const days = forecast && forecast.spots && forecast.spots[SPOT_OF[area] || 'north'], d = days && days[day];
    if (!d) return null;
    const a = Math.max(0, Math.floor(from / 60)), b = Math.min(23, Math.max(a, Math.ceil(to / 60) - 1));
    const pick = (k) => d[k].slice(a, b + 1).filter((v) => v !== null), t = pick('t'), g = pick('g'), p = pick('p'), m = pick('m'), c = pick('c');
    if (!t.length || !g.length || !(p.length || m.length)) return null;
    const top = g.indexOf(Math.max(...g)), way = d.d.slice(a, b + 1)[top], rain = p.length ? Math.max(...p) : null;
    // what fell in the 24 hours before setting off, for the clay
    const before = [...((days[yesterday(day)] || {}).m || Array(24).fill(null)).slice(a), ...d.m.slice(0, a)].filter((v) => v !== null);
    return {
      sky: c.length ? sky(c) : 'Mixed', hi: Math.round(Math.max(...t)), lo: Math.round(Math.min(...t)),
      rain: rain === null ? null : Math.round(rain), soaked: p.length > 1 && p.filter((x) => x >= 40).length * 2 > p.length, at: p.length ? a + p.indexOf(rain) : a, mm: Math.round(m.reduce((x, y) => x + y, 0) * 10) / 10,
      gust: Math.round(Math.max(...g)), wind: typeof way === 'number' ? WIND[Math.round(way / 45) % 8] : '', storm: c.some((x) => x >= 95), fog: c.length ? sky(c) === 'Fog' : false,
      before: Math.round(before.reduce((x, y) => x + y, 0) * 10) / 10,
    };
  };
  const yesterday = (day) => new Date(Date.parse(day + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
  const hours = (forecast, area, day) => { const days = forecast && forecast.spots && forecast.spots[SPOT_OF[area] || 'north']; return days && days[day] ? days[day].p : null; };

  const get = async (url, signal) => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
    if (signal) signal.addEventListener('abort', () => stop.abort(), { once: true });
    try { const r = await fetch(url, { signal: stop.signal, cache: 'no-cache', referrerPolicy: 'origin' }); if (!r.ok) throw new Error('Answer ' + r.status); return await r.json(); } finally { clearTimeout(timer); }
  };
  const forecast = async (signal) => ({ at: Date.now(), spots: read(await get(address(), signal)) });

  // Notices are other people's words: keep short plain text and https links, nothing else.
  const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const safe = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' && x.href.length < 500 ? x.href : ''; } catch { return ''; } };
  const sift = (v, known) => {
    if (!v || !Array.isArray(v.items) || !Number.isFinite(Date.parse(v.checked))) throw new Error('The notices came back garbled');
    return {
      checked: Date.parse(v.checked), looked: /^\d{4}-\d\d-\d\d$/.test(v.looked) ? v.looked : '', missing: (Array.isArray(v.missing) ? v.missing : []).slice(0, 8).map((x) => clean(x, 40)),
      items: v.items.slice(0, 80).map((n) => ({
        official: n.kind === 'official', title: clean(n.title, 160), from: clean(n.from, 40), day: /^\d{4}-\d\d-\d\d$/.test(n.day) ? n.day : '', url: safe(n.url),
        hikes: Object.fromEntries((Array.isArray(n.hikes) ? n.hikes.map((id) => [id, null]) : Object.entries(n.hikes || {})).filter(([id]) => known.includes(id)).map(([id, m]) => [id, Number.isFinite(m) ? Math.round(m) : null])),
      })).filter((n) => n.title && n.day),
    };
  };
  const notices = async (url, known, signal) => sift(await get(url, signal), known);

  return { forecast, notices, during, hours, read, sift, address, SPOTS };
})();

if (typeof module !== 'undefined') module.exports = Outside;
