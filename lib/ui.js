// Small UI helpers shared by the app and the portal.
import { esc, cleanPhone } from './util.js?v=202612192039';
import { isDemo, hasBackend, setDemo } from './store.js?v=202612192039';
import { CONFIG } from '../config.js?v=202612192039';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.append(el); }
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
  back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  document.body.append(back);
  return { el: back.querySelector('.modal'), close };
}

/** Read a form into a plain object; numbers stay strings unless data-num is set. */
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') {
      // data-group has no value, so test that it is present, not that it is truthy.
      if ('group' in el.dataset) { (out[el.name] ||= []); if (el.checked) out[el.name].push(el.dataset.num !== undefined ? Number(el.value) : el.value); }
      else out[el.name] = el.checked;
    } else out[el.name] = el.dataset.num !== undefined ? (el.value === '' ? null : Number(el.value)) : el.value.trim();
  }
  return out;
}

export function demoBar(onReset) {
  if (!isDemo) return '';
  setTimeout(() => {
    $('#demo-reset')?.addEventListener('click', onReset);
    $('#demo-exit')?.addEventListener('click', () => setDemo(false));
  });
  return `<div class="demo-bar">Demo · sample data on this device<button id="demo-reset">Reset</button>${hasBackend ? '<button id="demo-exit">Exit</button>' : ''}</div>`;
}

let stopDancer;
async function startDancer(root) {
  stopDancer?.();
  const canvas = root.querySelector('.auth-dancer');
  if (!canvas) return;
  try {
    const { mountDancer } = await import('./dancer.js?v=202612192039');
    if (canvas.isConnected) stopDancer = mountDancer(canvas, { height: 0.74, x: 0.66 });
  } catch { /* the dancer is decoration only */ }
}

/**
 * Sign-in / sign-up screen. Calls onDone(session) after success.
 * mode 'parent' shows sign-up; 'coach' shows sign-in only.
 */
export function authScreen(root, s, { audience, onDone, demoEmail }) {
  let signup = false;
  const render = (error = '') => {
    root.innerHTML = `
      ${demoBar(async () => { await s.reset(); location.reload(); })}
      <div class="auth"><canvas class="auth-dancer" aria-hidden="true"></canvas><div class="auth-box">
        <img class="auth-logo" src="../assets/lt-website-header-white.svg" alt="${esc(CONFIG.brandName)}">
        <h1>${esc(CONFIG.programName)}</h1>
        <div class="tag">${audience === 'coach' ? 'Coach portal' : 'Morning dance, every day'}</div>
        <form id="auth-form" novalidate>
          ${signup ? `
            <div class="field"><label for="f-name">Parent's name</label><input id="f-name" name="full_name" autocomplete="name" required></div>
            <div class="field"><label for="f-phone">WhatsApp number</label><input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required></div>` : ''}
          ${signup ? `
            <label class="tick"><input type="checkbox" name="consent"> <span>I am the parent or guardian. I agree that the coach sees my child's practice videos and class attendance, only to teach and give feedback.</span></label>
            <label class="tick"><input type="checkbox" name="media_ok"> <span>Optional: Locker Tamizh may share my child's clips in its posts.</span></label>` : ''}
          <div class="field"><label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" required></div>
          <div class="field ${isDemo ? 'hidden' : ''}"><label for="f-pw">Password</label><input id="f-pw" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8"></div>
          <div class="err" id="auth-err">${esc(error)}</div>
          <button type="submit">${signup ? 'Create account' : 'Sign in'}</button>
        </form>
        <div class="switch">
          ${audience === 'coach' ? '' : signup
            ? `Have an account? <button class="link" data-act="in">Sign in</button>`
            : `New to Dawnce? <button class="link" data-act="up">Create an account</button>`}
          ${!signup && !isDemo ? `<div><button class="link" data-act="forgot">Forgot password?</button></div>` : ''}
        </div>
        ${isDemo ? `<div class="demo-try"><div class="small muted" style="text-align:center;margin-bottom:10px">Try the demo without a password</div>
          <div class="row"><button class="ghost" data-demo="${esc(demoEmail)}">Try as ${audience === 'coach' ? 'coach' : 'parent'}</button></div></div>`
          : `<div class="demo-try"><button class="link small muted" data-act="demo-on">See a demo with sample data</button></div>`}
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
      if (!email) return render('Type your email first, then tap "Forgot password?".');
      try { await s.resetPassword(email); toast('Reset link sent. Check your email.'); } catch (err) { render(err.message); }
    }
    if (demo) { try { onDone(await s.signIn(demo)); } catch (err) { render(err.message); } }
  };
  root.onsubmit = async e => {
    e.preventDefault();
    const f = formData(e.target);
    const btn = e.target.querySelector('button[type=submit]');
    if (!f.email) return showErr('Enter your email.');
    if (!isDemo && (f.password || '').length < 8) return showErr('Password needs at least 8 characters.');
    if (signup && !f.full_name) return showErr('Enter your name.');
    if (signup) { f.phone = cleanPhone(f.phone); if (!f.phone) return showErr('Check the WhatsApp number: 10 digits, like 98765 43210.'); }
    if (signup && !f.consent) return showErr('Please tick the box to agree, so the coach can see the practice videos.');
    btn.disabled = true;
    try {
      const res = signup ? await s.signUp(f) : await s.signIn(f.email, f.password);
      if (res?.confirm) { signup = false; render(); toast('Check your email to confirm, then sign in.'); return; }
      onDone(res);
    } catch (err) { showErr(err.message); btn.disabled = false; }
  };
  function showErr(m) { $('#auth-err').textContent = m; }
}
