// The Locker Tamizh dancer: moves, stops dead on the lock, and the stop sets off a
// powder blast ("Move. Lock. Boom. Hold." from the brand guideline v4).
// Colours come from the canvas's CSS: `color` is the dancer (ink, or cream on ink),
// `--powder` the powder (red over cream, cream over red). Never white powder.
import { DANCER } from '../assets/dancer.js?v=202612262305';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const paths = [];

function path(i) {
  if (paths[i]) return paths[i];
  const p = new Path2D();
  for (const c of DANCER.f[i]) {
    const k = c.length;
    p.moveTo((c[0] + c[k - 2]) / 2, (c[1] + c[k - 1]) / 2);
    for (let j = 0; j < k; j += 2) {
      const a = (j + 2) % k;
      p.quadraticCurveTo(c[j], c[j + 1], (c[j] + c[a]) / 2, (c[j + 1] + c[a + 1]) / 2);
    }
    p.closePath();
  }
  return (paths[i] = p);
}

/** One frame of the dancer as the `d` of an SVG path (stickers, move cards). */
const shapes = {};
export function shape(frame) {
  return (shapes[frame] ||= DANCER.f[frame].map(c => {
    let d = '';
    for (let j = 0; j < c.length; j += 2) d += (j ? 'L' : 'M') + Math.round(c[j]) + ' ' + Math.round(c[j + 1]);
    return d + 'Z';
  }).join(''));
}

/**
 * Draw the dancer on a canvas. Options:
 *   color, powderColor (default: the canvas's CSS color and --powder), opacity, height (0-1 of canvas), x (0-1 centre), base (0-1, where the feet are), from, to (frames),
 *   loop (default true), hold (seconds held on each lock), start (first frame), onLock(frame), onEnd(),
 *   asleep() (true while something covers the canvas: then nothing is drawn)
 * Returns a function that stops the animation. It also has:
 *   .next()                 go to the next lock now, with a blast
 *   .burst(x, y, n, color)  powder at a point of the canvas (CSS px)
 *   .frame()                the frame on screen, for `start` of a later one
 */
export function mountDancer(canvas, opts = {}) {
  const css = getComputedStyle(canvas);
  const o = { color: css.color || '#151214', powderColor: css.getPropertyValue('--powder').trim() || '#E62B17', opacity: 1, height: 0.92, x: 0.5, from: 0, to: DANCER.f.length - 1, loop: true, hold: 0.8, powder: true, base: 0.98, ...opts };
  const g = canvas.getContext('2d');
  let w = 0, h = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    w = canvas.clientWidth; h = canvas.clientHeight;
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    if (canvas.width === cw && canvas.height === ch) return false;
    canvas.width = cw; canvas.height = ch; // this also clears the picture
    return true;
  };
  resize();
  const ro = new ResizeObserver(() => { if (resize()) draw(0); });
  ro.observe(canvas);

  let frame = o.start ?? o.from, holdLeft = 0, last = performance.now(), raf = 0, nap = 0, stopped = false;
  const grains = [];

  const scale = () => (h * o.height) / DANCER.h;
  const origin = () => [w * o.x - (DANCER.w * scale()) / 2, h * o.base - h * o.height];

  function blast(fi) {
    if (!o.powder) return;
    const s = scale(), [ox, oy] = origin();
    const contours = DANCER.f[fi];
    for (let n = 0; n < 140; n++) {
      const c = contours[(Math.random() * contours.length) | 0];
      const j = ((Math.random() * c.length) / 2 | 0) * 2;
      const x = ox + c[j] * s, y = oy + c[j + 1] * s;
      const a = Math.random() * Math.PI * 2, v = (40 + Math.random() * 220) * (h / 700);
      grains.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60 * (h / 700), life: 0.9 + Math.random() * 0.9, age: 0, r: 0.6 + Math.random() * 2.2 });
    }
  }

  // Powder where a finger is. At most 260 grains in all: an old phone must keep up.
  function burst(x, y, n = 24, color = '') {
    for (let i = 0; i < n && grains.length < 260; i++) {
      const a = Math.random() * Math.PI * 2, v = 20 + Math.random() * 150;
      grains.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0.5 + Math.random() * 0.7, age: 0, r: 1 + Math.random() * 2.8, color });
    }
  }

  function draw(dt) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const s = scale(), [ox, oy] = origin();
    g.save();
    g.globalAlpha = o.opacity;
    g.translate(ox, oy);
    g.scale(s, s);
    g.fillStyle = o.color;
    g.fill(path(Math.round(frame)), 'evenodd');
    g.restore();
    for (let i = grains.length - 1; i >= 0; i--) {
      const p = grains[i];
      p.age += dt;
      if (p.age > p.life) { grains.splice(i, 1); continue; }
      p.vx *= 0.96; p.vy = p.vy * 0.96 + 30 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalAlpha = o.opacity * (1 - p.age / p.life) * 0.9;
      g.fillStyle = p.color || o.powderColor;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  function tick(now) {
    if (stopped) return;
    if (!canvas.isConnected) { stopped = true; ro.disconnect(); return; }
    if (o.asleep?.()) { nap = setTimeout(() => { last = performance.now(); raf = requestAnimationFrame(tick); }, 300); return; }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); // the first frame's time can be before `last`: a negative step crashed the drawing
    last = now;
    if (holdLeft > 0) holdLeft -= dt;
    else {
      const next = frame + dt * DANCER.fps;
      const lock = DANCER.locks.find(l => frame < l && next >= l && l <= o.to);
      if (lock !== undefined) { frame = lock; holdLeft = o.hold; blast(lock); o.onLock?.(lock); }
      else if (next > o.to) {
        if (o.loop) frame = o.from;
        else { frame = o.to; draw(dt); if (!grains.length) { o.onEnd?.(); stopped = true; return; } }
      } else frame = next;
    }
    draw(dt);
    raf = requestAnimationFrame(tick);
  }

  if (calm) { frame = DANCER.locks.find(l => l >= o.from && l <= o.to) ?? o.from; draw(0); }
  else raf = requestAnimationFrame(tick);
  const stop = () => { stopped = true; cancelAnimationFrame(raf); clearTimeout(nap); ro.disconnect(); };
  stop.frame = () => frame;
  stop.burst = (...a) => { if (!calm) burst(...a); };
  stop.next = () => {
    if (calm) { frame = DANCER.locks[(DANCER.locks.indexOf(frame) + 1) % DANCER.locks.length]; draw(0); return; }
    const lock = DANCER.locks.find(l => l > frame + 1) ?? DANCER.locks[0];
    frame = Math.max(o.from, lock - 5); holdLeft = 0;
  };
  return stop;
}

/** Full-screen moment: the dancer hits a lock, powder blasts, big words. Tap to close. */
export function celebrate({ title, sub = '', ms = 2800 }) {
  const el = document.createElement('div');
  el.className = 'celebrate';
  el.innerHTML = `<canvas></canvas><div class="celebrate-text"><div class="celebrate-title"></div><div class="celebrate-sub"></div></div>`;
  el.querySelector('.celebrate-title').textContent = title;
  el.querySelector('.celebrate-sub').textContent = sub;
  document.body.append(el);
  const lock = DANCER.locks[1];
  const stop = mountDancer(el.querySelector('canvas'), { from: lock - 9, to: lock + 4, loop: false, hold: 1.1, height: Math.min(0.5, 0.5 * innerWidth / innerHeight * 1.9), base: 0.64 });
  if (navigator.vibrate) navigator.vibrate([20, 60, 40]);
  const close = () => { stop(); el.classList.add('out'); setTimeout(() => el.remove(), 250); };
  el.addEventListener('click', close);
  setTimeout(close, ms);
}
