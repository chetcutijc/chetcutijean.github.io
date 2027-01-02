/*
  The live map: follows you along a route and warns you when you stray.

  In a browser it uses the phone's GPS while the page is open, and keeps the screen awake. In the
  iPhone app, window.Phone does the following instead, so it carries on with the phone locked, and
  this file only shows the result. Either way route.js does the thinking.
*/
const Live = (() => {
  const $ = (id) => document.getElementById(id);
  const phone = window.Phone && window.Phone.follow ? window.Phone : null;
  let app = null, map = null, hike = null, trail = null, s = null, v = null;
  let watch = null, lock = null, tick = null, sound = true, audio = null, lost = false, refused = false, mute = false, asking = false, heading = null, saved = 0, bell = null, awake = true;

  /* words */
  const far = (m) => m >= 950 ? (m / 1000).toFixed(1) + ' km' : Math.max(10, m < 300 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50) + ' m';
  const now = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
  const long = (min) => min < 1.5 ? 'a minute' : app.span(min);
  const text = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };

  const headline = () => {
    if (asking) return ['Stop following?', v.walked > 100 ? 'You’ve walked ' + far(v.walked) + ' of it.' : 'The map closes and the alerts stop.'];
    if (refused) return ['Location is off', phone ? 'Turn it on for Malta Hikes in Settings. The map still works.' : 'Allow it for this site, then open the map again. On an iPhone that’s Settings, Privacy & Security, Location Services, Safari Websites.'];
    if (v.phase === 'done') return ['That’s the walk done', far(v.walked) + ' in ' + app.span(took()) + '.'];
    if (v.phase === 'wait') return ['Looking for you', lost ? 'No GPS yet. It comes quicker out in the open.' : 'This can take a minute.'];
    const weak = lost ? 'No GPS for ' + long((Date.now() - v.fix.t) / 60000) + '. ' : v.weak ? 'Weak GPS, so this may be out. ' : '';
    if (v.phase === 'before') return ['Head for the route', weak + 'It’s ' + far(v.off) + ' ' + v.where + ' of you.'];
    if (v.phase === 'off') return ['You’ve left the route', weak + 'It’s ' + far(v.off) + ' to the ' + v.where + '.'];
    const n = v.next, t = 'About ' + long(v.toNext);
    const meal = trail.stops.find((w) => w.lunch), [x, y] = trail.toXY(v.fix.lat, v.fix.lon);
    if (meal && s.ate && v.fix.t - s.ate < 75 * 60000 && Math.hypot(meal.xy[0] - x, meal.xy[1] - y) < 90) return ['Lunch at ' + meal.name, weak + 'Then ' + far(n.metres) + ' to ' + (n.name || (trail.loop ? 'the end' : 'the finish')) + '.'];
    return [far(n.metres) + ' to ' + (n.name || (trail.loop ? 'the end' : 'the finish')), weak + (n.lunch ? t + ', then lunch.' : t + '.')];
  };
  const took = () => s.fix ? (s.fix.t - s.started) / 60000 : 0;

  const paint = () => {
    v = Trail.view(trail, s); const [h, p] = headline(), dusk = app.sun(app.today()).down, back = now() + v.mins;
    $('live').className = v.phase === 'done' ? 'done' : asking || refused ? '' : v.phase === 'off' ? 'off' : '';
    text('lh', h); text('lp', p);
    text('n0', v.phase === 'done' ? '0 m' : far(v.left)); text('n1t', v.phase === 'done' ? 'Finished' : 'Back at');
    text('n1', v.phase === 'done' && s.fix ? app.hm(app.minutes(s.fix.t)) : app.hm(back % 1440)); text('n2', app.hm(dusk));
    $('dusk').classList.toggle('late', v.phase !== 'done' && back > dusk - 30);
    text('aim', map.mode() === 'me' ? 'Whole route' : 'Back to me'); $('aim').hidden = map.mode() === 'all' && !v.fix;
    map.place({ ...v, heading, lost, path: s.path });
  };

  const keys = () => {
    const make = (t, go, main) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (main) b.className = 'main'; b.onclick = go; return b; };
    const list = asking ? [make('Keep going', () => ask(false), true), ...(v.walked > 800 ? [make('Stop and save', () => close(true))] : []), make('Stop', () => close(false))]
      : v.phase === 'done' ? [make('Save the walk', () => close(true), true), make('Keep going', again), make('Close', () => close(false))]
        : [...(phone && phone.settings && (refused || mute) ? [make('Settings', phone.settings, true)] : []), make('Stop', () => v.at === null && !v.walked ? close(false) : ask(true)), ...(refused ? [] : [make(sound ? 'Sound on' : 'Sound off', () => { sound = !sound; if (phone) phone.sound(sound); if (sound) beep('back'); keys(); })]), make('Help', help)];
    $('keys').replaceChildren(...list);
    $('ltip').textContent = asking || v.phase === 'done' ? '' : phone ? refused ? '' : mute ? 'Notifications are off, so it can’t warn you with the phone locked. Turn them on for Malta Hikes in Settings.' : 'You can lock the phone. It buzzes if you leave the route.' : awake ? 'Keep this screen open. If the phone locks, following stops until you open it again.' : 'This phone won’t let a page keep the screen on, so set Auto-Lock to Never while you walk.';
  };
  const ask = (on) => { asking = on; paint(); keys(); };
  const again = () => { Trail.resume(s); if (phone) phone.resume(); paint(); keys(); keep(true); };
  const help = () => {
    const f = v.fix, by = f && trail.stops.map((w) => [Math.hypot(...[0, 1].map((i) => w.xy[i] - trail.toXY(f.lat, f.lon)[i])), w.name]).sort((a, b) => a[0] - b[0])[0];
    const p = $('where'); p.textContent = f ? 'Tell them where you are: ' : 'There’s no GPS position yet. Say which walk you’re on: ';
    const b = document.createElement('b'); b.textContent = f ? f.lat.toFixed(5) + ', ' + f.lon.toFixed(5) : hike.n; p.append(b, f ? '. That’s ' + (by[0] < 60 ? 'at ' : far(by[0]) + ' from ') + by[1] + ', on the walk ' + hike.n + '.' : '.');
    $('sos').hidden = false; $('sosx').focus();
  };

  /* what just happened */
  const tell = (t, secs) => { clearTimeout(bell); $('bt').textContent = t; $('bell').hidden = false; if (secs) bell = setTimeout(() => { $('bell').hidden = true; }, secs * 1000); };
  const react = (events) => {
    for (const e of events) {
      if (e.kind === 'join' && map.mode() === 'all') map.aim('me');
      if (e.kind === 'off') { asking = false; beep('off'); $('aloud').textContent = headline().join('. '); if (map.mode() !== 'me') map.aim('me'); }
      if (e.kind === 'back') { beep('back'); tell('Back on the route.', 6); }
      if (e.kind === 'stop' && e.lunch) tell(e.name + '. Time for lunch.', 15);
      if (e.kind === 'risk') { beep('risk'); tell(e.name + ' is an official falling-rock area' + (e.length > 150 ? ', beside the route for the next ' + far(e.length) : '') + '. Stay on the route and back from the edge.'); }
      if (e.kind === 'done') { beep('back'); asking = false; $('bell').hidden = true; }
    }
    if (events.length) keys();
  };
  const feed = (fix, dir) => { heading = dir; lost = false; const events = Trail.step(trail, s, fix); paint(); react(events); if (events.some((e) => e.kind !== 'join')) paint(); keep(events.length > 0); };

  /* sound: short tones that carry outdoors, also with the phone on silent where the browser allows it */
  const TONES = { off: [[880, 0], [660, 0.22], [880, 0.44], [660, 0.66], [880, 0.88]], risk: [[740, 0], [740, 0.3]], back: [[520, 0], [780, 0.16]] };
  const beep = (kind) => {
    try { if (kind !== 'back') navigator.vibrate?.(kind === 'off' ? [300, 120, 300, 120, 500] : [200, 100, 200]); } catch { /* not allowed */ }
    if (!sound || phone || !audio) return;
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback'; audio.resume();
      for (const [hz, at] of TONES[kind]) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + 0.05 + at; o.type = kind === 'back' ? 'sine' : 'square'; o.frequency.value = hz; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(kind === 'back' ? 0.25 : 0.32, t + 0.015); g.gain.setValueAtTime(kind === 'back' ? 0.25 : 0.32, t + 0.14); g.gain.linearRampToValueAtTime(0, t + 0.19); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.2); }
      setTimeout(() => { if (navigator.audioSession) navigator.audioSession.type = 'auto'; }, 1600);
    } catch { /* the alert on screen still shows */ }
  };

  /* the phone's side: position, screen, memory */
  const listen = () => {
    if (!navigator.geolocation) { refused = true; paint(); return; }
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = navigator.geolocation.watchPosition((p) => { refused = false; feed({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: p.timestamp || Date.now() }, p.coords.speed > 0.5 ? p.coords.heading : null); },
      (e) => { if (e.code === 1) { refused = true; paint(); keys(); } }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 60000 });
  };
  const start = (from) => { if (!phone) { listen(); return; } phone.follow(hike, from, sound).then(() => { if (refused) { refused = false; paint(); keys(); } }, () => { refused = true; paint(); keys(); }); };
  const stayOn = async () => { if (phone) return; try { lock = await navigator.wakeLock.request('screen'); awake = true; } catch { if (!document.hidden) awake = false; } if (hike) keys(); };
  const keep = (sure) => { if (hike && (sure || Date.now() - saved > 10000)) { saved = Date.now(); app.store.set('live', { hike: hike.id, day: app.today(), sound, state: s }); } };
  const seen = () => { if (!hike) return; if (document.hidden) keep(true); else { stayOn(); if (!phone || refused) start(s); paint(); } };
  const leave = () => { if (!hike) return; history.pushState({ live: 1 }, ''); if (v.phase !== 'done') ask(true); };   // a swipe back shouldn't end a walk

  const open = async (h, from) => {
    hike = h; trail = Trail.lay(h); s = from ? from.state : Trail.begin(Date.now()); sound = from ? from.sound !== false : sound;
    lost = refused = mute = asking = false; heading = null; v = Trail.view(trail, s);
    if (!phone) try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { audio = null; }
    document.body.classList.add('walking'); document.querySelector('main').inert = true; $('live').hidden = false; $('bell').hidden = $('sos').hidden = true;
    map ||= Chart.on($('chart'), () => paint()); history.pushState({ live: 1 }, '');
    map.show(trail).catch(() => tell('The map couldn’t be loaded, but the route and the alerts still work.')); paint(); keys(); if (s.at !== null) map.aim('me');
    addEventListener('popstate', leave); document.addEventListener('visibilitychange', seen); addEventListener('pagehide', seen);
    const opened = Date.now();
    tick = setInterval(() => { const quiet = Date.now() - Math.max(s.fix ? s.fix.t : 0, opened); lost = quiet > 45000 && v.phase !== 'done'; if (!document.hidden) paint(); }, 5000);
    keep(true); stayOn(); start(from ? s : null);
  };
  const close = (log) => {
    if (log) app.walked({ hike: hike.id, day: app.dayOf(s.started), km: Math.round(s.walked / 100) / 10, mins: Math.round(took()) });
    if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; clearInterval(tick); if (lock) lock.release().catch(() => {}); lock = null; if (phone) phone.stop();
    removeEventListener('popstate', leave); document.removeEventListener('visibilitychange', seen); removeEventListener('pagehide', seen);
    const h = hike; hike = null; map.hide(); app.store.set('live', null); $('live').hidden = true; document.body.classList.remove('walking'); document.querySelector('main').inert = false;
    if (history.state && history.state.live) history.back(); app.closed(h, log);
  };

  const setup = (given) => {
    app = given; $('aim').onclick = () => { map.aim(map.mode() === 'me' ? 'all' : 'me'); paint(); }; $('bx').onclick = () => { $('bell').hidden = true; }; $('sosx').onclick = () => { $('sos').hidden = true; };
    // the iPhone app reports each step here
    if (phone) addEventListener('phone', (e) => { if (!hike) return; const d = e.detail; if (d.refused) { refused = true; paint(); keys(); return; } const was = [refused, mute, v.phase].join(); refused = lost = false; mute = d.mute === true; s = d.state; heading = d.heading; paint(); react(d.events || []); if (was !== [refused, mute, v.phase].join()) keys(); keep(false); });
  };
  const going = () => { const l = app.store.get('live'); return l && l.state && Date.now() - (l.state.fix ? l.state.fix.t : l.state.started) < 8 * 36e5 ? l : null; };   // a finished one still needs saving

  return { setup, open, going, far, get on() { return !!hike; } };
})();
