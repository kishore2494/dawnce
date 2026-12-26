// Small UI helpers shared by the app and the portal.
import { esc, cleanPhone } from './util.js?v=202612262056';
import { isDemo, hasBackend, setDemo } from './store.js?v=202612262056';
import { CONFIG } from '../config.js?v=202612262056';
import { t, tIn, langSwitch } from './i18n.js?v=202612262056';
import './report.js'; // uncaught errors on real phones reach the team (supabase/errors.sql)

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/** Open a modal with HTML content. Returns { el, close }. */
export function modal(html, { onClose } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { back.remove(); onClose?.(); };
  // A double tap on the button that opened it must not close it at once: ignore backdrop taps for 400 ms.
  const opened = Date.now();
  back.addEventListener('click', e => {
    if (e.target.closest('[data-close]') || (e.target === back && Date.now() - opened > 400)) close();
  });
  document.body.append(back);
  return { el: back.querySelector('.modal'), close };
}

/** Read a form into a plain object; numbers stay strings unless data-num is set. */
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; continue; } // only the chosen one
    if (el.type === 'checkbox') {
      // data-group has no value, so test that it is present, not that it is truthy.
      if ('group' in el.dataset) { (out[el.name] ||= []); if (el.checked) out[el.name].push(el.dataset.num !== undefined ? Number(el.value) : el.value); }
      else out[el.name] = el.checked;
    } else out[el.name] = el.dataset.num !== undefined ? (el.value === '' ? null : Number(el.value)) : el.value.trim();
  }
  return out;
}

// After a "Forgot password?" link (supa.js fires 'dawnce:recovery'): the person
// is signed in from the link, so ask for the new password before anything else.
addEventListener('dawnce:recovery', e => {
  const m = modal(`<form class="stack" id="pw-form" novalidate>
      <h2>${esc(t('pw.title'))}</h2>
      <div><label for="pw-new">${esc(t('pw.new'))}</label><input id="pw-new" name="pw" type="password" autocomplete="new-password" minlength="8"></div>
      <div class="err" id="pw-err" role="alert"></div>
      <button type="submit">${esc(t('pw.save'))}</button>
    </form>`);
  const f = m.el.querySelector('#pw-form');
  f.pw.focus();
  f.onsubmit = async ev => {
    ev.preventDefault();
    const err = f.querySelector('#pw-err');
    if (f.pw.value.length < 8) { err.textContent = t('auth.pwShort'); return; }
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await e.detail.setPassword(f.pw.value);
      m.close();
      toast(t('pw.done'));
      if (/access_token|type=recovery/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    } catch (x) { err.textContent = x.message; btn.disabled = false; }
  };
});

/** The Dawnce sign (brand guideline v4): the red dot rises as the sun. */
export const SUN = '<svg class="sun" viewBox="0 0 100 70" aria-hidden="true"><path d="M27 62Q28 37 50 36Q73 36 74 61M8 63Q50 57 93 62M50 6L50 22M19 18L29 31M82 17L71 31M4 41L17 46M97 40L84 46" fill="none" stroke="#E62B17" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function demoBar(onReset) {
  if (!isDemo) return '';
  setTimeout(() => {
    $('#demo-reset')?.addEventListener('click', onReset);
    $('#demo-exit')?.addEventListener('click', () => setDemo(false));
  });
  return `<div class="demo-bar">${esc(t('demo.bar'))}<button id="demo-reset">${esc(t('demo.reset'))}</button>${hasBackend ? `<button id="demo-exit">${esc(t('demo.exit'))}</button>` : ''}</div>`;
}

let stopDancer;
async function startDancer(root) {
  stopDancer?.();
  const canvas = root.querySelector('.auth-dancer');
  if (!canvas) return;
  try {
    const { mountDancer } = await import('./dancer.js?v=202612262056');
    if (canvas.isConnected) stopDancer = mountDancer(canvas, { height: 0.74, x: 0.66 });
  } catch { /* the dancer is decoration only */ }
}

/**
 * Sign-in / sign-up screen. Calls onDone(session) after success.
 * mode 'parent' shows sign-up; 'coach' shows sign-in only.
 */
export function authScreen(root, s, { audience, onDone, demoEmail }) {
  let signup = false;
  // Parents see their language; the coach screen stays in English.
  const parent = audience === 'parent';
  const Tx = (k, v) => (parent ? t(k, v) : tIn('en', k, v)); // plain text, for toasts and errors
  const T = (k, v) => esc(Tx(k, v)); // escaped, for HTML
  const render = (error = '') => {
    root.innerHTML = `
      ${demoBar(async () => { await s.reset(); location.reload(); })}
      <div class="auth"><canvas class="auth-dancer" aria-hidden="true"></canvas><div class="auth-box">
        <img class="auth-logo" src="../assets/logo-on-light.svg" alt="${esc(CONFIG.brandName)}">
        ${parent ? `<div class="auth-lang">${langSwitch()}</div>` : ''}
        ${SUN}
        <h1>${esc(CONFIG.programName)}</h1>
        <p class="auth-by">${esc(CONFIG.programName)} by ${esc(CONFIG.brandName)}</p>
        <div class="tag">${audience === 'coach' ? T('auth.tagCoach') : T('auth.tag')}</div>
        <form id="auth-form" novalidate>
          ${signup ? `
            <div class="field"><label for="f-name">${T('parentName')}</label><input id="f-name" name="full_name" autocomplete="name" required></div>
            <div class="field"><label for="f-phone">${T('waNumber')}</label><input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required></div>` : ''}
          ${signup ? `
            <label class="tick"><input type="checkbox" name="consent"> <span>${T('auth.consent')}</span></label>
            <label class="tick"><input type="checkbox" name="media_ok"> <span>${T('auth.mediaOpt')}</span></label>
            <p class="small faint"><a class="faint" href="../privacy/" target="_blank" rel="noopener">${T('privacy')}</a></p>` : ''}
          <div class="field"><label for="f-email">${T('email')}</label><input id="f-email" name="email" type="email" autocomplete="email" required></div>
          <div class="field ${isDemo ? 'hidden' : ''}"><label for="f-pw">${T('auth.password')}</label><input id="f-pw" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8"></div>
          <div class="err" id="auth-err" role="alert">${esc(error)}</div>
          <button type="submit">${signup ? T('auth.create') : T('auth.signIn')}</button>
        </form>
        <div class="switch">
          ${audience === 'coach' ? '' : signup
            ? `${T('auth.have')} <button class="link" data-act="in">${T('auth.signIn')}</button>`
            : `${T('auth.new')} <button class="link" data-act="up">${T('auth.createLink')}</button>`}
          ${!signup && !isDemo ? `<div><button class="link" data-act="forgot">${T('auth.forgot')}</button></div>` : ''}
          ${parent && !/\/delete\//.test(location.pathname) ? `<div style="margin-top:10px"><a class="muted" href="../enroll/">${T('auth.trial')}</a></div>` : ''}
        </div>
        ${isDemo ? `<div class="demo-try"><div class="small muted" style="text-align:center;margin-bottom:10px">${T('auth.tryNoPw')}</div>
          <div class="row"><button class="ghost" data-demo="${esc(demoEmail)}">${audience === 'coach' ? T('auth.tryCoach') : T('auth.tryParent')}</button></div></div>`
          : `<div class="demo-try"><button class="link small muted" data-act="demo-on">${T('auth.seeDemo')}</button></div>`}
      </div></div>`;
    startDancer(root);
  };
  render();

  root.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const demo = e.target.closest('[data-demo]')?.dataset.demo;
    if (act === 'up' || act === 'in') { signup = act === 'up'; render(); }
    if (act === 'demo-on') return setDemo(true);
    if (act === 'forgot') {
      const email = $('#f-email').value.trim();
      if (!email) return render(Tx('auth.typeEmail'));
      // One email per tap: the free mailer allows only 2 an hour for the whole studio.
      const btn = e.target.closest('[data-act]');
      if (btn.disabled) return;
      btn.disabled = true;
      try { await s.resetPassword(email); toast(Tx('auth.resetSent')); } catch (err) { render(err.message); }
      finally { btn.disabled = false; }
    }
    if (demo) { try { onDone(await s.signIn(demo)); } catch (err) { render(err.message); } }
  };
  root.onsubmit = async e => {
    e.preventDefault();
    const f = formData(e.target);
    const btn = e.target.querySelector('button[type=submit]');
    if (!f.email) return showErr(Tx('auth.enterEmail'));
    if (!isDemo && (f.password || '').length < 8) return showErr(Tx('auth.pwShort'));
    if (signup && !f.full_name) return showErr(Tx('auth.enterName'));
    if (signup) { f.phone = cleanPhone(f.phone); if (!f.phone) return showErr(Tx('auth.checkWa')); }
    if (signup && !f.consent) return showErr(Tx('auth.tick'));
    btn.disabled = true;
    try {
      const res = signup ? await s.signUp(f) : await s.signIn(f.email, f.password);
      if (res?.confirm) { signup = false; render(); toast(Tx('auth.confirm')); return; }
      onDone(res);
    } catch (err) { showErr(err.message); btn.disabled = false; }
  };
  function showErr(m) { $('#auth-err').textContent = m; }
}
