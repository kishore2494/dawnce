// Live video call, shared by the parent app and the coach portal. LiveKit carries the
// video; meeting_token() in supabase/meetings.sql decides who may join.
//
//   preloadCall()                         fetch the LiveKit library and styles ahead of a tap
//   openCall({ meeting, store, role, keep })    role 'coach' or 'family'; resolves when the screen closes
//                                               keep: { href, label } the coach's place for recordings, shown at the end when there is one
//
// The coach talks to the families' apps with data messages on topic 'dawnce':
// {t:'mute'} (to everyone or one family), {t:'remove'} (one family), {t:'end'},
// {t:'rec', on, ask, id} (recording started or stopped; ask: may your child be in it?), sent again
// every few seconds while it records, so a phone that was not ready gets it too.
// A family confirms the question with {t:'recSeen', id} and answers with {t:'recOk', id, ok}.
// Only one coach records a call at a time: when two do, the one who started first goes on.
// Remove also asks the LiveKit server to drop that family, with the coach's own roomAdmin token.
import { t } from './i18n.js?v=202612262305';
import { esc, initials } from './util.js?v=202612262305';

const LIVEKIT = new URL('../vendor/livekit-client-2.26.3.js', import.meta.url).href; // our own copy (web/vendor/README.md)
const TOPIC = 'dawnce';
const PHONE_VIDEOS = 6;
const WIDE_VIDEOS = 12;

let lkLoad;
let LK;
const loadLiveKit = () => (lkLoad ||= import(LIVEKIT).then(m => (LK = m)).catch(err => { lkLoad = null; throw err; }));

let cssLoad;
let opening = false;
function addStyles() {
  return (cssLoad ||= new Promise(done => {
    const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('../styles/call.css', import.meta.url).href, onload: done, onerror: done });
    document.head.append(l);
  }));
}

export function preloadCall() {
  addStyles();
  loadLiveKit().catch(() => {});
}

const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches);
const place = (box, nodes) => {
  if (nodes.length !== box.children.length || nodes.some((n, i) => box.children[i] !== n)) box.replaceChildren(...nodes);
};
// Picture settings. A phone's camera sensor is 4:3: asking it for 16:9 cuts the picture
// ("zoomed in"), so phones send their whole 4:3 view, upright when held upright. Laptop
// cameras are 16:9. The coach is always sent in HD; so is everyone in a one-to-one call.
// In a class, each child sends a lighter picture to save the family's mobile data.
function quality(coach, kind) {
  const weak = (navigator.deviceMemory || 8) < 3; // a 2 GB phone cannot encode HD smoothly
  const set = isPhone() ? LK.VideoPresets43 : LK.VideoPresets;
  const hd = (coach || kind === 'one') && !weak;
  const p = hd ? set.h720 : set.h540;
  return {
    resolution: { ...p.resolution, frameRate: hd && coach ? 30 : 24 },
    encoding: { maxBitrate: hd ? (coach ? 2_800_000 : 2_000_000) : 900_000, maxFramerate: hd && coach ? 30 : 24 },
    layers: hd ? [set.h180, set.h360] : [set.h180],
  };
}
// Dance class sound: keep the music. Noise suppression treats music as noise and eats it.
const micOpts = coach => (coach ? { echoCancellation: true, noiseSuppression: false, autoGainControl: false } : true);

const metaRole = p => { try { return JSON.parse(p?.metadata || '{}').role; } catch { return ''; } };

const ICON = {
  mic: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/>',
  micOff: '<path d="M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3"/><path d="M19 11a7 7 0 0 1-1.2 3.9M5 11a7 7 0 0 0 10.8 5.9M12 18v3M3 3l18 18"/>',
  cam: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/>',
  camOff: '<path d="M16 16v1a1 1 0 0 1-1 1H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2M9.7 6H14a2 2 0 0 1 2 2v3.3l1 1 5-3.3v10M3 3l18 18"/>',
  flip: '<path d="M4 9a8 8 0 0 1 14.3-3.3L20 8M20 4v4h-4M20 15a8 8 0 0 1-14.3 3.3L4 16M4 20v-4h4"/>',
  leave: '<path d="M10 14.5c-2-1-3.6-2.6-4.6-4.6l2-2-2.5-4.9L2 4c0 9.4 8.6 18 18 18l1-2.9-4.9-2.5-2 2z" transform="rotate(135 12 12)"/>',
  hush: '<path d="M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  rec: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  sound: '<path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
};
const svg = (k, size = 26) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${ICON[k]}</svg>`;

export async function openCall({ meeting, store, role = 'family', keep: shelf = null }) {
  let early = null;
  if (opening || document.querySelector('.call')) return;
  opening = true;
  const coach = role === 'coach';
  let q = null; // quality(), once LiveKit is loaded
  if (LK) { early = makeRoom(); early.startAudio().catch(() => {}); }
  await addStyles();
  opening = false;
  const micAtStart = coach || meeting.kind === 'one'; // in a class the children start muted
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const el = document.createElement('div');
  el.className = `call ${coach ? 'for-coach' : 'for-family'}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', meeting.title || '');
  el.innerHTML = `
    <div class="call-top">
      <div class="grow"><div class="call-title">${esc(meeting.title || '')}</div><div class="call-count small"></div></div>
    </div>
    <button class="call-rec" type="button" hidden><i></i><span></span></button>
    <div class="call-banner" hidden>${esc(t('call.reconnecting'))}</div>
    <div class="call-body">${coach ? '<div class="call-grid"></div>' : '<div class="call-stage"></div><div class="call-strip"></div>'}</div>
    <div class="tile call-self mirror"><video muted playsinline autoplay></video><div class="tile-ph">${esc(t('call.you'))}</div></div>
    <button class="call-hear" hidden>${svg('sound', 20)}${esc(t('call.tapToHear'))}</button>
    <div class="call-bar">
      <button class="cbtn" data-c="mic" disabled>${svg('mic')}<span></span></button>
      <button class="cbtn" data-c="cam" disabled>${svg('cam')}<span></span></button>
      <button class="cbtn" data-c="flip" hidden>${svg('flip')}<span>${esc(t('call.flip'))}</span></button>
      ${coach ? `<button class="cbtn" data-c="rec" hidden>${svg('rec')}<span>Record</span></button>
      <button class="cbtn" data-c="hush">${svg('hush')}<span>Mute everyone</span></button>
      <button class="cbtn" data-c="end">${svg('stop')}<span>End for everyone</span></button>` : ''}
      <button class="cbtn leave" data-c="leave">${svg('leave')}<span>${esc(t('call.leave'))}</span></button>
    </div>
    <div class="call-msg"><div class="call-spin"></div><p>${esc(t('call.joining'))}</p></div>
    <div class="call-sheet" hidden></div>
    <div class="call-toast"></div>
    <div class="call-audio" hidden></div>`;
  document.body.append(el);
  document.documentElement.classList.add('in-call');

  const $ = sel => el.querySelector(sel);
  const body = $('.call-body');
  const selfVideo = $('.call-self video');
  const people = new Map();
  let room = null;
  let admin = null;
  let done = false;
  let connected = false;
  let facing = 'user';
  let lock = null;
  let unsubMeetings = () => {};
  let toastTimer;
  let resolveClosed;
  let recorder = null;
  const allowed = new Map(); // coach, whole-class recording: family -> the parent's answer {sid, ok}
  const seen = new Map(); // the same: family -> the visit (sid) that has the question on its screen
  const savedAs = []; // coach: the recordings of this call that are on the disk
  let otherRec = null; // coach: another coach records this call {id, from, name}
  let heard = null; // family: the recording that runs now {id, from}
  let ask = null; // family: its question {id, from, ok, n}; ok stays null until a parent answers
  const closed = new Promise(r => { resolveClosed = r; });

  const say = (msg, ms = 3200) => {
    const box = $('.call-toast');
    box.textContent = msg;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), ms);
  };

  const wake = async () => {
    if (done || document.visibilityState !== 'visible' || lock) return;
    try { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch { /* not allowed: the screen may dim */ }
  };
  document.addEventListener('visibilitychange', wake);
  wake();

  // ---------- tiles ----------

  function tileFor(p) {
    let e = people.get(p.identity);
    if (e) return e;
    const tile = document.createElement('div');
    tile.className = 'tile';
    tile.dataset.id = p.identity;
    tile.innerHTML = `<video playsinline autoplay muted></video><div class="tile-ph"></div>
      <button class="tile-fit" data-fit aria-label="${esc(t('call.fit'))}">${svg('fit', 20)}</button>
      <div class="tile-name"><i class="tile-mic">${svg('micOff', 14)}</i><span></span></div>
      ${coach ? '<div class="tile-acts"><button data-t="mute">Mute</button><button data-t="remove">Remove</button></div>' : ''}`;
    e = { p, tile, video: tile.querySelector('video'), attached: null, spoke: 0, order: people.size };
    shape(tile);
    people.set(p.identity, e);
    return e;
  }

  // The tile learns the picture's real shape (upright phone or wide laptop), so nothing is cut.
  function shape(tile) {
    const v = tile.querySelector('video');
    const set = () => { if (v.videoWidth) tile.style.setProperty('--ar', `${v.videoWidth} / ${v.videoHeight}`); };
    v.addEventListener('loadedmetadata', set);
    v.addEventListener('resize', set);
  }
  shape($('.call-self'));

  function showVideo(e, want) {
    const pub = e.p.getTrackPublication(LK.Track.Source.Camera);
    const track = want && pub?.isSubscribed && !pub.isMuted ? pub.track : null;
    if (e.attached && e.attached !== track) { e.attached.detach(e.video); e.attached = null; }
    if (track && !e.attached) { track.attach(e.video); e.attached = track; }
    e.tile.classList.toggle('has-video', !!e.attached);
  }

  function paint(e) {
    const name = e.p.name || e.p.identity;
    const inFile = recorder?.whole && metaRole(e.p) !== 'coach' ? { true: ' · recorded', false: ' · not recorded' }[answerOf(e)] || (seen.get(e.p.identity) === e.p.sid ? ' · asked' : ' · not asked yet') : '';
    e.tile.querySelector('.tile-name span').textContent = metaRole(e.p) === 'coach' && !coach ? `${name} · ${t('call.coach')}` : name + inFile;
    e.tile.querySelector('.tile-ph').textContent = initials(name);
    e.tile.classList.toggle('mic-off', !e.p.isMicrophoneEnabled);
  }

  function layout() {
    if (!room) return;
    const list = [...people.values()].filter(e => room.remoteParticipants.has(e.p.identity));
    list.forEach(paint);
    if (recorder?.whole) { recorder.follow(); showRec(true); }
    $('.call-count').textContent = t('call.inCall', { n: list.length + 1 });
    if (coach) {
      const grid = $('.call-grid');
      const kids = list.sort((a, b) => a.order - b.order);
      const n = kids.length;
      const wide = body.clientWidth >= body.clientHeight;
      const cols = n <= 1 ? 1 : wide ? (n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 5) : (n <= 2 ? 1 : n <= 8 ? 2 : 3);
      grid.style.setProperty('--cols', cols);
      grid.style.setProperty('--rows', Math.max(1, Math.ceil(n / cols)));
      if (n) place(grid, kids.map(e => e.tile));
      else if (!grid.querySelector('.call-wait')) grid.innerHTML = '<div class="call-wait">Waiting for the children to join…</div>';
      kids.forEach(e => showVideo(e, true));
      return;
    }
    const main = list.find(e => metaRole(e.p) === 'coach');
    const stage = $('.call-stage');
    if (main) {
      place(stage, [main.tile]);
      showVideo(main, true);
    } else if (!stage.querySelector('.call-wait')) {
      stage.innerHTML = `<div class="call-wait">${esc(t('call.waitCoach'))}</div>`;
    }
    const others = list.filter(e => e !== main).sort((a, b) => b.spoke - a.spoke || a.order - b.order);
    const max = matchMedia('(max-width: 700px)').matches ? PHONE_VIDEOS : WIDE_VIDEOS;
    const strip = $('.call-strip');
    others.forEach((e, i) => e.tile.classList.toggle('name-only', i >= max));
    place(strip, others.map(e => e.tile));
    others.forEach((e, i) => showVideo(e, i < max));
    el.classList.toggle('has-strip', others.length > 0);
  }

  // ---------- local camera and mic ----------

  const local = () => room?.localParticipant;
  function syncButtons() {
    const lp = local();
    const mic = !!lp?.isMicrophoneEnabled;
    const cam = !!lp?.isCameraEnabled;
    const b = (k, on, icon, offIcon, label, offLabel) => {
      const btn = $(`[data-c=${k}]`);
      btn.classList.toggle('off', !on);
      btn.querySelector('svg').outerHTML = svg(on ? icon : offIcon);
      btn.querySelector('span').textContent = on ? label : offLabel;
      btn.setAttribute('aria-pressed', String(on));
    };
    b('mic', mic, 'mic', 'micOff', t('call.micOn'), t('call.micOff'));
    b('cam', cam, 'cam', 'camOff', t('call.camOn'), t('call.camOff'));
    const vt = lp?.getTrackPublication(LK.Track.Source.Camera)?.track;
    const selfTile = $('.call-self');
    if (vt && cam) { if (!selfVideo.srcObject) vt.attach(selfVideo); selfTile.classList.add('has-video'); }
    else { selfTile.classList.remove('has-video'); }
    selfTile.classList.toggle('mirror', facing === 'user');
    const rb = $('[data-c=rec]');
    if (rb) { rb.hidden = !canRecordClass(); rb.classList.toggle('off', !!recorder); rb.querySelector('span').textContent = recorder ? 'Stop recording' : 'Record'; }
    recorder?.follow();
  }

  async function publish() {
    const lp = local();
    let tracks = [];
    const failed = [];
    try {
      tracks = await LK.createLocalTracks({ audio: micOpts(coach), video: { resolution: q.resolution, facingMode: 'user' } });
    } catch {
      for (const kind of ['video', 'audio']) {
        try { tracks.push(...await LK.createLocalTracks({ [kind]: kind === 'video' ? { resolution: q.resolution, facingMode: 'user' } : micOpts(coach) })); }
        catch { failed.push(kind); }
      }
    }
    if (done) { tracks.forEach(tr => tr.stop()); return; }
    try {
      for (const tr of tracks) {
        if (tr.kind === 'audio' && !micAtStart) await tr.mute();
        await lp.publishTrack(tr, tr.kind === 'video' ? { simulcast: true, videoSimulcastLayers: q.layers, videoEncoding: q.encoding, degradationPreference: 'balanced' } : coach ? { audioPreset: LK.AudioPresets.musicHighQuality, dtx: false } : {});
      }
    } finally {
      for (const k of ['mic', 'cam']) $(`[data-c=${k}]`).disabled = false;
    }
    if (failed.length === 2) say(t('call.noDevices'), 7000);
    else if (failed.includes('video')) say(t('call.noCam'), 7000);
    else if (failed.includes('audio')) say(t('call.noMic'), 7000);
    syncButtons();
    if (isPhone() && !failed.includes('video')) {
      const cams = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'videoinput');
      $('[data-c=flip]').hidden = cams.length < 2;
    }
  }

  async function setMic(on) {
    try { await local().setMicrophoneEnabled(on); } catch { say(t('call.noMic'), 6000); }
    syncButtons();
  }

  // ---------- coach messages ----------

  const send = async (msg, to) => local().publishData(enc.encode(JSON.stringify(msg)), { reliable: true, topic: TOPIC, destinationIdentities: to });

  function onData(payload, from, _kind, topic) {
    if (topic !== TOPIC || !from) return;
    let m;
    try { m = JSON.parse(dec.decode(payload)); } catch { return; }
    if (coach) {
      if (m.t === 'rec' && metaRole(from) === 'coach') return onOtherRec(m, from);
      if (!recorder?.whole || m.id !== recorder.id || !room.remoteParticipants.has(from.identity)) return;
      if (m.t === 'recSeen') { seen.set(from.identity, from.sid); layout(); }
      if (m.t === 'recOk') { seen.set(from.identity, from.sid); allowed.set(from.identity, { sid: from.sid, ok: m.ok === true }); layout(); }
      return;
    }
    if (metaRole(from) !== 'coach') return;
    if (m.t === 'mute') { setMic(false); say(t('call.mutedByCoach'), 5000); }
    if (m.t === 'remove') finish(t('call.removed'));
    if (m.t === 'rec') onRec(m, from);
    if (m.t === 'end') finish(t('call.coachEnded'));
  }

  // ---------- recording the class (coach, on a computer) ----------
  // Two ways. "Only me": the coach's own camera and microphone, a lesson the children can watch
  // again. "Whole class": every family is asked on their screen, and only the children whose
  // parent says yes are put into the picture and the sound. The file goes straight to the
  // coach's disk, not to a server.
  const canRecordClass = () => coach && !isPhone() && !!window.MediaRecorder;
  const myTrack = src => local()?.getTrackPublication(src)?.track?.mediaStreamTrack;
  function showRec(on) {
    const box = $('.call-rec');
    box.hidden = !on;
    el.classList.toggle('recording', on); // the title makes room for the sign
    let text = coach ? 'Recording you' : t('call.recShort');
    if (recorder?.whole) {
      const kids = families();
      text = kids.length ? `Recording you and ${kids.filter(isIn).length} of ${kids.length}` : 'Recording you';
    }
    if (recorder?.stopping) text = 'Saving the recording…';
    if (ask) text = t(ask.ok === null ? 'call.recAsk' : ask.ok ? 'call.recIn' : 'call.recOut');
    box.classList.toggle('tap', !!ask); // a parent can answer later, or change the answer
    box.querySelector('span').textContent = text;
  }

  const families = () => [...people.values()].filter(e => room?.remoteParticipants.has(e.p.identity) && metaRole(e.p) !== 'coach');
  // An answer counts for this visit to the call only (sid): the same family on another phone, or back
  // after a break the coach's side did not notice, is asked again.
  const answerOf = e => { const a = allowed.get(e.p.identity); return a && a.sid === e.p.sid ? a.ok : undefined; };
  const isIn = e => answerOf(e) === true;

  function onOtherRec(m, from) {
    if (!m.on) { if (otherRec?.id === m.id) otherRec = null; return syncButtons(); }
    if (recorder && !recorder.stopping) {
      const mine = recorder.at === m.at ? recorder.id < m.id : recorder.at < m.at; // both sides get the same answer
      if (mine) return;
      stopRec();
      say(`${from.name || 'The other coach'} started recording first, so yours has stopped.`, 9000);
    }
    otherRec = { id: m.id, from: from.identity, name: from.name || 'The other coach' };
    syncButtons();
  }

  function askRecord() {
    if (otherRec) return sheet(`${otherRec.name} is recording this call already.`, [['OK', 'ghost']]);
    sheet('What do you want to record?', [
      ['Only me', 'ghost', () => startRec(false)],
      [meeting.kind === 'one' ? 'Me and the child (asks the parent)' : 'The whole class (asks every parent)', 'ghost', () => startRec(true)],
      ['Cancel', 'link'],
    ], 'Families see that you are recording. A child is in the video only after the parent says yes on their screen.');
  }

  // The picture of a whole-class recording: the coach big, the allowed children beside.
  function classPicture() {
    const W = 1280, H = 720;
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = c.getContext('2d', { alpha: false });
    const fit = (v, x, y, w, h) => {
      if (!v.videoWidth) return;
      const k = Math.min(w / v.videoWidth, h / v.videoHeight), dw = v.videoWidth * k, dh = v.videoHeight * k;
      g.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    };
    const draw = () => {
      g.fillStyle = '#151214';
      g.fillRect(0, 0, W, H);
      const kids = families().filter(e => isIn(e) && e.attached);
      const n = kids.length;
      const cols = n <= 3 ? 1 : n <= 8 ? 2 : n <= 18 ? 3 : 4;
      const rows = meeting.kind === 'one' ? 1 : Math.max(Math.ceil(n / cols), n <= 3 ? 3 : 4);
      const side = !n ? 0 : meeting.kind === 'one' ? 480 : n <= 3 ? 320 : 420;
      if (local()?.isCameraEnabled) fit(selfVideo, 0, 0, W - side, H);
      kids.forEach((e, i) => fit(e.video, W - side + (i % cols) * (side / cols), Math.floor(i / cols) * (H / rows), side / cols, H / rows));
    };
    draw();
    // A worker keeps the beat: the page's own timers slow down when the coach opens another tab.
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000 / 24)'], { type: 'text/javascript' }));
    const beat = new Worker(url);
    beat.onmessage = draw;
    const [track] = c.captureStream(24).getVideoTracks();
    return { track, stop() { beat.terminate(); URL.revokeObjectURL(url); track.stop(); } };
  }

  // `part`: goes on after the camera came back as a new one (a long network break). No window to
  // choose a file then: it is kept in memory and downloaded at the end.
  async function startRec(whole, part = 0) {
    const video = myTrack(LK.Track.Source.Camera);
    if (!video || !local().isCameraEnabled) return say('Turn your camera on first, then press Record.', 5000);
    const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'].find(x => MediaRecorder.isTypeSupported(x)) || '';
    const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
    const name = `dawnce-${new Date().toLocaleString('sv-SE').replace(/[: ]/g, '-').slice(0, 16)}-${String(meeting.title || 'class').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}${part ? '-part-' + part : ''}.${ext}`;
    const rec = { id: crypto.randomUUID(), at: Date.now(), whole, name, ext, type, chunks: [], file: null, writes: Promise.resolve(), video, failed: false, stopping: false, part: part || 1, size: 0, kept: Date.now() };
    if (window.showSaveFilePicker && !part) {
      try {
        const h = await showSaveFilePicker({ id: 'dawnce-class', suggestedName: name, startIn: 'videos', types: [{ description: 'Video', accept: { ['video/' + ext]: ['.' + ext] } }] });
        rec.file = await h.createWritable();
        rec.reopen = () => h.createWritable({ keepExistingData: true });
        rec.name = h.name;
      } catch (err) { if (err.name === 'AbortError') return; /* else keep it in memory and download at the end */ }
    }
    if (done || !room || recorder || otherRec) { rec.file?.abort().catch(() => {}); return; }
    // The sound goes through a mixer of its own, so a mic switched on (or changed) later is in the file.
    const ac = new AudioContext(), mix = ac.createMediaStreamDestination();
    let mic = null, from = null;
    const kidMics = new Map(); // family -> { mic, node }
    rec.follow = () => {
      if (rec.stopping) return;
      if (whole) {
        const want = new Map(families().filter(isIn).map(e => [e.p.identity, e.p.getTrackPublication(LK.Track.Source.Microphone)?.track?.mediaStreamTrack]));
        for (const [id, k] of kidMics) if (want.get(id) !== k.mic) { k.node.disconnect(); kidMics.delete(id); }
        for (const [id, m] of want) {
          if (!m || kidMics.has(id)) continue;
          const node = ac.createMediaStreamSource(new MediaStream([m]));
          node.connect(mix);
          kidMics.set(id, { mic: m, node });
        }
      } else if (room?.state === 'reconnecting') return; // a long network break takes the camera away and gives a new one: Reconnected looks again
      else if (!local()?.isCameraEnabled) { stopRec(); return; } // camera off: the lesson file ends here
      else if (myTrack(LK.Track.Source.Camera) !== video) { stopRec().then(() => { if (!done && room && !recorder && !rec.failed) startRec(false, rec.part + 1); }); return; }
      const now = myTrack(LK.Track.Source.Microphone);
      if (!now || now === mic) return;
      from?.disconnect();
      from = ac.createMediaStreamSource(new MediaStream([now]));
      from.connect(mix);
      mic = now;
    };
    const picture = whole ? classPicture() : null;
    rec.free = () => { picture?.stop(); ac.close().catch(() => {}); };
    ac.resume().catch(() => {});
    rec.mr = new MediaRecorder(new MediaStream([picture ? picture.track : video, ...mix.stream.getAudioTracks()]), { mimeType: type || undefined, videoBitsPerSecond: 2_000_000, audioBitsPerSecond: 128_000 });
    rec.mr.ondataavailable = e => {
      if (!e.data.size) return;
      if (rec.file) rec.writes = rec.writes.then(() => keep(rec, e.data)).catch(() => { rec.failed = true; stopRec(); }); // a full disk: stop now, not after an hour
      else rec.chunks.push(e.data);
    };
    rec.stopped = new Promise(res => { rec.mr.onstop = res; });
    rec.mr.onerror = () => stopRec();
    rec.mr.start(2000);
    allowed.clear();
    seen.clear();
    recorder = rec;
    rec.tell = setInterval(() => { if (room && recorder === rec && !rec.stopping) send(recNews()).catch(() => {}); }, 6000);
    // The camera was unplugged: the file ends here too.
    if (!whole) video.addEventListener('ended', () => { if (recorder === rec) stopRec(); });
    showRec(true);
    send(recNews()).catch(() => {});
    if (whole) { layout(); say(`${meeting.kind === 'one' ? 'The parent is asked now.' : 'Every parent is asked now.'} Keep this tab in front while it records.`, 7000); }
    syncButtons();
  }
  // The browser puts the data into the real file only when it is closed. So close it and go on every
  // 10 minutes: after a crash or a full disk, everything up to then is there.
  const KEEP_EVERY = window.dawnceKeepEvery || 600000; // set by the test
  async function keep(rec, data) {
    await rec.file.write(data);
    rec.size += data.size;
    if (rec.stopping || Date.now() - rec.kept < KEEP_EVERY) return;
    await rec.file.close();
    rec.kept = Date.now();
    rec.safe = rec.size;
    rec.file = await rec.reopen();
    await rec.file.seek(rec.size);
  }
  const recNews = () => ({ t: 'rec', on: true, ask: recorder.whole, id: recorder.id, at: recorder.at });

  async function stopRec() {
    const rec = recorder;
    if (!rec || rec.stopping) return rec?.saved;
    rec.stopping = true;
    clearInterval(rec.tell);
    showRec(true);
    if (room) send({ t: 'rec', on: false, id: rec.id }).catch(() => {}); // the families' sign goes off at once
    return (rec.saved = (async () => {
      if (rec.mr.state !== 'inactive') rec.mr.stop();
      await rec.stopped;
      rec.free();
      let ok = true;
      if (rec.file) {
        await rec.writes;
        try { await rec.file.close(); } catch { ok = false; }
        ok &&= !rec.failed; // the file then holds what was kept up to the last 10 minutes
      } else {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(rec.chunks, { type: 'video/' + rec.ext })), download: rec.name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
      recorder = null;
      allowed.clear();
      seen.clear();
      if (el.isConnected) {
        showRec(false);
        layout();
        if (room && !done) syncButtons();
        const until = rec.safe ? `Everything up to ${new Date(rec.kept).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} is in the file.` : 'Nothing could be saved.';
        if (ok) { savedAs.push(rec.name); say(`Class saved: ${rec.name}`, 7000); }
        else sheet('The recording has stopped: the file could not be written. Is the disk full?', [['OK', 'ghost']], until);
      }
    })());
  }
  // Closing the tab would cut the file short: the browser asks first. LiveKit would leave the call on
  // that same question, also when the coach then stays: so its own handling is off for the coach (makeRoom).
  const guard = e => { if (recorder) { e.preventDefault(); e.returnValue = ''; } };
  const gone = () => { room?.disconnect(); };
  if (coach) {
    addEventListener('beforeunload', guard); addEventListener('pagehide', gone);
    closed.then(() => { removeEventListener('beforeunload', guard); removeEventListener('pagehide', gone); });
  }

  // ---------- "may your child be recorded?" (family) ----------

  function onRec(m, from) {
    if (m.on !== true) { if (heard && (!m.id || m.id === heard.id)) recOver(); return; }
    if (heard && heard.id !== m.id && heard.from !== from.identity) return; // two coaches: one of them stops, and only then the other counts here
    if (heard?.id === m.id) { // sent again
      heard.from = from.identity;
      if (ask) { ask.from = from.identity; if (ask.ok === null) seenIt(); else tellCoach(); } // the coach may have lost the answer in a network break
      return;
    }
    if (ask) { ask.ok = false; tellCoach(); } // a new recording: the answer for the old one ends
    recOver();
    heard = { id: m.id, from: from.identity };
    if (m.ask === true) {
      ask = { id: m.id, from: from.identity, ok: null, n: 0 };
      showRec(true);
      seenIt();
      return askParent();
    }
    showRec(true);
    say(t('call.recording'), 6000);
  }
  function recOver() {
    if (ask) $('.call-sheet').hidden = true;
    ask = heard = null;
    showRec(false);
  }

  const seenIt = () => send({ t: 'recSeen', id: ask.id }, [ask.from]).catch(() => {});
  const tellCoach = () => send({ t: 'recOk', id: ask.id, ok: ask.ok }, [ask.from]).catch(() => {});

  function askParent() {
    sheet(t('call.askRec', { name: local()?.name || t('call.you') }), [
      [t('call.askYes'), '', grownUp],
      [t('call.askNo'), 'ghost', () => answer(false)],
    ], t('call.askNote'));
  }

  // A small child can tap "Yes": a sum keeps the answer with a grown-up.
  function grownUp() {
    const n = () => 6 + Math.floor(Math.random() * 4);
    const a = n(), b = n();
    sheet(t('call.gate', { a, b }), [
      [t('call.gateOk'), '', () => (Number($('.call-sheet input').value) === a * b ? answer(true) : say(t('call.gateNo'), 5000))],
      [t('cancel'), 'ghost'],
    ], '', `<input inputmode="numeric" autocomplete="off" maxlength="3" aria-label="${a} × ${b}">`);
    $('.call-sheet input').focus();
  }

  // "No" counts at once. "Yes" counts only after it is saved with the parent's account.
  // Answers are saved one after another, so the last one saved is the last one given.
  let saving = Promise.resolve();
  async function answer(ok) {
    const q = ask;
    if (!q) return;
    const n = ++q.n;
    if (!ok) { q.ok = false; tellCoach(); showRec(true); }
    const mine = saving.then(async () => {
      // A "no" is tried again for a while: it must not stay written down as an earlier "yes".
      for (let i = 0; q.n === n; i++) {
        try { await store.answerRecording(meeting.id, ok); return true; } catch { if (ok || i > 5) return false; }
        await new Promise(res => setTimeout(res, 2000 * (i + 1)));
      }
      return null; // a newer answer took its place
    });
    saving = mine;
    const kept = await mine;
    if (kept === null || q.n !== n) return;
    if (!kept) { if (!done) say(t(ok ? 'call.askFail' : 'call.noFail'), 7000); return; }
    if (!ok || ask !== q) return;
    q.ok = true;
    tellCoach();
    showRec(true);
  }

  async function kick(identity) {
    if (!admin) return false;
    try {
      const r = await fetch(`${admin.url.replace(/^ws/, 'http')}/twirp/livekit.RoomService/RemoveParticipant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ room: admin.room, identity }),
      });
      return r.ok;
    } catch { return false; }
  }

  async function endForAll() {
    try {
      await store.update('meetings', meeting.id, { status: 'ended', ended_at: new Date().toISOString() });
    } catch (err) { say('Could not end the call: ' + err.message, 6000); return; }
    meeting.status = 'ended';
    try { await send({ t: 'end' }); await new Promise(r => setTimeout(r, 400)); } catch { /* families also see the status change */ }
    finish('You ended the call for everyone.');
  }

  // ---------- sheets and screens ----------

  function sheet(text, buttons, note = '', extra = '') {
    const box = $('.call-sheet');
    box.innerHTML = `<div class="call-sheet-box"><p>${esc(text)}</p>${note ? `<div class="call-sheet-note">${esc(note)}</div>` : ''}${extra}${buttons.map(([label, cls], i) => `<button class="${cls}" data-i="${i}">${esc(label)}</button>`).join('')}</div>`;
    box.hidden = false;
    box.onclick = e => {
      const i = e.target.closest('[data-i]')?.dataset.i;
      if (i === undefined && e.target !== box) return;
      box.hidden = true;
      if (i !== undefined) buttons[i][2]?.();
    };
    box.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('input')) box.querySelector('[data-i="0"]').click(); };
  }

  function askLeave() {
    if (done) return close();
    if (coach) {
      sheet('Leave the call?', [
        ['End for everyone', 'danger-solid', endForAll],
        ['Leave, keep it open', 'ghost', () => finish('You left the call. It is still open for the families.')],
        ['Stay', 'ghost'],
      ]);
    } else {
      sheet(t('call.leaveQ'), [[t('call.leave'), 'danger-solid', () => finish(t('call.endedTitle'))], [t('call.stay'), 'ghost']]);
    }
  }

  async function stopAll() {
    if (recorder) await stopRec(); // before the camera stops, so the end of the class is in the file
    unsubMeetings();
    admin = null;
    const r = room;
    room = null;
    if (r) {
      for (const pub of r.localParticipant.trackPublications.values()) pub.track?.stop();
      try { await r.disconnect(true); } catch { /* already gone */ }
    }
    selfVideo.srcObject = null;
    for (const e of people.values()) { e.attached?.detach(e.video); }
    try { await lock?.release(); } catch { /* released already */ }
    lock = null;
  }

  function finish(message, title = '') {
    if (done) return;
    done = true;
    el.classList.add('over');
    $('.call-sheet').hidden = true;
    const msg = $('.call-msg');
    msg.innerHTML = `<div><h2 class="serif">${esc(title || t('call.endedTitle'))}</h2>${message && message !== title && message !== t('call.endedTitle') ? `<p>${esc(message)}</p>` : ''}
      <button data-c="close">${esc(t('close'))}</button></div>`;
    msg.hidden = false;
    // The end of the class is still being written: closing the page now would lose it.
    const b = msg.querySelector('button'), label = b.textContent;
    if (recorder) { b.disabled = true; b.textContent = 'Saving the recording…'; }
    stopAll().finally(() => {
      b.disabled = false; b.textContent = label;
      if (!savedAs.length) return;
      b.insertAdjacentHTML('beforebegin', `<p>The recording is on this computer: <b>${savedAs.map(esc).join(', ')}</b></p>${shelf ? `<a class="btn" href="${esc(shelf.href)}" target="_blank" rel="noopener">${esc(shelf.label)}</a>` : ''}`);
      if (shelf) b.classList.add('ghost');
    });
  }

  function close() {
    if (!done) { done = true; stopAll(); }
    document.removeEventListener('visibilitychange', wake);
    el.remove();
    if (!document.querySelector('.call')) document.documentElement.classList.remove('in-call');
    resolveClosed();
  }

  el.back = askLeave;

  el.addEventListener('click', async e => {
    const c = e.target.closest('[data-c]')?.dataset.c;
    if (e.target.closest('[data-fit]')) { e.target.closest('.tile').classList.toggle('fill'); return; }
    if (c === 'close') return close();
    if (e.target.closest('.call-hear')) { await room?.startAudio().catch(() => {}); $('.call-hear').hidden = !!room && room.canPlaybackAudio; return; }
    if (!room || done) { if (c === 'leave') close(); return; }
    if (e.target.closest('.call-rec')) { if (ask) askParent(); return; }
    const lp = local();
    if (c === 'mic') return setMic(!lp.isMicrophoneEnabled);
    if (c === 'cam') {
      try { await lp.setCameraEnabled(!lp.isCameraEnabled, { resolution: q.resolution, facingMode: facing }); } catch { say(t('call.noCam'), 6000); }
      return syncButtons();
    }
    if (c === 'flip') {
      const vt = lp.getTrackPublication(LK.Track.Source.Camera)?.track;
      if (!vt) return;
      facing = facing === 'user' ? 'environment' : 'user';
      try { await vt.restartTrack({ facingMode: facing, resolution: q.resolution }); } catch { facing = facing === 'user' ? 'environment' : 'user'; }
      return syncButtons();
    }
    if (c === 'leave') return askLeave();
    if (c === 'rec') return recorder ? stopRec() : askRecord();
    if (c === 'hush') { await send({ t: 'mute' }); return say('Everyone is muted. Children can unmute to talk.'); }
    if (c === 'end') return sheet('End the call for everyone?', [['End for everyone', 'danger-solid', endForAll], ['Cancel', 'ghost']]);
    const tileAct = e.target.closest('[data-t]')?.dataset.t;
    const who = people.get(e.target.closest('.tile')?.dataset.id || '');
    if (tileAct && who) {
      const name = who.p.name || 'this family';
      if (tileAct === 'mute') { await send({ t: 'mute' }, [who.p.identity]); say(`${name}: muted`); }
      if (tileAct === 'remove') sheet(`Remove ${name} from the call?`, [['Remove', 'danger-solid', async () => {
        await send({ t: 'remove' }, [who.p.identity]).catch(() => {});
        await new Promise(r => setTimeout(r, 300));
        await kick(who.p.identity);
        say(`${name} removed`);
      }], ['Cancel', 'ghost']]);
    }
  });

  // ---------- connect ----------

  room = early;
  try {
    const [, pass] = await Promise.all([loadLiveKit(), store.meetingToken(meeting.id)]);
    if (done) return closed;
    if (coach) admin = { url: pass.url, token: pass.token, room: pass.room };
    room ||= makeRoom();
    wire(room);
    try { await room.connect(pass.url, pass.token); } catch { throw new Error(t('call.netFail')); }
    if (done) { stopAll(); return closed; }
    connected = true;
    meeting.status = 'live';
    $('.call-msg').hidden = true;
    syncButtons();
    for (const p of room.remoteParticipants.values()) tileFor(p);
    layout();
    room.startAudio().catch(() => {}).finally(() => { $('.call-hear').hidden = room?.canPlaybackAudio !== false; });
    if (!coach) {
      unsubMeetings = store.onMeetings(ch => {
        if (ch.new?.id === meeting.id && ch.new.status === 'ended') finish(t('call.coachEnded'));
      });
    }
    await publish();
  } catch (err) {
    if (!done) finish(err.message || String(err), t('call.cantJoin'));
  }
  return closed;

  function makeRoom() {
    q = quality(coach, meeting.kind);
    return new LK.Room({
      // 'screen': ask for enough pixels for this phone's sharp display. The default (1) made
      // every picture 2 to 3 times too small on a phone: that was the blur.
      // The coach's tab keeps the children's pictures while it is in the back: they may be in a recording.
      adaptiveStream: { pixelDensity: 'screen', pauseVideoInBackground: !coach },
      dynacast: true,
      disconnectOnPageLeave: !coach, // see `guard`
      videoCaptureDefaults: { resolution: q.resolution, facingMode: 'user' },
      publishDefaults: { simulcast: true, videoSimulcastLayers: q.layers, videoEncoding: q.encoding },
    });
  }

  function wire(r) {
    const E = LK.RoomEvent;
    el.room = r;
    let weakSaid = 0;
    r.on(E.ParticipantConnected, p => {
      tileFor(p); layout();
      if (recorder) send(recNews(), [p.identity]).catch(() => {}); // a late joiner is told (and asked) too
    })
      .on(E.ConnectionQualityChanged, (level, p) => {
        const bad = level === LK.ConnectionQuality.Poor;
        if (p === r.localParticipant) { if (bad && Date.now() - weakSaid > 60000) { weakSaid = Date.now(); say(t('call.weakNet'), 5000); } }
        else people.get(p.identity)?.tile.classList.toggle('weak', bad);
      })
      .on(E.ParticipantDisconnected, p => {
        const e = people.get(p.identity);
        if (e) { e.attached?.detach(e.video); e.tile.remove(); people.delete(p.identity); }
        allowed.delete(p.identity); // coming back means a new answer
        if (otherRec?.from === p.identity) { otherRec = null; syncButtons(); }
        if (heard?.from === p.identity) recOver(); // the coach who recorded is gone
        layout();
      })
      .on(E.TrackSubscribed, (track, _pub, p) => {
        if (track.kind === 'audio') $('.call-audio').append(track.attach());
        tileFor(p);
        layout();
      })
      .on(E.TrackUnsubscribed, (track) => { if (track.kind === 'audio') track.detach().forEach(a => a.remove()); layout(); })
      .on(E.TrackMuted, () => { layout(); syncButtons(); })
      .on(E.TrackUnmuted, () => { layout(); syncButtons(); })
      .on(E.LocalTrackPublished, syncButtons)
      .on(E.ParticipantMetadataChanged, layout)
      .on(E.ParticipantNameChanged, layout)
      .on(E.ActiveSpeakersChanged, speakers => {
        const ids = new Set(speakers.map(p => p.identity));
        const now = Date.now();
        let moved = false;
        for (const e of people.values()) {
          const on = ids.has(e.p.identity);
          e.tile.classList.toggle('speaking', on);
          if (on && e.tile.classList.contains('name-only')) moved = true;
          if (on) e.spoke = now;
        }
        $('.call-self').classList.toggle('speaking', ids.has(r.localParticipant.identity));
        if (moved) layout();
      })
      .on(E.AudioPlaybackStatusChanged, () => { $('.call-hear').hidden = r.canPlaybackAudio; })
      .on(E.DataReceived, onData)
      .on(E.Reconnecting, () => { $('.call-banner').hidden = false; })
      .on(E.SignalReconnecting, () => { $('.call-banner').hidden = false; })
      .on(E.Reconnected, () => { $('.call-banner').hidden = true; if (ask && ask.ok !== null) tellCoach(); if (recorder && !recorder.stopping) { send(recNews()).catch(() => {}); recorder.follow(); } })
      .on(E.Disconnected, reason => {
        if (done || !connected) return;
        const R = LK.DisconnectReason || {};
        finish(reason === R.PARTICIPANT_REMOVED ? t('call.removed') : reason === R.ROOM_DELETED ? t('call.coachEnded') : t('call.endedTitle'));
      });
    let resizeTimer;
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 150); };
    addEventListener('resize', onResize);
    closed.then(() => removeEventListener('resize', onResize));
  }
}
