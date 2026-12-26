// The kids' screen of the parent app (ages up to 12): big pictures, few words.
//
//   kidsHome(ctx), kidsLocker(ctx)   -> HTML for the Today and Progress tabs
//   kidsStage(record)                -> HTML for the top of the Show tab; `record` makes the big red button
//   kidsMount(root, tab, childId)    starts everything that moves, after a render
//   lockIt({ name, onDone })         the "Lock It!" freeze game, about one minute
//   dancedDates(ctx)                 -> Set of days this child danced
//
// How the rewards work, on purpose:
// - Rewards are for turning up and dancing, never for winning. No ranking of children.
// - Days danced only go up. A missed day takes nothing away and is never shown as a loss.
// - Every sticker shows how many days it needs: no surprise boxes, nothing to buy.
// - The day has an end: three things, then the sun is up and the app says "see you tomorrow".
import { t } from './i18n.js?v=202612262135';
import { esc, today, addDays, weekday, dayName, firstName } from './util.js?v=202612262135';
import { DANCER } from '../assets/dancer.js?v=202612262135';
import { mountDancer } from './dancer.js?v=202612262135';
import { pulli, setMood, lookAt } from './pulli.js?v=202612262135';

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

const shapes = {};
function shape(frame) {
  return (shapes[frame] ||= DANCER.f[frame].map(c => {
    let d = '';
    for (let j = 0; j < c.length; j += 2) d += (j ? 'L' : 'M') + Math.round(c[j]) + ' ' + Math.round(c[j + 1]);
    return d + 'Z';
  }).join(''));
}
// `part` (0 to 1): how far the child is on the way to a sticker that is not open yet, as a red ring.
const sticker = (i, got, part = 0) => `<svg class="sticker ${got ? 'got' : ''} s${i % 3}" viewBox="-140 0 1000 1000" aria-hidden="true"><circle cx="360" cy="500" r="490"/>${part ? `<circle class="part" cx="360" cy="500" r="462" pathLength="100" stroke-dasharray="${Math.round(part * 100)} 100" transform="rotate(-90 360 500)"/>` : ''}<g transform="translate(0 40) scale(.94)"><path d="${shape(POSES[i])}" fill-rule="evenodd"/></g></svg>`;

// The kolam around the sun: two lines that cross and make a loop around each of twelve dots.
// It starts on the left, at the ground, and draws itself over the sun as the day's things get done, and turns slowly when all are done.
const KOLAM = (() => {
  const R = 178, A = 15, N = 12, line = s => {
    let d = '';
    for (let i = 0; i <= 240; i++) { const a = i / 240 * 2 * Math.PI, r = R + s * A * Math.sin(a * N / 2); d += (i ? 'L' : 'M') + (-r * Math.cos(a)).toFixed(1) + ' ' + (-r * Math.sin(a)).toFixed(1); }
    return `<path pathLength="1" d="${d}"/>`;
  };
  const dots = Array.from({ length: N }, (_, i) => { const a = (i + 0.5) / N * 2 * Math.PI; return `<circle cx="${(-R * Math.cos(a)).toFixed(1)}" cy="${(-R * Math.sin(a)).toFixed(1)}" r="6.500" style="--i:${i}"/>`; }).join('');
  return `<svg class="kolam" viewBox="-200 -200 400 400" aria-hidden="true">${line(1)}${line(-1)}${dots}</svg>`;
})();
// One day of the week row: the same kolam, laid flat. The seven cells join into one line.
const LOOP = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M0 50C22 50 24 8 50 8S78 50 100 50"/><path pathLength="1" d="M0 50C22 50 24 92 50 92S78 50 100 50"/></svg>';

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

const onWay = (i, n) => { const from = STICKERS[i - 1] || 0; return Math.max(0.06, (n - from) / (STICKERS[i] - from)); };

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
    <section class="scene ${all ? 'up' : ''}" data-p="${n / list.length}" style="--p:${n / list.length}">
      <div class="scene-sky">${KOLAM}<div class="scene-sun"></div></div>
      <canvas aria-hidden="true"></canvas>
      <div class="scene-name">${t('kid.hi')}<br><span class="name-word">${esc(firstName(st.name))}</span></div>
      <button class="pulli" aria-label="${t('kid.pulli')}">${pulli()}</button>
    </section>
    <p class="scene-say" role="status">${all ? t('kid.allDone') : t(n ? 'kid.moreSun' : 'kid.raiseSun')}</p>
    ${live}
    <div class="missions">${list.map(mission).join('')}</div>
    <div class="week" aria-label="${t('kid.week')}">${[0, 1, 2, 3, 4, 5, 6].map(i => {
      const d = addDays(mon, i);
      return `<div class="${days.has(d) ? 'on' : ''} ${d === td ? 'now' : ''}" data-day="${d}">${LOOP}<i></i><span>${dayName(weekday(d), true)}</span></div>`;
    }).join('')}</div>
    ${next < 0 ? '' : `<button class="card next-sticker" data-tab="progress">${sticker(next, false, onWay(next, days.size))}<span class="grow"><b>${t('kid.nextSticker')}</b><small>${t(STICKERS[next] - days.size === 1 ? 'kid.day1' : 'kid.dayN', { n: STICKERS[next] - days.size })}</small></span><span aria-hidden="true">›</span></button>`}
    ${feedback ? `<div class="card coach-says"><small>${t('kid.coachSays')}</small>${starsHtml(feedback.stars)}<p class="quote serif">“${esc(feedback.feedback || t('today.wellDone'))}”</p></div>` : ''}`;
}

export function kidsLocker(ctx) {
  const n = dancedDates(ctx).size;
  const got = STICKERS.filter(x => x <= n).length;
  return `
    <div class="hello"><h1 class="serif big">${t('kid.locker')}</h1></div>
    <div class="locker-top"><b>${n}</b><span>${t(n === 1 ? 'kid.danced1' : 'kid.dancedN')}</span><button class="pulli" aria-label="${t('kid.pulli')}">${pulli()}</button></div>
    <p class="locker-say" role="status">${got < STICKERS.length ? t(STICKERS[got] - n === 1 ? 'kid.day1' : 'kid.dayN', { n: STICKERS[got] - n }) : t('kid.allStickers')}</p>
    <div class="locker" data-n="${n}">${STICKERS.map((need, i) => `<button class="${i < got ? 'got' : ''}" data-sticker="${i}" style="--i:${i}">${sticker(i, i < got, i === got ? onWay(i, n) : 0)}<span>${need}</span></button>`).join('')}</div>
    <div class="card team"><b id="team-n">…</b><span>${t('kid.team', { month: esc(ctx.monthName) })}</span></div>`;
}

// ---------- everything that moves ----------
// render() in app.js puts new HTML on the page after every change and once a minute. What was already
// on screen must not start again, so this remembers what the last render showed.
/** The Show tab: a stage with one big red button. `record(attrs, inner)` gives a button or a file picker. */
export const kidsStage = record => `
    <section class="stage"><h1>${t('kid.show')}</h1><div class="lk-ring"></div><div class="lk-ring b"></div>
      ${record('class="rec-dot"', `${icon('join')}<span class="sr">${t('practice.record')}</span>`)}
      <button class="pulli" aria-label="${t('kid.pulli')}">${pulli()}</button></section>
    <p class="scene-say">${t('kid.showAsk')}</p>`;

let ac = null; // sound: made on the first touch
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let stopScene = null, seen = {}, chirps = 0, cheerUntil = 0;

const press = () => { try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); return ac.currentTime + 0.02; } catch { return 0; } };
const chirp = () => { const at = press(); if (at) { const n = [523, 587, 659, 784, 880][chirps++ % 5]; tone(n, at, 0.09, 'triangle', 0.12); tone(n * 1.5, at + 0.08, 0.14, 'triangle', 0.1); } };
/** Add a class for one animation, also when it is still there from the last time. */
function play(el, cls, ms = 700) {
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  clearTimeout(el['t-' + cls]); el['t-' + cls] = setTimeout(() => el.classList.remove(cls), ms);
}

export function kidsMount(root, tab, childId) {
  const frame = stopScene?.frame();
  stopScene?.(); stopScene = null;
  const fresh = seen.tab !== tab || seen.child !== childId; // a new page for the child: let it come in
  if (seen.child !== childId) seen = {};
  if (fresh) { play(root.querySelector('main.screen'), 'enter', 1400); play(root.querySelector('.tab.on'), 'enter', 600); }
  Object.assign(seen, { tab, child: childId });
  if (root.querySelector('.scene')) mountHome(root, frame, fresh);
  if (root.querySelector('.locker')) mountLocker(root, childId);
  if (root.querySelector('.stage')) mountStage(root, fresh);
}

function mountHome(root, frame, fresh) {
  const scene = root.querySelector('.scene'), canvas = scene.querySelector('canvas'), sun = scene.querySelector('.scene-sun');
  const friend = scene.querySelector('.pulli'), svg = friend.querySelector('svg');
  const p = +scene.dataset.p, all = p >= 1;
  const cards = [...root.querySelectorAll('.mission')];
  const next = cards.find(m => m.dataset.act); // the first thing that can be done now
  const dancer = stopScene = mountDancer(canvas, { height: 0.8, base: 0.97, hold: 1.2, powder: false, start: frame, asleep: () => !!document.querySelector('.lockit, .call, .rec, .celebrate') }); // an old phone needs its strength for the game or the call
  next?.classList.add('next');

  // What changed since the last time: the sun goes up from where it was, a new tick is stamped.
  const done = cards.filter(m => m.classList.contains('done')).map(m => m.dataset.mission);
  const news = seen.done && done.filter(k => !seen.done.includes(k));
  const lift = from => { scene.style.setProperty('--p', from); void sun.offsetWidth; scene.style.setProperty('--p', p); };
  // Pulli: hello first, or a cheer for something just done; then it points to the next thing, or sleeps.
  const rest = all ? 'sleep' : next ? 'point' : '';
  const settle = () => { if (svg.isConnected) { setMood(svg, rest); if (next) { const r = next.getBoundingClientRect(); lookAt(svg, r.left + r.width / 2, r.top + r.height / 2); } } };
  let moodTimer = 0;
  const mood = (m, ms) => { setMood(svg, m); clearTimeout(moodTimer); moodTimer = setTimeout(settle, ms); };
  const cheer = () => { const left = cheerUntil - performance.now(); if (left > 200) mood('cheer', left); return left > 200; };
  if (!cheer()) { if (fresh) mood('wave', 2200); else settle(); }
  if (news?.length) {
    // "Boom!" comes over the page right after this render: the child must see the sun go up, so wait for it.
    scene.style.setProperty('--p', seen.p);
    const begin = () => {
      if (!scene.isConnected) return; // drawn again meanwhile: that render does this
      if (document.querySelector('.celebrate, .modal-back')) return void setTimeout(begin, 150);
      lift(seen.p);
      news.forEach(k => play(cards.find(m => m.dataset.mission === k), 'stamp', 1200));
      play(root.querySelector('.week .now.on'), 'stamp', 1700);
      cheerUntil = performance.now() + 2600; cheer();
      Object.assign(seen, { p, done });
    };
    setTimeout(begin, 200);
  } else {
    if (seen.p !== p) lift(seen.p ?? -0.25);
    Object.assign(seen, { p, done });
  }

  const blink = setInterval(() => { if (!svg.isConnected) return clearInterval(blink); svg.classList.add('blink'); setTimeout(() => svg.classList.remove('blink'), 220); }, 4100);
  friend.onclick = () => { chirp(); mood(all ? 'hop' : 'hop point', 900); play(next, 'nudge', 700); };

  // The child's finger: a tap makes the dancer lock, a drag leaves powder.
  const rect = () => canvas.getBoundingClientRect();
  const color = (x, y) => { const r = sun.getBoundingClientRect(); return Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) < r.width / 2 ? 'cream' : 'red'; };
  const css = getComputedStyle(canvas), ink = { cream: css.getPropertyValue('--cream').trim(), red: css.getPropertyValue('--red').trim() };
  const powder = (e, n) => { const r = rect(); dancer.burst(e.clientX - r.left, e.clientY - r.top, n, ink[color(e.clientX, e.clientY)]); };
  let lastAt = 0;
  scene.onpointerdown = e => { if (e.target.closest('.pulli')) return; powder(e, 36); dancer.next(); chirp(); if (!all) lookAt(svg, e.clientX, e.clientY); };
  scene.onpointermove = e => { if (e.timeStamp - lastAt < 30 || (e.pointerType === 'mouse' && !e.buttons)) return; lastAt = e.timeStamp; powder(e, 5); if (!all) lookAt(svg, e.clientX, e.clientY); };
}

function mountStage(root, fresh) {
  const svg = root.querySelector('.stage .pulli svg');
  const act = (m, ms) => { setMood(svg, m); setTimeout(() => svg.isConnected && setMood(svg, 'point'), ms); };
  if (fresh) act('dance', 2600); else setMood(svg, 'point');
  root.querySelector('.stage .pulli').onclick = () => { chirp(); act('dance', 2080); };
}

const LOCKER = 'dawnce-locker-';
function mountLocker(root, childId) {
  const box = root.querySelector('.locker'), say = root.querySelector('.locker-say'), n = +box.dataset.n, got = STICKERS.filter(x => x <= n).length;
  const svg = root.querySelector('.locker-top .pulli svg');
  let old = got; // stickers this phone has already shown
  try { old = +(localStorage.getItem(LOCKER + childId) ?? Math.max(0, got - 1)); localStorage.setItem(LOCKER + childId, got); } catch { /* private window */ }
  const fresh = [...box.children].slice(old, got);
  fresh.forEach((el, i) => { el.style.setProperty('--n', i); play(el, 'stamp', 1600 + i * 180); });
  if (fresh.length) { setMood(svg, 'cheer'); setTimeout(() => svg.isConnected && setMood(svg, ''), 2600); }
  root.querySelector('.locker-top .pulli').onclick = () => { chirp(); setMood(svg, 'hop'); setTimeout(() => svg.isConnected && setMood(svg, ''), 900); };
  box.onclick = e => {
    const b = e.target.closest('[data-sticker]'); if (!b) return;
    const i = +b.dataset.sticker, need = STICKERS[i];
    if (i >= got) { play(b, 'shake', 500); say.textContent = t(need - n === 1 ? 'kid.day1' : 'kid.dayN', { n: need - n }); return; }
    say.textContent = t('kid.gotDay', { n: need });
    chirp(); play(b, 'dance', 1500);
    if (calm) return;
    const path = b.querySelector('path'); let k = 0;
    clearInterval(b.timer);
    b.timer = setInterval(() => { // the sticker dances, then goes back to its own pose
      if (++k > 17 || !b.isConnected) { clearInterval(b.timer); path.setAttribute('d', shape(POSES[i])); return; }
      path.setAttribute('d', shape((POSES[i] + k) % DANCER.f.length));
    }, 83);
  };
}

// ---------- Lock It! ----------
// The dancer moves and the beat plays: dance. The beat stops and the screen turns red: freeze.
// Eight rounds, about a minute. The freeze always lands on the brand's "lock".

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
    <div class="lk-wipe"></div><div class="lk-ring"></div><div class="lk-ring b"></div>
    <canvas></canvas><div class="lk-word" role="status"></div><div class="lk-friend">${pulli()}</div>`;
  document.body.append(el);
  const word = el.querySelector('.lk-word');
  const dots = el.querySelectorAll('.lk-dots i');
  const canvas = el.querySelector('canvas');
  const friend = el.querySelector('.lk-friend svg');
  let over = false, timers = [], stop = () => {};
  const wait = ms => new Promise(r => timers.push(setTimeout(r, ms)));
  let wake = null;
  navigator.wakeLock?.request('screen').then(w => { if (over) w.release(); else wake = w; }, () => {});
  const close = () => { if (over) return; over = true; timers.forEach(clearTimeout); stop(); wake?.release().catch(() => {}); ac?.close().catch(() => {}); ac = null; document.removeEventListener('visibilitychange', hide); el.remove(); };
  const hide = () => { if (document.hidden) close(); }; // the beat must not play on in a pocket
  document.addEventListener('visibilitychange', hide);
  el.close = close;
  el.querySelector('.lk-x').onclick = close;
  const show = (text, cls = '') => {
    word.textContent = text; el.className = 'lockit ' + cls;
    if (!calm) word.animate([{ transform: `scale(${cls === 'freeze' ? 2.2 : 0.6})`, opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: cls === 'freeze' ? 130 : 220, easing: 'cubic-bezier(.2, 1.4, .4, 1)' });
  };

  (async () => {
    show(t('kid.ready')); setMood(friend, 'wave');
    stop = mountDancer(canvas, { from: DANCER.locks[0], to: DANCER.locks[0], loop: false, powder: false, height: 0.86 });
    await wait(1300);
    for (const n of ['5', '6', '7', '8']) { if (over) return; show(n, 'count'); if (ac) tone(660, ac.currentTime, 0.12); await wait(520); }
    for (let round = 0; round < 8; round++) {
      if (over) return;
      const ms = 3000 + Math.round(Math.random() * 2500); // the surprise is the game: when will it stop?
      show(t('kid.dance'), 'moving'); setMood(friend, 'dance');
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
      setMood(friend, 'lock-' + round % 3);
      stop = mountDancer(canvas, { from: lock - 1, to: lock + 1, loop: false, hold: 9, height: 0.86 });
      if (ac) { tone(98, ac.currentTime, 0.4, 'sawtooth', 0.12); }
      navigator.vibrate?.(60);
      dots[round].className = 'on';
      await wait(2100);
    }
    if (over) return;
    show(t('kid.great')); setMood(friend, 'cheer');
    await wait(900);
    if (over) return;
    close();
    onDone?.();
  })();
}

