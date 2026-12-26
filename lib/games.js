// The kids' games. One a day, about a minute, a different one each day in a fixed order (no surprise boxes:
// the screen says today what comes tomorrow). They only count as "danced today": no points, nobody loses.
//
//   lock  Lock It!     dance while the beat plays, freeze when it stops
//   echo  Copy Me!     the dancer shows a move, the child does it; each round adds one, as in dance class
//   beat  Kolam Beat   stomp and tap on the beat: every tap in time draws the next loop of the kolam
//
//   gameOf(date)              -> 'lock' | 'echo' | 'beat'
//   playGame(key, { onDone }) opens it full screen; onDone only when it was played to the end
//   chirp()                   the small sound of a touch
import { t } from './i18n.js?v=202612262223';
import { esc } from './util.js?v=202612262223';
import { DANCER } from '../assets/dancer.js?v=202612262223';
import { mountDancer, shape } from './dancer.js?v=202612262223';
import { pulli, setMood } from './pulli.js?v=202612262223';

export const GAMES = ['lock', 'echo', 'beat'];
const dayNo = date => Math.round(Date.parse(date + 'T00:00:00Z') / 864e5);
export function gameOf(date) {
  try { const f = localStorage.getItem('dawnce-game'); if (GAMES.includes(f)) return f; } catch { /* private window */ } // set by tests
  return GAMES[dayNo(date) % GAMES.length];
}

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BEAT = 520; // ms: 115 beats a minute, also the time of the CSS moves in app/kids.css

// ---------- sound: made here, so it also plays without internet ----------
let ac = null, hiss = null, chirps = 0;
const sound = () => { try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch { ac = null; } return ac; };
const silence = () => { ac?.close().catch(() => {}); ac = null; hiss = null; };
function tone(freq, at, len, type = 'square', vol = 0.05) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(ac.destination); o.start(at); o.stop(at + len);
  return o;
}
function noise(at, len, vol, type, freq) {
  if (!hiss) { hiss = ac.createBuffer(1, ac.sampleRate * 0.2, ac.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = hiss; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  s.connect(f).connect(g).connect(ac.destination); s.start(at); s.stop(at + len);
}
const kick = at => { tone(150, at, 0.16, 'sine', 0.5).frequency.exponentialRampToValueAtTime(45, at + 0.14); };
const BASS = [196, 0, 196, 233, 0, 262, 196, 294];
/** The funk beat the dance grew up with: `beats` beats from the time `at`. */
function groove(at, beats) {
  if (!ac) return;
  for (let i = 0; i < beats * 2; i++) {
    const x = at + i * BEAT / 2000;
    if ([0, 3, 4].includes(i % 8)) kick(x);
    if (i % 4 === 2) noise(x, 0.13, 0.22, 'bandpass', 1700); // clap
    noise(x, 0.04, i % 2 ? 0.05 : 0.025, 'highpass', 7000);
    if (BASS[i % 8]) tone(BASS[i % 8], x, 0.2, 'triangle', 0.13);
  }
}
const PENTA = [392, 440, 523, 587, 659, 784, 880, 1047];
const ding = n => { if (ac) { const f = PENTA[n % 8] * (n > 7 ? 1.5 : 1); tone(f, ac.currentTime, 0.22, 'triangle', 0.2); tone(f * 2, ac.currentTime, 0.12, 'sine', 0.06); } };
export function chirp() {
  if (!sound()) return;
  const asked = performance.now();
  ac.resume().then(() => { // a phone may allow sound only after a later touch: then this one is dropped, not played late
    if (!ac || performance.now() - asked > 300) return;
    const at = ac.currentTime + 0.02, n = [523, 587, 659, 784, 880][chirps++ % 5];
    tone(n, at, 0.09, 'triangle', 0.12); tone(n * 1.5, at + 0.08, 0.14, 'triangle', 0.1);
  }, () => {});
}
document.addEventListener('visibilitychange', () => { if (document.hidden) ac?.suspend().catch(() => {}); });

// ---------- what every game has: the full screen, the close button, the dots, Pulli, the big word ----------
function open(key, dots, stage = '') {
  sound();
  const el = document.createElement('div');
  const base = `lockit g-${key} `;
  el.className = base;
  el.innerHTML = `<button class="lk-x" aria-label="${esc(t('close'))}">✕</button><div class="lk-dots">${'<i></i>'.repeat(dots)}</div>
    <div class="lk-wipe"></div><div class="lk-ring"></div><div class="lk-ring b"></div>
    <canvas></canvas>${stage}<div class="lk-word" role="status"></div><div class="lk-friend">${pulli()}</div>`;
  document.body.append(el);
  const g = { el, word: el.querySelector('.lk-word'), dots: el.querySelectorAll('.lk-dots i'), friend: el.querySelector('.lk-friend svg'), over: false };
  const canvas = el.querySelector('canvas');
  let timers = [], stop = () => {}, wake = null;
  g.wait = ms => new Promise(r => timers.push(setTimeout(r, ms))); // after close() it never comes back: the game ends there
  g.dance = opts => { stop(); stop = mountDancer(canvas, { powder: false, height: 0.86, ...opts }); };
  g.still = () => { stop(); canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); };
  g.show = (text, cls = '') => {
    g.word.textContent = text; el.className = base + cls;
    if (!calm) g.word.animate([{ transform: `scale(${cls === 'freeze' ? 2.2 : 0.6})`, opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: cls === 'freeze' ? 130 : 220, easing: 'cubic-bezier(.2, 1.4, .4, 1)' });
  };
  g.count = async () => {
    g.show(t('kid.ready')); setMood(g.friend, 'wave');
    await g.wait(1300);
    for (const n of ['5', '6', '7', '8']) { g.show(n, 'count'); if (ac) tone(660, ac.currentTime, 0.12); await g.wait(BEAT); }
  };
  const hide = () => { if (document.hidden) g.close(); }; // the beat must not play on in a pocket
  g.close = el.close = () => { if (g.over) return; g.over = true; timers.forEach(clearTimeout); stop(); wake?.release().catch(() => {}); silence(); document.removeEventListener('visibilitychange', hide); el.remove(); g.won?.(); };
  document.addEventListener('visibilitychange', hide);
  navigator.wakeLock?.request('screen').then(w => { if (g.over) w.release(); else wake = w; }, () => {});
  el.querySelector('.lk-x').onclick = g.close;
  return g;
}

/** Lock It!: eight rounds. The freeze always lands on the brand's "lock". */
async function lock(g) {
  g.dance({ from: DANCER.locks[0], to: DANCER.locks[0], loop: false });
  await g.count();
  for (let round = 0; round < 8; round++) {
    const ms = 3000 + Math.round(Math.random() * 2500); // the surprise is the game: when will it stop?
    g.show(t('kid.dance'), 'moving'); setMood(g.friend, 'dance');
    g.dance({ hold: 0.05 });
    if (ac) groove(ac.currentTime + 0.03, Math.floor((ms - 120) / BEAT));
    await g.wait(ms);
    const at = DANCER.locks[round % DANCER.locks.length];
    g.show(t('kid.lock'), 'freeze'); // first: the powder takes its colour from this screen
    setMood(g.friend, 'lock-' + round % 3);
    g.dance({ from: at - 1, to: at + 1, loop: false, hold: 9, powder: true });
    if (ac) tone(98, ac.currentTime, 0.4, 'sawtooth', 0.12);
    navigator.vibrate?.(60);
    g.dots[round].className = 'on';
    await g.wait(2100);
  }
}

/** Copy Me!: one move, then two, three and four, then all together. The order changes from day to day. */
const routine = day => [0, 2, 4, 1].map(i => DANCER.locks[(day + i) % DANCER.locks.length]);
async function echo(g, day) {
  const moves = routine(day), cards = [...g.el.querySelectorAll('.lk-cards > *')];
  const light = i => cards.forEach((c, k) => c.classList.toggle('now', k === i));
  const move = (i, more = {}) => g.dance({ from: Math.max(0, moves[i] - 6), to: moves[i] + 1, loop: false, hold: 9, ...more });
  g.dance({ from: moves[0], to: moves[0], loop: false });
  await g.count();
  for (let n = 1; n <= moves.length; n++) {
    g.show(t('kid.look'), 'moving'); setMood(g.friend, 'point');
    if (ac) groove(ac.currentTime + 0.03, n * 2);
    for (let i = 0; i < n; i++) { cards[i].classList.add('on'); light(i); move(i); await g.wait(BEAT * 2); }
    g.show(t('kid.you'), 'freeze'); setMood(g.friend, 'dance');
    if (ac) groove(ac.currentTime + 0.03, n * 3);
    for (let i = 0; i < n; i++) { // the child moves first, then the dancer does the same move
      g.still(); light(i); ding(i); await g.wait(BEAT * 1.5);
      move(i, { from: moves[i] - 1, powder: true }); navigator.vibrate?.(30); await g.wait(BEAT * 1.5);
    }
    light(-1); g.dots[n - 1].className = 'on';
  }
  g.show(t('kid.all'), 'moving'); setMood(g.friend, 'dance');
  if (ac) groove(ac.currentTime + 0.03, 16);
  for (let i = 0; i < 8; i++) { light(i % 4); move(i % 4); await g.wait(BEAT * 2); }
  light(-1); g.dots[4].className = 'on';
}

/** Kolam Beat: a ring of twenty loops, then one of twelve inside it. Each tap on the beat draws a loop;
 *  a tap beside the beat costs nothing. */
const RINGS = [[160, 17, 20], [112, 14, 12]], LOOPS = 32; // radius, height of a loop, loops
const beatKolam = () => `<svg class="lk-kolam" viewBox="-190 -190 380 380" aria-hidden="true">${RINGS.map(([R, A, N]) => {
  const pt = (k, u, s) => { const a = (k + u) / N * 2 * Math.PI, r = R + s * A * Math.sin(Math.PI * u); return `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`; };
  const line = (k, s) => 'M' + Array.from({ length: 13 }, (_, i) => pt(k, i / 12, s)).join('L');
  return Array.from({ length: N }, (_, k) => {
    const s = k % 2 ? -1 : 1, a = (k + 0.5) / N * 2 * Math.PI;
    return `<path class="rail" d="${line(k, s) + line(k, -s)}"/><g><path pathLength="1" d="${line(k, s)}"/><path pathLength="1" d="${line(k, -s)}"/><circle cx="${(R * Math.sin(a)).toFixed(1)}" cy="${(-R * Math.cos(a)).toFixed(1)}" r="7"/></g>`;
  }).join('');
}).join('')}</svg>`;
function sparks(g, x, y, n) {
  if (calm) return;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i'), a = i / n * 2 * Math.PI, d = 40 + Math.random() * 45;
    s.className = 'lk-spark'; s.style.left = x + 'px'; s.style.top = y + 'px';
    g.el.append(s);
    s.animate([{ transform: 'translate(-50%, -50%)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.3)`, opacity: 0 }], { duration: 420, easing: 'ease-out' }).onfinish = () => s.remove();
  }
}
async function beat(g) {
  const loops = [...g.el.querySelectorAll('.lk-kolam g')];
  await g.count();
  g.show(t('kid.tap'), 'moving'); setMood(g.friend, 'stomp');
  const startAt = (ac?.currentTime || 0) + 0.06;
  // When the first beat reaches the ear, on the clock of the taps.
  const zero = performance.now() + 60 + (ac?.outputLatency || ac?.baseLatency || 0) * 1000;
  let n = 0, last = -1, idle = 0, done;
  const finished = new Promise(r => { done = r; });
  const tap = e => {
    if (e.target.closest?.('.lk-x') || n >= LOOPS) return;
    idle = 0;
    const pos = (e.timeStamp - zero) / BEAT, at = Math.round(pos), off = (pos - at) * BEAT;
    const hit = off > -150 && off < 190 && at > last; // a wide door: small children play this
    if (!hit) { if (ac) tone(220, ac.currentTime, 0.07, 'sine', 0.08); return; }
    last = at;
    loops[n].classList.add('on'); ding(n); navigator.vibrate?.(15); sparks(g, e.clientX, e.clientY, 7);
    if (++n % 8 === 0) g.dots[n / 8 - 1].className = 'on';
    if (n === LOOPS) done();
  };
  g.el.addEventListener('pointerdown', tap);
  (async () => { // the beat goes on until the kolam is full; nobody there for 40 seconds: close
    for (let bar = 0; n < LOOPS; bar++) {
      if (ac) groove(startAt + bar * 4 * BEAT / 1000, 4);
      await g.wait(bar ? BEAT * 4 : BEAT * 4 - 400); // each bar is ready a little before it is due
      if (++idle > 19) return g.close();
    }
  })();
  await finished;
}

const PLAY = { lock: [lock, 8], echo: [echo, 5], beat: [beat, LOOPS / 8] };
export async function playGame(key, { onDone, date } = {}) {
  if (document.querySelector('.lockit')) return;
  const day = date ? dayNo(date) : 0, [play, dots] = PLAY[key];
  const stage = key === 'echo' ? `<div class="lk-cards">${routine(day).map(f => `<svg viewBox="-140 0 1000 1000" aria-hidden="true"><circle cx="360" cy="500" r="480"/><path d="${shape(f)}" fill-rule="evenodd" transform="translate(0 40) scale(.94)"/></svg>`).join('')}</div>`
    : key === 'beat' ? beatKolam() : '';
  const g = open(key, dots, stage);
  await play(g, day);
  g.won = () => onDone?.(); // from here on it counts, however the game is closed
  g.show(t('kid.great'), 'won'); setMood(g.friend, 'cheer');
  await g.wait(key === 'beat' ? 2200 : 900);
  g.close();
}
