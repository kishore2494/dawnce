// The kids' screen of the parent app (ages up to 12): big pictures, few words.
//
//   kidsHome(ctx), kidsLocker(ctx)   -> HTML for the Today and Progress tabs
//   kidsMount(root, ctx)             starts the dancer in the scene after a render
//   lockIt({ name, onDone })         the "Lock It!" freeze game, about one minute
//   dancedDates(ctx)                 -> Set of days this child danced
//
// How the rewards work, on purpose:
// - Rewards are for turning up and dancing, never for winning. No ranking of children.
// - Days danced only go up. A missed day takes nothing away and is never shown as a loss.
// - Every sticker shows how many days it needs: no surprise boxes, nothing to buy.
// - The day has an end: three things, then the sun is up and the app says "see you tomorrow".
import { t } from './i18n.js?v=202612261846';
import { esc, today, addDays, weekday, dayName, firstName } from './util.js?v=202612261846';
import { DANCER } from '../assets/dancer.js?v=202612261846';
import { mountDancer } from './dancer.js?v=202612261846';

export const STICKERS = [1, 3, 5, 8, 12, 16, 20, 25, 30, 40, 50, 60];
const POSES = [10, 25, 41, 55, 67, 4, 18, 33, 48, 61, 71, 37];

/** Days this child danced: came to class, sent a video, or played Lock It! */
export function dancedDates({ st, attendance, videos, danceDays }) {
  const mine = r => r.student_id === st.id;
  return new Set([
    ...attendance.filter(a => mine(a) && a.status === 'present').map(a => a.date),
    ...videos.filter(mine).map(v => today(new Date(v.created_at))),
    ...danceDays.filter(mine).map(d => d.date),
  ]);
}

const poseCache = {};
function pose(i) {
  return (poseCache[i] ||= DANCER.f[POSES[i]].map(c => {
    let d = '';
    for (let j = 0; j < c.length; j += 2) d += (j ? 'L' : 'M') + Math.round(c[j]) + ' ' + Math.round(c[j + 1]);
    return d + 'Z';
  }).join(''));
}
const sticker = (i, got) => `<svg class="sticker ${got ? 'got' : ''} s${i % 3}" viewBox="-140 0 1000 1000" aria-hidden="true"><circle cx="360" cy="500" r="490"/><g transform="translate(0 40) scale(.94)"><path d="${pose(i)}" fill-rule="evenodd"/></g></svg>`;

const I = {
  tick: '<path d="M5 13l4.5 4.5L19 7.5"/>',
  join: '<rect x="2" y="6" width="14" height="12" rx="3"/><path d="M16 10l6-3v10l-6-3z"/>',
  hand: '<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.500a1.500 1.500 0 0 1 3 0V11m0-4.500a1.500 1.500 0 0 1 3 0V15a6 6 0 0 1-6 6c-3 0-4.500-1.500-6-4.500l-1.700-3.300a1.500 1.500 0 0 1 2.600-1.500L8 14"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  show: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
};
const icon = k => `<svg class="k-ic" viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

function mission({ key, act, ico, title, sub, done, attrs = '' }) {
  return `<button class="mission ${done ? 'done' : ''}" ${act && !done ? `data-act="${act}"` : ''} data-mission="${key}" ${attrs} ${!act && !done ? 'disabled' : ''}>
    <span class="m-ic">${icon(ico)}</span><span class="m-tx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>
    <span class="m-ok">${done ? icon('tick') : ''}</span></button>`;
}

/** The three things of today. On a day without class there are two. */
export function missions(ctx) {
  const { st, cls, attendance, videos, danceDays } = ctx;
  const td = today();
  const came = attendance.some(a => a.student_id === st.id && a.date === td && a.status === 'present');
  const list = [];
  if (cls.today || came) list.push({ key: 'class', ico: 'hand', title: t(cls.home ? 'kid.home' : 'kid.class'), act: cls.open ? 'checkin' : '', sub: came ? '' : cls.open ? t('kid.tapNow') : cls.over ? '' : cls.time, done: came, gone: cls.over && !came });
  list.push({ key: 'lock', ico: 'lock', title: t('kid.lockit'), act: 'lockit', sub: t('kid.lockitSub'), done: danceDays.some(d => d.student_id === st.id && d.date === td) });
  list.push({ key: 'show', ico: 'show', title: t('kid.show'), act: 'record', sub: t('kid.showSub'), done: videos.some(v => v.student_id === st.id && today(new Date(v.created_at)) === td) });
  return list.filter(m => !m.gone); // a class that is over is not a "failed" task
}

export function kidsHome(ctx) {
  const { st, live, feedback, starsHtml } = ctx;
  const list = missions(ctx);
  const n = list.filter(m => m.done).length;
  const all = n === list.length;
  const days = dancedDates(ctx);
  const td = today();
  const mon = addDays(td, -((weekday(td) + 6) % 7));
  const next = STICKERS.findIndex(x => x > days.size);
  return `
    <section class="scene ${all ? 'up' : ''}" style="--p:${n / list.length}">
      <div class="scene-sun"></div><div class="scene-rays"></div>
      <canvas aria-hidden="true"></canvas>
      <div class="scene-name">${t('kid.hi')}<br><span class="name-word">${esc(firstName(st.name))}</span></div>
    </section>
    <p class="scene-say" role="status">${all ? t('kid.allDone') : t(n ? 'kid.moreSun' : 'kid.raiseSun')}</p>
    ${live}
    <div class="missions">${list.map(mission).join('')}</div>
    <div class="week" aria-label="${t('kid.week')}">${[0, 1, 2, 3, 4, 5, 6].map(i => {
      const d = addDays(mon, i);
      return `<div class="${days.has(d) ? 'on' : ''} ${d === td ? 'now' : ''}"><i></i><span>${dayName(weekday(d), true)}</span></div>`;
    }).join('')}</div>
    ${next < 0 ? '' : `<button class="card next-sticker" data-tab="progress">${sticker(next, false)}<span class="grow"><b>${t('kid.nextSticker')}</b><small>${t(STICKERS[next] - days.size === 1 ? 'kid.day1' : 'kid.dayN', { n: STICKERS[next] - days.size })}</small></span><span aria-hidden="true">›</span></button>`}
    ${feedback ? `<div class="card coach-says"><small>${t('kid.coachSays')}</small>${starsHtml(feedback.stars)}<p class="quote serif">“${esc(feedback.feedback || t('today.wellDone'))}”</p></div>` : ''}`;
}

export function kidsLocker(ctx) {
  const n = dancedDates(ctx).size;
  const got = STICKERS.filter(x => x <= n).length;
  return `
    <div class="hello"><h1 class="serif big">${t('kid.locker')}</h1></div>
    <div class="locker-top"><b>${n}</b><span>${t(n === 1 ? 'kid.danced1' : 'kid.dancedN')}</span></div>
    <div class="locker">${STICKERS.map((need, i) => `<div class="${i < got ? 'got' : ''}">${sticker(i, i < got)}<span>${need}</span></div>`).join('')}</div>
    <div class="card team"><b id="team-n">…</b><span>${t('kid.team', { month: esc(ctx.monthName) })}</span></div>`;
}

let stopScene = null;
export function kidsMount(root) {
  stopScene?.(); stopScene = null;
  const c = root.querySelector('.scene canvas');
  if (c) stopScene = mountDancer(c, { height: 0.8, base: 0.97, hold: 1.2, powder: false });
}

// ---------- Lock It! ----------
// The dancer moves and the beat plays: dance. The beat stops and the screen turns red: freeze.
// Eight rounds, about a minute. The freeze always lands on the brand's "lock".

let ac = null;
function tone(freq, at, len, type = 'square', vol = 0.05) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(ac.destination); o.start(at); o.stop(at + len);
  return o;
}
function kick(at) { tone(150, at, 0.16, 'sine', 0.5).frequency.exponentialRampToValueAtTime(45, at + 0.14); }

export function lockIt({ name, onDone }) {
  if (document.querySelector('.lockit')) return;
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch { ac = null; }
  const el = document.createElement('div');
  el.className = 'lockit';
  el.innerHTML = `<button class="lk-x" aria-label="${esc(t('close'))}">✕</button><div class="lk-dots">${'<i></i>'.repeat(8)}</div>
    <canvas></canvas><div class="lk-word" role="status"></div>`;
  document.body.append(el);
  const word = el.querySelector('.lk-word');
  const dots = el.querySelectorAll('.lk-dots i');
  const canvas = el.querySelector('canvas');
  let over = false, timers = [], stop = () => {};
  const wait = ms => new Promise(r => timers.push(setTimeout(r, ms)));
  let wake = null;
  navigator.wakeLock?.request('screen').then(w => { if (over) w.release(); else wake = w; }, () => {});
  const close = () => { if (over) return; over = true; timers.forEach(clearTimeout); stop(); wake?.release().catch(() => {}); ac?.suspend().catch(() => {}); document.removeEventListener('visibilitychange', hide); el.remove(); };
  const hide = () => { if (document.hidden) close(); }; // the beat must not play on in a pocket
  document.addEventListener('visibilitychange', hide);
  el.close = close;
  el.querySelector('.lk-x').onclick = close;
  const show = (text, cls = '') => { word.textContent = text; el.className = 'lockit ' + cls; };

  (async () => {
    show(t('kid.ready'));
    stop = mountDancer(canvas, { from: DANCER.locks[0], to: DANCER.locks[0], loop: false, powder: false, height: 0.86 });
    await wait(1300);
    for (const n of ['5', '6', '7', '8']) { if (over) return; show(n, 'count'); if (ac) tone(660, ac.currentTime, 0.12); await wait(520); }
    for (let round = 0; round < 8; round++) {
      if (over) return;
      const ms = 3000 + Math.round(Math.random() * 2500); // the surprise is the game: when will it stop?
      show(t('kid.dance'));
      stop();
      stop = mountDancer(canvas, { hold: 0.05, powder: false, height: 0.86 });
      if (ac) for (let b = 0, at = ac.currentTime + 0.03; b * 260 < ms - 120; b++, at += 0.26) {
        if (b % 2 === 0) kick(at);
        tone([220, 330, 262, 392][b % 4], at, 0.14, 'triangle', 0.09);
      }
      await wait(ms);
      if (over) return;
      stop();
      const lock = DANCER.locks[round % DANCER.locks.length];
      show(t('kid.lock'), 'freeze'); // first: the powder takes its colour from this screen
      stop = mountDancer(canvas, { from: lock - 1, to: lock + 1, loop: false, hold: 9, height: 0.86 });
      if (ac) { tone(98, ac.currentTime, 0.4, 'sawtooth', 0.12); }
      navigator.vibrate?.(60);
      dots[round].className = 'on';
      await wait(2100);
    }
    if (over) return;
    close();
    onDone?.();
  })();
}

