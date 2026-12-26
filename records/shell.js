// Records: sign-in page. The app itself is an encrypted file; its key is handed out by the
// database only to the owner, and only after the second sign-in step.
(() => {
  'use strict';
  if (window.top !== window.self) { document.body.textContent = ''; return; }   // never run inside another page

  const BUILD = '20261226-4b393a';
  const URL_ = 'https://jcheoqzbkfavjwuyesku.supabase.co';
  const KEY = 'sb_publishable_5xj3YyY41_49kcQ6OQR4dg_lbf1ryRl';
  const STORE = 'jc-records-session';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const view = $('#view');
  let opened = false;

  // The sign-in lives in this tab only. The other apps on this site keep theirs in localStorage, which is shared.
  const mem = new Map();
  const box = {
    getItem: k => { try { return sessionStorage.getItem(k); } catch { return mem.get(k) ?? null; } },
    setItem: (k, v) => { try { sessionStorage.setItem(k, v); } catch { mem.set(k, v); } },
    removeItem: k => { try { sessionStorage.removeItem(k); } catch { /* fall through */ } mem.delete(k); }
  };
  if (!window.supabase || !window.crypto?.subtle || !window.DecompressionStream) {
    view.innerHTML = '<div class="card">This browser is too old or a file did not load. Update it, or reload the page.</div>';
    return;
  }
  const sb = supabase.createClient(URL_, KEY, {
    auth: { storage: box, storageKey: STORE, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  const offline = e => !!e && (e.name === 'AuthRetryableFetchError' || e.status === 0 || /fetch|network|load failed|abort|timed out/i.test(e.message || ''));
  function say(e) {
    if (offline(e)) return 'No connection. Check your signal and try again.';
    switch (e?.code) {
      case 'invalid_credentials': return 'Wrong email or password.';
      case 'mfa_verification_failed': return 'That code did not match. Codes change every 30 seconds, so try the current one.';
      case 'mfa_challenge_expired': return 'That took too long. Enter the current code.';
      case 'over_request_rate_limit': return 'Too many tries. Wait a minute, then try again.';
      case 'mfa_totp_enroll_not_enabled': case 'mfa_totp_verify_not_enabled': return 'Two-step sign-in is switched off in Supabase (Authentication, then Multi-Factor). Turn on TOTP and come back.';
      default: return e?.message || 'Something went wrong. Try again.';
    }
  }
  const busy = (form, on) => form.querySelectorAll('button, input').forEach(el => { el.disabled = on; });

  // ---------- step 1: email and password ----------
  function signIn(note) {
    view.innerHTML = `<div class="card">
      ${note ? `<p class="small" style="margin-bottom:.8rem">${esc(note)}</p>` : ''}
      <p class="small muted" style="margin-bottom:.8rem">Sign in with your Gear Locker account (the one Vehicles uses).</p>
      <form>
        <label>Email<input type="email" name="email" autocomplete="username" required></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
        <button class="primary">Continue</button>
        <p class="err" role="alert"></p>
      </form></div>`;
    const form = view.querySelector('form'), err = view.querySelector('.err');
    form.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      const email = form.email.value.trim(), password = form.password.value;
      busy(form, true);
      const { error } = await sb.auth.signInWithPassword({ email, password }).catch(error => ({ error }));
      busy(form, false);
      if (error) { err.textContent = say(error); return; }
      secondStep();
    });
  }

  // ---------- step 2: code ----------
  async function secondStep() {
    view.innerHTML = '<p class="muted">Checking…</p>';
    const { data: level, error: e1 } = await sb.auth.mfa.getAuthenticatorAssuranceLevel().catch(error => ({ error }));
    if (!e1 && level.currentLevel === 'aal2') return openApp();
    const { data, error } = await sb.auth.mfa.listFactors().catch(error => ({ error }));
    if (error) return retry(say(error), secondStep);
    const ready = data.totp.filter(f => f.status === 'verified');
    if (ready.length) return askCode(ready);
    // Half-finished set-ups from earlier would only get in the way
    for (const f of (data.all || []).filter(f => f.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
    enrol();
  }

  const codeInput = '<input class="code" name="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" aria-label="6-digit code" required>';
  function wireCode(form, check) {
    const err = form.querySelector('.err'); let running = false;
    const go = async () => {
      const code = form.code.value.replace(/\D/g, '');
      if (running) return;
      if (code.length !== 6) { err.textContent = 'Enter all 6 digits.'; return; }
      running = true; err.textContent = ''; busy(form, true);
      const error = await check(code).catch(x => x);
      running = false; busy(form, false);
      if (error) { err.textContent = say(error); form.code.value = ''; form.code.focus(); } else openApp();
    };
    form.addEventListener('submit', e => { e.preventDefault(); go(); });
    form.code.addEventListener('input', () => { if (form.code.value.replace(/\D/g, '').length === 6) go(); });
  }
  function askCode(factors) {
    view.innerHTML = `<div class="card"><p class="small muted" style="margin-bottom:.8rem">Enter the 6-digit code from your authenticator (on iPhone: the Passwords app).</p>
      <form>${codeInput}<button class="primary">Unlock</button><p class="err" role="alert"></p></form>
      <button class="link small" id="other">Use another account</button></div>`;
    const form = view.querySelector('form');
    wireCode(form, async code => {
      let last;
      for (const f of factors) {              // a backup authenticator works too
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code });
        if (!error) return null;
        last = error; if (offline(error)) break;
      }
      return last;
    });
    $('#other').addEventListener('click', () => lock());
    form.code.focus();
  }

  async function enrol() {
    const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Records ${new Date().toISOString().slice(0, 16)}`, issuer: 'JC Records' }).catch(error => ({ error }));
    if (error) return retry(say(error), secondStep);
    const uri = /^otpauth:\/\//.test(data.totp.uri) ? data.totp.uri : '';
    view.innerHTML = `<div class="card">
      <h2 style="font-size:1.1rem;color:#fff;margin-bottom:.5rem">Set up two-step sign-in</h2>
      <p class="small muted" style="margin-bottom:.8rem">You do this once. Until it is done, the database refuses to open Records, even with the right password.</p>
      <ol class="small"><li>On this phone, tap <b>Add to authenticator</b>. On a computer, scan the square with your phone.</li><li>Type the 6-digit code it shows.</li></ol>
      <div class="stack"><a class="btn primary center" href="${esc(uri)}">Add to authenticator</a></div>
      <img class="qr" alt="QR code for your authenticator app" src="${esc(data.totp.qr_code)}">
      <details><summary>Type the key in by hand</summary><div class="key">${esc(data.totp.secret)}</div></details>
      <p class="small muted" style="margin-bottom:.8rem">Keep a copy of that key on paper somewhere safe. It is the way back in if you lose the phone.</p>
      <form>${codeInput}<button class="primary">Finish</button><p class="err" role="alert"></p></form></div>`;
    wireCode(view.querySelector('form'), async code => (await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code })).error);
  }

  // ---------- step 3: fetch, unlock and start the app ----------
  const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  async function openApp() {
    if (opened) return;
    view.innerHTML = '<p class="muted">Opening…</p>';
    const { data: key, error } = await sb.rpc('vt_open').then(r => r, error => ({ error }));
    if (error) {
      if (/VT_LOCKED|permission denied/.test(error.message || '')) return lock('This account cannot open Records.');
      if (/JWT|token/i.test(error.message || '')) return lock('Your sign-in ran out. Sign in again.');
      return retry(offline(error) ? say(error) : 'The database is not answering. Try again in a minute.', openApp);
    }
    try {
      const res = await fetch(`app.bin?v=${BUILD}`);
      if (!res.ok) throw new Error('download');
      const buf = new Uint8Array(await res.arrayBuffer());
      const k = await crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, k, buf.slice(12));
      const app = JSON.parse(await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
      const style = document.createElement('style'); style.textContent = app.css; document.head.append(style);
      const src = URL.createObjectURL(new Blob([app.js], { type: 'text/javascript' })), tag = document.createElement('script');
      await new Promise((ok, no) => { tag.onload = ok; tag.onerror = () => no(new Error('the app was blocked')); tag.src = src; document.head.append(tag); });
      const mount = window.jcRecords; delete window.jcRecords; tag.remove(); URL.revokeObjectURL(src);
      const { data: { session } } = await sb.auth.getSession();
      await mount({ sb, key: k, uid: session.user.id, root: $('#app'), lock, build: BUILD });
      opened = true;
      $('#gate').hidden = true; $('#app').hidden = false; view.textContent = '';
    } catch (e) {
      $('#app').textContent = '';
      retry(e.name === 'OperationError' ? 'The app file and its key do not match. Reload the page; if it stays, the last update went wrong.' : offline(e) || e.net || e.message === 'download' ? 'Could not download the app. Check your signal.' : `Could not start: ${e.message}`, () => location.reload());
    }
  }
  function retry(msg, again) {
    view.innerHTML = `<div class="card"><p style="margin-bottom:.8rem">${esc(msg)}</p><button class="primary">Try again</button></div>`;
    view.querySelector('button').addEventListener('click', again);
  }

  // Ends this session everywhere it matters: on the server, in this tab, and in memory (by reloading).
  async function lock(note) {
    try { if (note) sessionStorage.setItem('jc-records-note', note); } catch { /* no storage */ }
    await Promise.race([sb.auth.signOut({ scope: 'local' }).catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
    box.removeItem(STORE);
    location.reload();
  }

  (async () => {
    let note = null;
    try { note = sessionStorage.getItem('jc-records-note'); sessionStorage.removeItem('jc-records-note'); } catch { /* no storage */ }
    const { data } = await sb.auth.getSession().catch(() => ({ data: {} }));
    if (!data?.session) return signIn(note);
    try {                                       // came back to this tab after the lock time had passed
      const [last, minutes] = JSON.parse(sessionStorage.getItem('jc-records-use'));
      sessionStorage.removeItem('jc-records-use');
      if (Date.now() - last > minutes * 60000) return lock(`Locked after ${minutes} minutes without use.`);
    } catch { /* first visit in this tab */ }
    secondStep();
  })();
})();
