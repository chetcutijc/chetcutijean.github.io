/*
  Runs before the web app does, and gives it window.Phone: what the iPhone can do and a page can't.
  KEPT is what the app has saved, and GOING is whether it's following a walk. Page.swift answers.
*/
const ask = (what, more) => webkit.messageHandlers.phone.postMessage({ what, ...more });
const quietly = (what, more) => { ask(what, more).catch(() => {}); };

// The app's copy of a walk in progress is the newest. For the rest, it fills in what iOS cleared.
try {
  if (KEPT.live) localStorage.setItem('hikes-live', KEPT.live); else localStorage.removeItem('hikes-live');
  for (const key of Object.keys(KEPT)) if (localStorage.getItem('hikes-' + key) === null) localStorage.setItem('hikes-' + key, KEPT[key]);
} catch { /* the page reads Phone.kept instead */ }

window.Phone = {
  kept: KEPT,
  going: GOING,
  follow: (hike, state, sound) => ask('follow', { hike: JSON.stringify(hike), state: state ? JSON.stringify(state) : null, sound }),
  stop: () => quietly('stop'),
  resume: () => quietly('resume'),
  sound: (on) => quietly('sound', { on }),
  settings: () => quietly('settings'),
  share: (id) => ask('share', { id }),
  keep: (key, text) => quietly('keep', { key, text }),
};
