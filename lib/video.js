// Practice videos at a size the backend can afford.
//
// A phone camera app records about 2 MB a second (1080p). With a few hundred children sending
// several clips a month, that fills any storage plan. So:
//   - "Record now" records inside the app at 480p (about 7 MB a minute), with a 3-2-1 countdown.
//   - A video picked from the gallery is re-encoded to 480p before upload when it is large.
// Both use MediaRecorder, which Chrome, the Android WebView and Safari support.
import { toast } from './ui.js?v=202612262101';
import { t } from './i18n.js?v=202612262101';

export const VIDEO = { maxSeconds: 90, longSide: 854, videoBps: 1_000_000, audioBps: 64_000, shrinkAboveMB: 12 };

const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
export function recordType() {
  if (!window.MediaRecorder) return '';
  return TYPES.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
}
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && recordType());

const extOf = type => (type.includes('mp4') ? 'mp4' : 'webm');
const fmtSec = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function wakeLock() {
  try { return await navigator.wakeLock?.request('screen'); } catch { return null; }
}

/**
 * Full-screen recorder. Resolves with a File, or null when closed without a clip.
 */
export function openRecorder({ title = t('practice.title') } = {}) {
  return new Promise(resolve => {
    const el = document.createElement('div');
    el.className = 'rec';
    el.innerHTML = `
      <video class="rec-view" playsinline muted autoplay poster="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="></video>
      <div class="rec-top"><button class="rec-x" aria-label="${t('close')}">✕</button><span class="rec-title"></span><span class="rec-time">0:00</span></div>
      <div class="rec-count" hidden></div>
      <div class="rec-msg" hidden></div>
      <div class="rec-hint" hidden>${t('rec.dark')}</div>
      <div class="rec-bottom"><span class="rec-side"></span><button class="rec-btn" aria-label="${t('rec.start')}"><span></span></button>
        <button class="rec-flip" aria-label="${t('rec.flip')}">⟲</button></div>`;
    el.querySelector('.rec-title').textContent = title;
    document.body.append(el);
    const $ = s => el.querySelector(s);
    const view = $('.rec-view'), btn = $('.rec-btn'), time = $('.rec-time');
    let stream = null, rec = null, chunks = [], facing = 'user', started = 0, tick = 0, lock = null, closed = false;

    // Kids often record at 6 AM with the lights off. Sample the picture once a
    // second at 16x12 pixels; after 3 dark seconds in a row, show a hint.
    const probe = Object.assign(document.createElement('canvas'), { width: 16, height: 12 });
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    let darkFor = 0;
    const light = setInterval(() => {
      if (!stream || view.readyState < 2) return;
      try {
        pctx.drawImage(view, 0, 0, 16, 12);
        const d = pctx.getImageData(0, 0, 16, 12).data;
        let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        darkFor = sum / (d.length / 4) < 20 ? darkFor + 1 : 0;
        $('.rec-hint').hidden = darkFor < 3;
      } catch { /* a frame that cannot be read: try again next second */ }
    }, 1000);

    const stopStream = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
    const finish = file => {
      if (closed) return;
      closed = true;
      clearInterval(tick); clearInterval(light); lock?.release?.(); stopStream();
      el.remove();
      resolve(file);
    };
    const msg = text => { const m = $('.rec-msg'); m.hidden = !text; m.textContent = text || ''; };

    async function start() {
      stopStream();
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: VIDEO.longSide }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } },
          // Dance music matters: do not let the phone filter it out as "noise".
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        view.srcObject = stream;
        view.classList.toggle('mirror', facing === 'user');
        msg('');
      } catch (err) {
        msg(/denied|permission|notallowed/i.test(err.name + err.message)
          ? t('rec.blocked')
          : t('rec.fail', { err: err.message }));
      }
    }

    function countdown() {
      return new Promise(done => {
        const c = $('.rec-count');
        let n = 3;
        c.hidden = false; c.textContent = n;
        const t = setInterval(() => {
          n -= 1;
          if (n === 0) { clearInterval(t); c.hidden = true; done(); } else c.textContent = n;
          navigator.vibrate?.(30);
        }, 900);
      });
    }

    async function record() {
      if (!stream) return start();
      btn.disabled = true; $('.rec-flip').disabled = true;
      await countdown();
      if (closed) return;
      const type = recordType();
      chunks = [];
      try {
        rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: VIDEO.videoBps, audioBitsPerSecond: VIDEO.audioBps });
        rec.ondataavailable = e => e.data.size && chunks.push(e.data);
        rec.onstop = () => {
          const blob = new Blob(chunks, { type: type.split(';')[0] });
          finish(blob.size ? new File([blob], `practice-${Date.now()}.${extOf(type)}`, { type: blob.type }) : null);
        };
        rec.start(1000);
      } catch (err) {
        // The phone would not record (camera taken by another app…): say so, buttons back on.
        rec = null; msg(t('rec.fail', { err: err.message }));
        btn.disabled = false; $('.rec-flip').disabled = false;
        return;
      }
      lock = await wakeLock();
      started = Date.now();
      el.classList.add('on');
      btn.disabled = false; btn.setAttribute('aria-label', t('rec.stop'));
      tick = setInterval(() => {
        const s = (Date.now() - started) / 1000;
        time.textContent = `${fmtSec(s)} / ${fmtSec(VIDEO.maxSeconds)}`;
        if (s >= VIDEO.maxSeconds) stop();
      }, 250);
    }
    function stop() { if (rec?.state === 'recording') { clearInterval(tick); rec.stop(); } }

    btn.onclick = () => (rec?.state === 'recording' ? stop() : record());
    $('.rec-flip').onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; start(); };
    $('.rec-x').onclick = () => { if (rec?.state === 'recording') { rec.onstop = null; rec.stop(); } finish(null); };
    el.close = () => $('.rec-x').click(); // used by the Android back button
    document.addEventListener('visibilitychange', function onHide() {
      if (closed) return document.removeEventListener('visibilitychange', onHide);
      if (document.hidden) stop(); // phone locked or app left: keep what was recorded
    });
    time.textContent = `0:00 / ${fmtSec(VIDEO.maxSeconds)}`;
    start();
  });
}

/**
 * Make a large video smaller (480p) before upload. Plays the video once, so a 1-minute clip
 * takes about a minute. Returns the original file when it is already small, when the browser
 * cannot do it, or when anything fails.
 */
export async function shrink(file, onProgress = () => {}) {
  if (file.size <= VIDEO.shrinkAboveMB * 1048576) return file;
  // Re-encoding a 1080p video needs memory: on a 2 GB phone (tested: realme C11) Android kills the app.
  // There, "Record now" in the app is the way to get a small video.
  if ((navigator.deviceMemory || 8) < 4) return file;
  const type = recordType();
  if (!type || !HTMLCanvasElement.prototype.captureStream || !window.AudioContext) return file;
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.src = url; v.playsInline = true; v.preload = 'auto';
  let ac;
  try {
    await new Promise((ok, bad) => { v.onloadedmetadata = ok; v.onerror = () => bad(new Error('cannot read video')); });
    if (!v.videoWidth || !isFinite(v.duration)) return file;
    const k = Math.min(1, VIDEO.longSide / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * k / 2) * 2;
    canvas.height = Math.round(v.videoHeight * k / 2) * 2;
    const g = canvas.getContext('2d');
    ac = new AudioContext();
    const dest = ac.createMediaStreamDestination();
    ac.createMediaElementSource(v).connect(dest); // captured, not played out loud
    const out = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const rec = new MediaRecorder(out, { mimeType: type, videoBitsPerSecond: VIDEO.videoBps, audioBitsPerSecond: VIDEO.audioBps });
    const chunks = [];
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(ok => { rec.onstop = ok; });
    let raf = 0;
    const draw = () => {
      g.drawImage(v, 0, 0, canvas.width, canvas.height);
      onProgress(Math.min(0.99, v.currentTime / v.duration));
      raf = requestAnimationFrame(draw);
    };
    await ac.resume();
    rec.start(1000);
    await v.play();
    draw();
    await new Promise((ok, bad) => { v.onended = ok; v.onerror = bad; v.onpause = () => { if (!v.ended) bad(new Error('stopped')); }; });
    cancelAnimationFrame(raf);
    rec.stop();
    await done;
    const blob = new Blob(chunks, { type: type.split(';')[0] });
    onProgress(1);
    // Keep the original when re-encoding did not help (already small, or a broken result).
    return blob.size > 100000 && blob.size < file.size ? new File([blob], `practice-${Date.now()}.${extOf(type)}`, { type: blob.type }) : file;
  } catch (err) {
    console.warn('shrink failed, sending original', err);
    if (file.size > 60 * 1048576) toast(t('rec.shrinkFail'));
    return file;
  } finally {
    ac?.close();
    URL.revokeObjectURL(url);
    v.removeAttribute('src');
  }
}

/** Seconds of a video file, or 0 when unknown. */
export function durationOf(file) {
  return new Promise(ok => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    // Some phones never answer for a format they cannot play: after 6 s go on without the length.
    const done = secs => { clearTimeout(late); URL.revokeObjectURL(url); v.removeAttribute('src'); ok(secs); };
    const late = setTimeout(() => done(0), 6000);
    v.preload = 'metadata'; v.src = url;
    v.onloadedmetadata = () => done(isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => done(0);
  });
}
