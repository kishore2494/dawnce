// The kids' screen of the parent app (ages up to 12): big pictures, few words.
//
//   kidsHome(ctx), kidsLocker(ctx)   -> HTML for the Today and Progress tabs
//   kidsStage(record)                -> HTML for the top of the Show tab; `record` makes the big red button
//   kidsMount(root, tab, childId)    starts everything that moves, after a render
//   (the games of the day are in lib/games.js)
//   dancedDates(ctx)                 -> Set of days this child danced
//
// How the rewards work, on purpose:
// - Rewards are for turning up and dancing, never for winning. No ranking of children.
// - Days danced only go up. A missed day takes nothing away and is never shown as a loss.
// - Every sticker shows how many days it needs: no surprise boxes, nothing to buy.
// - The coach's monthly tasks (lib/tasks.js) open one after the other; a month not finished shows no lock, never a loss.
// - The day has an end: three things, then the sun is up and the app says "see you tomorrow".
import { t } from './i18n.js?v=202612292247';
import { esc, today, addDays, weekday, dayName, firstName } from './util.js?v=202612292247';
import { DANCER } from '../assets/dancer.js?v=202612292247';
import { mountDancer, shape } from './dancer.js?v=202612292247';
import { pulli, setMood, lookAt } from './pulli.js?v=202612292247';
import { gameOf, chirp } from './games.js?v=202612292247';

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

// `part` (0 to 1): how far the child is on the way to a sticker that is not open yet, as a red ring.
const sticker = (i, got, part = 0) => `<svg class="sticker ${got ? 'got' : ''} s${i % 3}" viewBox="-140 0 1000 1000" aria-hidden="true"><circle cx="360" cy="500" r="490"/>${part ? `<circle class="part" cx="360" cy="500" r="462" pathLength="100" style="stroke-dasharray:${Math.round(part * 100)} 100" transform="rotate(-90 360 500)"/>` : ''}<g transform="translate(0 40) scale(.94)"><path d="${shape(POSES[i])}" fill-rule="evenodd"/></g></svg>`;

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
  echo: '<circle cx="9" cy="7" r="3.500"/><path d="M3 20c0-5 2.500-7.500 6-7.500s6 2.500 6 7.500M15.500 4a3.500 3.500 0 0 1 0 6M18 13c2 1.200 3 3.500 3 7"/>',
  beat: '<ellipse cx="12" cy="10" rx="8.500" ry="3.500"/><path d="M3.500 10v6.500c0 2 3.800 3.500 8.500 3.500s8.500-1.500 8.500-3.500V10M6 3l5 6.500M18 3l-5 6.500"/>',
  show: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
};
const icon = k => `<svg class="k-ic" viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

function mission({ key, act, ico, title, sub, done, attrs = '' }) {
  return `<button class="mission ${done ? 'done' : ''}" ${act && !done ? `data-act="${act}"` : ''} data-mission="${key}" data-ico="${ico}" ${attrs} ${!act && !done ? 'disabled' : ''}>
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
  const game = gameOf(td), played = danceDays.some(d => d.student_id === st.id && d.date === td);
  list.push({ key: 'game', ico: game, title: t('kid.game.' + game), act: 'play', sub: played ? t('kid.tomorrow', { game: t('kid.game.' + gameOf(addDays(td, 1))) }) : t('kid.gameSub.' + game), done: played });
  // The coach's open task, when there is one; else any dance.
  const sent = videos.some(v => v.student_id === st.id && today(new Date(v.created_at)) === td), task = ctx.task;
  list.push({ key: 'show', ico: 'show', title: task && !sent ? `${t('task.n', { n: task.n })}: ${esc(task.task.title)}` : t('kid.show'), act: task ? 'task' : 'record',
    sub: !task ? t('kid.showSub') : sent ? t('task.nextOpen', { n: task.n }) : t('task.how'), done: sent });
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
    ${ctx.locks}
    <div class="card team"><b id="team-n">…</b><span>${t('kid.team', { month: esc(ctx.monthName) })}</span></div>`;
}

// ---------- everything that moves ----------
// render() in app.js puts new HTML on the page after every change and once a minute. What was already
// on screen must not start again, so this remembers what the last render showed.
/** The Show tab, when no task is open: a stage with one big red button. `record(attrs, inner)` gives a button or a file picker. */
export const kidsStage = record => `
    <section class="stage"><h1>${t('kid.show')}</h1><div class="lk-ring"></div><div class="lk-ring b"></div>
      ${record('class="rec-dot"', `${icon('join')}<span class="sr">${t('practice.record')}</span>`)}
      <button class="pulli" aria-label="${t('kid.pulli')}">${pulli()}</button></section>
    <p class="scene-say">${t('kid.showAsk')}</p>`;

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let stopScene = null, seen = {}, cheerUntil = 0;

/** Add a class for one animation, also when it is still there from the last time. */
function play(el, cls, ms = 700) {
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  clearTimeout(el['t-' + cls]); el['t-' + cls] = setTimeout(() => el.classList.remove(cls), ms);
}

export function kidsMount(root, tab, childId) {
  const frame = stopScene?.frame();
  stopScene?.(); stopScene = null;
  const day = today();
  if (seen.child !== childId || seen.day !== day) seen = {};
  const fresh = seen.tab !== tab; // a new page for the child: let it come in
  if (fresh) { play(root.querySelector('main.screen'), 'enter', 1400); play(root.querySelector('.tab.on'), 'enter', 600); }
  Object.assign(seen, { tab, child: childId, day });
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
  const put = v => { scene.classList.add('jump'); scene.style.setProperty('--p', v); void sun.offsetWidth; scene.classList.remove('jump'); }; // there at once, without moving
  const lift = from => { put(from); scene.style.setProperty('--p', p); };
  // Pulli: hello first, or a cheer for something just done; then it points to the next thing, or sleeps.
  const rest = all ? 'sleep' : next ? 'point' : '';
  const settle = () => { if (svg.isConnected) { setMood(svg, rest); if (next) { const r = next.getBoundingClientRect(); lookAt(svg, r.left + r.width / 2, r.top + r.height / 2); } } };
  let moodTimer = 0;
  const mood = (m, ms) => { setMood(svg, m); clearTimeout(moodTimer); moodTimer = setTimeout(settle, ms); };
  const cheer = () => { const left = cheerUntil - performance.now(); if (left > 200) mood('cheer', left); return left > 200; };
  if (!cheer()) { if (fresh) mood('wave', 2200); else settle(); }
  if (news?.length) {
    // "Boom!" comes over the page right after this render: the child must see the sun go up, so wait for it.
    put(seen.p);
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
