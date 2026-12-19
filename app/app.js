// Dawnce mobile app for parents and children. This page is what the Android
// capsule shows. Tabs: Today, Practice, Progress, Me.
import { store, isDemo } from '../lib/store.js?v=202612192039';
import { authScreen, demoBar, toast, modal, $, formData } from '../lib/ui.js?v=202612192039';
import { DEMO_PARENT } from '../lib/demo.js?v=202612192039';
import { CONFIG } from '../config.js?v=202612192039';
import {
  toMinutes, nowMinutes, esc, today, monthOf, addDays, daysInMonth, runsOn, classState, nextClassDate, fmtDate, fmtMonth, fmtTime,
  fmtWhen, fmtDays, DAY_NAMES, monthStats, streak, nextBadge, money, waLink, initials, uid, isHomeDay, setCheckinOpen, checkinOpenMin,
} from '../lib/util.js?v=202612192039';
import { scheduleReminders, remindersSupported, remindersOn, setReminders } from '../lib/remind.js?v=202612192039';

import { canRecord, openRecorder, shrink, durationOf, VIDEO } from '../lib/video.js?v=202612192039';

const root = $('#root');
const S = { tab: 'today', month: monthOf(today()), picking: 0 };
let s;

init();

async function init() {
  s = await store();
  const sess = await s.session();
  if (!sess) return showAuth();
  if (sess.profile?.role === 'coach') {
    root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center">
      <h2>You are signed in as coach</h2><p class="muted">The coach portal works best on a laptop.</p>
      <a class="btn" href="../portal/">Open coach portal</a>
      ${isDemo ? '<button class="ghost" data-act="as-parent">Switch to the parent demo</button>' : ''}
      <button class="ghost" data-act="signout">Sign out</button></div></div>`;
    root.onclick = async e => {
      if (e.target.closest('[data-act=signout]')) signOut();
      if (e.target.closest('[data-act=as-parent]')) { await s.signIn(DEMO_PARENT); location.reload(); }
    };
    return;
  }
  S.session = sess;
  await loadData();
  render();
  bind();
  remind();
}

// Phone reminders for this family's batches (Android app only).
function remind() {
  const mine = S.batches.filter(b => b.active !== false && S.students.some(st => st.batch_id === b.id && st.status === 'active'));
  scheduleReminders(mine, { openMin: S.settings.checkin_open_min ?? 30, programName: CONFIG.programName, timeZone: CONFIG.timeZone });
}

function showAuth() {
  // After sign-in, go straight on to load the data: a full page reload here
  // cost about 2 seconds on a 2 GB phone.
  authScreen(root, s, { audience: 'parent', demoEmail: DEMO_PARENT, onDone: () => { root.onclick = null; root.onsubmit = null; root.innerHTML = '<div class="auth"><div class="muted">Loading…</div></div>'; init(); } });
}

async function loadData() {
  const uidMe = S.session.user.id;
  // One round of requests: the access rules already limit attendance, videos
  // and fees to this parent's children, so we need not wait for the child list.
  // (A slow phone on mobile data pays for every extra round trip.)
  const [students, batches, announcements, settings, attendance, videos, fees] = await Promise.all([
    s.list('students', { parent_id: uidMe }, { order: 'name', asc: true }),
    s.list('batches', {}, { order: 'start_time', asc: true }),
    s.list('announcements'),
    s.getSettings('app'),
    s.list('attendance', {}, { order: 'date' }),
    s.list('videos'),
    s.list('fees', {}, { order: 'month' }),
  ]);
  S.students = students.filter(st => st.status !== 'left');
  S.batches = batches;
  S.settings = settings;
  setCheckinOpen(settings.checkin_open_min);
  const ids = new Set(S.students.map(st => st.id));
  [S.attendance, S.videos, S.fees] = [attendance, videos, fees].map(rows => rows.filter(r => ids.has(r.student_id)));
  const saved = localStorage.getItem('dawnce-child');
  S.childId = S.students.some(st => st.id === saved) ? saved : S.students[0]?.id;
  const myBatches = new Set(S.students.map(st => st.batch_id));
  S.announcements = announcements.filter(a => !a.batch_id || myBatches.has(a.batch_id));
}

const child = () => S.students.find(st => st.id === S.childId);
const batchOf = st => S.batches.find(b => b.id === st?.batch_id);

// ---------- layout ----------

function render() {
  if (!S.students.length) return renderWaiting();
  const tabs = [['today', 'Today', iconSun], ['practice', 'Practice', iconCam], ['progress', 'Progress', iconStar], ['me', 'Me', iconUser]];
  root.innerHTML = `
    ${demoBar(async () => { await s.reset(); location.reload(); })}
    <main class="screen" id="screen">${views[S.tab]()}</main>
    <nav class="tabbar">${tabs.map(([k, label, icon]) => `
      <button class="tab ${S.tab === k ? 'on' : ''}" data-tab="${k}" aria-label="${label}">${icon()}<span>${label}</span></button>`).join('')}
    </nav>`;
  if (S.tab === 'progress') loadLeaderboard();
}

function childSwitcher() {
  if (S.students.length < 2) return '';
  return `<div class="kids">${S.students.map(st => `
    <button class="kid ${st.id === S.childId ? 'on' : ''}" data-child="${st.id}">${esc(st.name)}</button>`).join('')}</div>`;
}

function renderWaiting() {
  const p = S.session.profile || {};
  const wa = waLink(S.settings.coach_whatsapp, `Hi Coach, I signed up on the Dawnce app as ${p.full_name || S.session.user.email}. Please add my child.`);
  root.innerHTML = `
    ${demoBar(async () => { await s.reset(); location.reload(); })}
    <main class="screen"><div class="hello"><div class="muted small">Welcome${p.full_name ? ', ' + esc(p.full_name) : ''}</div>
      <h1 class="serif big">Almost there</h1></div>
      <div class="card stack">
        <p>Your account is ready. The coach will add your child to a batch, and then this app shows the classes, practice and progress.</p>
        ${wa ? `<a class="btn" href="${esc(wa)}" target="_blank" rel="noopener">Message the coach on WhatsApp</a>` : ''}
        <button class="ghost" data-act="refresh">I have been added: refresh</button>
      </div>
      <div style="margin-top:24px;text-align:center"><button class="link" data-act="signout">Sign out</button></div>
    </main>`;
}

// ---------- Today ----------

const views = {
  today() {
    const st = child();
    const b = batchOf(st);
    const t = today();
    const state = classState(b);
    const done = S.attendance.find(a => a.student_id === st.id && a.date === t && a.status === 'present');
    const ms = monthStats(st.id, S.month, S.attendance, S.videos, S.settings);
    const strk = streak(st.id, b, S.attendance);
    const nb = nextBadge(ms.videos, S.settings);
    const lastFb = S.videos.filter(v => v.student_id === st.id && v.status === 'reviewed').sort((a, c) => (c.reviewed_at || '').localeCompare(a.reviewed_at || ''))[0];
    const hour = Number(new Date().toLocaleString('en-GB', { timeZone: CONFIG.timeZone, hour: '2-digit', hourCycle: 'h23' }));
    const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

    let classCard;
    if (!b) classCard = `<div class="card"><p class="muted">No batch yet. The coach will add ${esc(st.name)} to one.</p></div>`;
    else if (state === 'open' && isHomeDay(b, t)) classCard = `
      <div class="card class-card live">
        <div class="row spread"><span class="pill solid">● Home workout today</span><span class="muted small">No live class</span></div>
        <h2 class="serif mid">${esc(b.name)}</h2>
        <p>${esc(b.home_note || 'Do the routine from the last class at home, then tap the button.')}</p>
        ${done ? `<div class="checked">✓ ${esc(st.name)} did today's workout</div>` : `<button class="checkin" data-act="checkin">We did it</button>`}
      </div>`;
    else if (state === 'open') classCard = `
      <div class="card class-card live">
        <div class="row spread"><span class="pill solid">● Class is on</span><span class="muted small">${fmtTime(b.start_time)} · ${b.duration_min} min</span></div>
        <h2 class="serif mid">${esc(b.name)}</h2>
        ${done ? `<div class="checked">✓ ${esc(st.name)} is checked in</div>` : `<button class="checkin" data-act="checkin">I'm here</button>`}
        ${b.mode === 'online' && b.meet_url ? `<a class="btn ghost wide" href="${esc(b.meet_url)}" target="_blank" rel="noopener">Join the class</a>` : b.location ? `<div class="muted small">At ${esc(b.location)}</div>` : ''}
      </div>`;
    else {
      const nd = nextClassDate(b);
      const when = nd === t ? 'Today' : nd === addDays(t, 1) ? 'Tomorrow' : nd ? fmtDate(nd, { weekday: 'long', day: 'numeric', month: 'short' }) : '';
      classCard = `
      <div class="card class-card">
        <div class="row spread"><span class="pill">${state === 'after' && done ? '✓ Attended today' : 'Next class'}</span><span class="muted small">${esc(b.mode === 'online' ? 'Online' : 'In studio')}</span></div>
        <h2 class="serif mid">${when ? esc(when) : 'No class scheduled'}</h2>
        ${nd === t && state === 'before' ? `<div class="countdown">Starts in ${untilText(toMinutes(b.start_time) - nowMinutes())}</div>` : ''}
        ${nd ? `<div class="muted">${fmtTime(b.start_time)} · ${esc(b.name)}${isHomeDay(b, nd) ? ' · home workout' : ''}</div><div class="small faint" style="margin-top:6px">Check-in opens ${checkinOpenMin()} minutes before class.</div>` : ''}
      </div>`;
    }

    return `
      ${childSwitcher()}
      <div class="hello"><div class="muted small">${greet}</div><h1 class="serif big">${esc(st.name)}</h1></div>
      ${classCard}
      <div class="stats">
        <div class="stat"><b>${strk}</b><span>day streak</span></div>
        <div class="stat"><b>${ms.classes}</b><span>classes this month</span></div>
        <div class="stat"><b>${ms.videos}</b><span>practice videos</span></div>
      </div>
      <button class="card badge-strip" data-tab="progress">
        ${badgeMedal(ms.badge, 44)}
        <div class="grow" style="text-align:left">
          <div><b>${ms.badge ? ms.badge.label + ' this month' : 'No badge yet this month'}</b></div>
          <div class="muted small">${nb ? `${nb.left} more video${nb.left === 1 ? '' : 's'} for ${nb.label}` : 'Top badge reached. Brilliant!'}</div>
        </div><span class="muted">›</span>
      </button>
      ${lastFb ? `<div class="card"><div class="row spread"><span class="muted small">Coach's feedback · ${fmtDate(lastFb.reviewed_at)}</span>${starsHtml(lastFb.stars)}</div>
        <p class="quote serif">“${esc(lastFb.feedback || 'Well done!')}”</p><div class="small faint">${esc(lastFb.note || '')}</div></div>` : ''}
      ${S.announcements.slice(0, 2).map(a => `<div class="card"><div class="muted small">${fmtDate(a.created_at)}</div><h3 style="margin:4px 0 6px">${esc(a.title)}</h3><p class="pre">${esc(a.body)}</p></div>`).join('')}
    `;
  },

  // ---------- Practice ----------
  practice() {
    const st = child();
    const vids = S.videos.filter(v => v.student_id === st.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return `
      ${childSwitcher()}
      <div class="hello"><div class="muted small">${esc(st.name)}'s practice</div><h1 class="serif big">Practice</h1></div>
      <div class="card stack">
        <p>Record today's practice and send it to the coach. Short clips are best: under 1 minute.</p>
        <div class="row">
          ${canRecord() ? `<button class="grow" data-act="record">Record now</button>`
            : `<label class="btn grow" style="margin:0;color:#000">Record now<input type="file" accept="video/*" capture="user" class="hidden" data-pick></label>`}
          <label class="btn ghost grow" style="margin:0">Choose video<input type="file" accept="video/*" class="hidden" data-pick></label>
        </div>
      </div>
      <h3 class="section">Sent videos</h3>
      ${vids.length ? vids.map(v => `
        <div class="card video-item">
          <button class="play" data-play="${v.id}" aria-label="Play">${iconPlay()}</button>
          <div class="grow">
            <div class="row spread"><b>${fmtDate(v.created_at, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
              ${v.status === 'reviewed' ? starsHtml(v.stars) : '<span class="pill warn">Waiting for coach</span>'}</div>
            ${v.note ? `<div class="muted small">${esc(v.note)}</div>` : ''}
            ${v.feedback ? `<div class="fb">“${esc(v.feedback)}”</div>` : ''}
          </div>
        </div>`).join('') : '<div class="empty">No videos yet. Send the first one today!</div>'}
    `;
  },

  // ---------- Progress ----------
  progress() {
    const st = child();
    const b = batchOf(st);
    const ms = monthStats(st.id, S.month, S.attendance, S.videos, S.settings);
    const nb = nextBadge(ms.videos, S.settings);
    const isNow = S.month === monthOf(today());
    const goal = nb ? nb.need : S.settings.badge_platinum;
    const pct = Math.min(100, Math.round((ms.videos / goal) * 100));
    return `
      ${childSwitcher()}
      <div class="row spread month-nav">
        <button class="ghost small" data-month="-1" aria-label="Previous month">‹</button>
        <h2 class="serif mid">${fmtMonth(S.month)}</h2>
        <button class="ghost small" data-month="1" ${isNow ? 'disabled' : ''} aria-label="Next month">›</button>
      </div>
      <div class="card medal-card">
        ${badgeMedal(ms.badge, 92)}
        <h2 class="serif mid">${ms.badge ? ms.badge.label : 'Keep going'}</h2>
        <div class="muted">${ms.points} points · ${ms.videos} ${ms.videos === 1 ? 'video' : 'videos'} · ${ms.classes} ${ms.classes === 1 ? 'class' : 'classes'}</div>
        ${isNow ? `<div class="bar"><i style="width:${pct}%"></i></div>
        <div class="small muted">${nb ? `${ms.videos} of ${nb.need} videos for ${nb.label}` : 'Platinum! The top badge.'}</div>` : ''}
        <div class="ladder">
          ${[['silver', S.settings.badge_silver], ['gold', S.settings.badge_gold], ['platinum', S.settings.badge_platinum]].map(([k, n]) => `
            <div class="${ms.videos >= n ? 'got' : ''}">${badgeMedal({ key: k }, 26)}<span>${k[0].toUpperCase() + k.slice(1)}</span><small>${n} videos</small></div>`).join('')}
        </div>
      </div>
      <h3 class="section">Attendance</h3>
      <div class="card">${calendar(st, b)}
        <div class="row small muted" style="margin-top:10px;gap:14px"><span><i class="dot p"></i>Attended</span><span><i class="dot m"></i>Missed</span><span><i class="dot f"></i>Coming up</span></div>
      </div>
      <h3 class="section">Top dancers in ${esc(b?.name || 'the batch')}</h3>
      <div class="card" id="board"><div class="muted small">Loading…</div></div>
      <p class="small faint" style="margin-top:10px">Points: ${S.settings.points_attendance} per class, ${S.settings.points_video} per video, ${S.settings.points_star} per star from the coach.</p>
    `;
  },

  // ---------- Me ----------
  me() {
    const p = S.session.profile || {};
    const wa = waLink(S.settings.coach_whatsapp, 'Hi Coach, ');
    const thisMonth = monthOf(today());
    return `
      <div class="hello"><div class="muted small">${esc(S.session.user.email)}</div><h1 class="serif big">${esc(p.full_name || 'My account')}</h1></div>
      <h3 class="section">Children</h3>
      ${S.students.map(st => {
        const b = batchOf(st);
        const fee = S.fees.find(f => f.student_id === st.id && f.month === thisMonth);
        return `<div class="card row">
          <div class="avatar">${esc(initials(st.name))}</div>
          <div class="grow"><b>${esc(st.name)}</b>${st.age ? `<span class="muted"> · ${st.age} yrs</span>` : ''}
            <div class="muted small">${b ? `${esc(b.name)} · ${fmtDays(b.days)} · ${fmtTime(b.start_time)}` : 'No batch yet'}</div></div>
          ${fee ? `<span class="pill ${fee.status === 'paid' ? 'ok' : 'warn'}">${fee.status === 'paid' ? 'Paid' : 'Fee due ' + money(fee.amount)}</span>` : ''}
        </div>`;
      }).join('')}
      <h3 class="section">Fees</h3>
      <div class="card">${S.fees.length ? `<table class="mini"><tbody>${[...S.fees].sort((a, b) => b.month.localeCompare(a.month)).slice(0, 12).map(f => `
        <tr><td>${fmtMonth(f.month)}</td><td>${esc(S.students.find(st => st.id === f.student_id)?.name || '')}</td><td>${money(f.amount)}</td>
        <td><span class="pill ${f.status === 'paid' ? 'ok' : 'warn'}">${f.status === 'paid' ? 'Paid' : 'Due'}</span></td></tr>`).join('')}</tbody></table>` : '<div class="muted">No fees recorded yet.</div>'}</div>
      <h3 class="section">Privacy</h3>
      <div class="card stack">
        <div class="small muted">${p.consent_at ? `You agreed on ${fmtDate(p.consent_at.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })} that the coach sees your child's practice videos and attendance, only to teach.` : 'The coach sees the practice videos you send and the attendance, only to teach and give feedback.'}</div>
        <label class="tick"><input type="checkbox" data-media ${p.media_ok ? 'checked' : ''}> <span>Locker Tamizh may share my child's clips in its posts.</span></label>
      </div>
      ${remindersSupported() ? `<h3 class="section">Reminders</h3>
      <div class="card"><label class="tick"><input type="checkbox" data-remind ${remindersOn() ? 'checked' : ''}> <span>Remind me on this phone when check-in opens (${S.settings.checkin_open_min ?? 30} minutes before class).</span></label></div>` : ''}
      <div class="stack" style="margin-top:20px">
        <a class="btn ghost wide" href="${esc('https://wa.me/?text=' + encodeURIComponent(`My child dances every morning with ${CONFIG.programName} by ${CONFIG.brandName}. Book a trial class here: ${new URL('../enroll/?src=friend', location.href).href}`))}" target="_blank" rel="noopener">Invite a friend</a>
        ${wa ? `<a class="btn ghost wide" href="${esc(wa)}" target="_blank" rel="noopener">Message the coach</a>` : ''}
        <button class="ghost wide" data-act="signout">Sign out</button>
      </div>
      <p class="small faint" style="text-align:center;margin-top:24px">${esc(CONFIG.programName)} by ${esc(CONFIG.brandName)}${isDemo ? ' · demo' : ''}</p>
    `;
  },
};

function calendar(st, b) {
  const days = daysInMonth(S.month);
  const first = new Date(S.month + '-01T00:00:00Z').getUTCDay();
  const t = today();
  const present = new Set(S.attendance.filter(a => a.student_id === st.id && a.status === 'present').map(a => a.date));
  let cells = DAY_NAMES.map(d => `<div class="cal-h">${d[0]}</div>`).join('') + '<div></div>'.repeat(first);
  for (let d = 1; d <= days; d++) {
    const date = `${S.month}-${String(d).padStart(2, '0')}`;
    const cls = present.has(date) ? 'p' : b && runsOn(b, date) && date >= (st.joined_on || '') ? (date < t ? 'm' : 'f') : '';
    cells += `<div class="cal-d ${cls} ${date === t ? 'today' : ''}">${d}</div>`;
  }
  return `<div class="cal">${cells}</div>`;
}

async function loadLeaderboard() {
  const st = child();
  const el = $('#board');
  if (!el || !st?.batch_id) { if (el) el.innerHTML = '<div class="muted">No batch yet.</div>'; return; }
  try {
    const rows = (await s.leaderboard(st.batch_id, S.month)).slice(0, 10);
    const mine = new Set(S.students.map(x => x.id));
    el.innerHTML = rows.length ? rows.map((r, i) => `
      <div class="lb ${mine.has(r.student_id) ? 'me' : ''}"><span class="rank">${i + 1}</span><span class="grow">${esc(r.first_name)}</span><b>${r.points}</b><span class="muted small">pts</span></div>`).join('')
      : '<div class="muted">No points yet this month.</div>';
  } catch (err) { el.innerHTML = `<div class="muted small">Could not load: ${esc(err.message)}</div>`; }
}

// ---------- actions ----------

let bound = false;
function bind() {
  if (bound) return; // listeners are added once per page
  bound = true;
  root.addEventListener('click', async e => {
    const t = e.target;
    const tab = t.closest('[data-tab]')?.dataset.tab;
    if (tab) { S.tab = tab; render(); window.scrollTo(0, 0); return; }
    const ch = t.closest('[data-child]')?.dataset.child;
    if (ch) { S.childId = ch; localStorage.setItem('dawnce-child', ch); render(); return; }
    const m = t.closest('[data-month]')?.dataset.month;
    if (m) {
      const [y, mo] = S.month.split('-').map(Number);
      const d = new Date(Date.UTC(y, mo - 1 + Number(m), 1));
      const next = d.toISOString().slice(0, 7);
      if (next <= monthOf(today())) { S.month = next; render(); }
      return;
    }
    const play = t.closest('[data-play]')?.dataset.play;
    if (play) return playVideo(play);
    const act = t.closest('[data-act]')?.dataset.act;
    if (act === 'checkin') return checkIn(t.closest('button'));
    if (act === 'record') { const f = await openRecorder({ title: `${child().name}'s practice` }); if (f) sendVideo(f); return; }
    if (act === 'signout') return signOut();
    if (act === 'refresh') { await loadData(); render(); }
  });
  // Back in the app (phone unlocked, tab shown): fetch new feedback and re-check the class state.
  let lastLoad = Date.now();
  // Say so when the phone is offline, instead of letting taps fail one by one.
  const offBar = Object.assign(document.createElement('div'), { className: 'offline-bar', textContent: 'No internet connection. Check your data or Wi-Fi.' });
  document.body.append(offBar);
  const showNet = () => { offBar.hidden = navigator.onLine; };
  addEventListener('offline', showNet);
  addEventListener('online', showNet);
  showNet();
  document.addEventListener('visibilitychange', async () => {
    // Coming back from the camera or gallery: do not re-render, or the picked file is lost.
    if (document.hidden || $('.modal-back') || $('.rec') || Date.now() - S.picking < 600000 || Date.now() - lastLoad < 20000) return;
    lastLoad = Date.now();
    try { await loadData(); render(); } catch { /* offline: keep what is shown */ }
  });
  setInterval(() => { if (!document.hidden && !$('.modal-back') && S.tab === 'today') render(); }, 60000);
  root.addEventListener('click', e => { if (e.target.closest('label.btn')?.querySelector('[data-pick]')) S.picking = Date.now(); }, true);
  // Android app: the back button closes a sheet, then goes to Today, then puts
  // the app in the background (not closed), so opening it again is instant.
  window.Capacitor?.Plugins?.App?.addListener('backButton', () => {
    const rec = document.querySelector('.rec');
    if (rec) return rec.close();
    const open = document.querySelector('.celebrate, .modal-back');
    if (open) return open.click();
    if (S.tab !== 'today') { S.tab = 'today'; render(); window.scrollTo(0, 0); return; }
    const app = window.Capacitor.Plugins.App;
    (app.minimizeApp ? app.minimizeApp() : app.exitApp());
  });
  root.addEventListener('change', async e => {
    if (e.target.matches('[data-remind]')) { setReminders(e.target.checked); remind(); toast(e.target.checked ? 'Reminders on' : 'Reminders off'); return; }
    if (e.target.matches('[data-media]')) {
      const on = e.target.checked;
      try { S.session.profile = { ...S.session.profile, ...(await s.update('profiles', S.session.user.id, { media_ok: on })) }; toast(on ? 'Thank you. Noted.' : 'Noted: clips stay private.'); }
      catch (err) { e.target.checked = !on; toast('Could not save: ' + err.message); }
      return;
    }
    if (e.target.matches('[data-pick]')) {
      S.picking = 0;
      if (e.target.files[0]) { sendVideo(e.target.files[0]); e.target.value = ''; }
    }
  });
}

async function checkIn(btn) {
  const st = child();
  const b = batchOf(st);
  if (classState(b) !== 'open') return toast(`Check-in opens ${checkinOpenMin()} minutes before class.`);
  btn.disabled = true;
  try {
    const row = await s.insert('attendance', {
      student_id: st.id, batch_id: b.id, date: today(), status: 'present', method: 'self', checked_in_at: new Date().toISOString(),
    });
    S.attendance.push(row);
    render();
    const n = streak(st.id, b, S.attendance);
    (await import('../lib/dancer.js?v=202612192039')).celebrate({ title: "You're in!", sub: n > 1 ? `${st.name} · ${n} classes in a row` : `Have a great class, ${st.name}` });
  } catch (err) {
    btn.disabled = false;
    toast(/duplicate|unique/i.test(err.message) ? 'Already checked in today.' : 'Could not check in: ' + err.message);
  }
}

async function sendVideo(file) {
  const st = child();
  if (!/^video\//.test(file.type || 'video/')) return toast('Please pick a video.');
  const secs = await durationOf(file);
  if (secs > 180) return toast(`That video is ${Math.round(secs / 60)} minutes long. Please send a clip under 3 minutes.`);
  if (file.size > CONFIG.maxVideoMB * 1048576 && (navigator.deviceMemory || 8) < 4) return toast(`That video is ${Math.round(file.size / 1048576)} MB, too big to send. Tap "Record now": videos recorded in the app are small.`);
  const url = URL.createObjectURL(file);
  const m = modal(`
    <h2>Send to coach</h2>
    <video src="${url}#t=0.1" controls playsinline preload="auto" class="preview"></video>
    <form id="vform" class="stack" style="margin-top:14px">
      <div><label for="v-note">What did ${esc(st.name)} practise? (optional)</label><input id="v-note" name="note" maxlength="140" placeholder="Wrist rolls, points, full routine…"></div>
      <div class="row"><button type="button" class="ghost grow" data-close>Cancel</button><button type="submit" class="grow">Send</button></div>
    </form>`, { onClose: () => URL.revokeObjectURL(url) });
  m.el.querySelector('#vform').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true; btn.textContent = 'Preparing…';
    try {
      // Large gallery videos are made smaller first (about 7 MB a minute), so uploads are quick on mobile data.
      file = await shrink(file, p => { btn.textContent = `Preparing ${Math.round(p * 100)}%`; });
      if (file.size > CONFIG.maxVideoMB * 1048576) throw new Error(`the video is ${Math.round(file.size / 1048576)} MB. Use "Record now" in the app: its videos are small`);
      const mb = (file.size / 1048576).toFixed(1);
      btn.textContent = `Sending ${mb} MB…`;
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
      const path = `${st.id}/${today()}-${uid()}.${ext}`;
      await s.upload(file, path, p => { btn.textContent = p < 1 ? `Sending ${mb} MB · ${Math.round(p * 100)}%` : 'Saving…'; });
      const before = monthStats(st.id, monthOf(today()), S.attendance, S.videos, S.settings).badge;
      const row = await s.insert('videos', { student_id: st.id, storage_path: path, size_bytes: file.size, note: formData(e.target).note, status: 'submitted' });
      S.videos.push(row);
      const after = monthStats(st.id, monthOf(today()), S.attendance, S.videos, S.settings).badge;
      m.close();
      render();
      const { celebrate } = await import('../lib/dancer.js?v=202612192039');
      if (after && after.key !== before?.key) celebrate({ title: `${after.label}!`, sub: `${st.name} unlocked the ${after.label} badge this month`, ms: 3400 });
      else celebrate({ title: 'Sent!', sub: 'The coach will watch it soon', ms: 2200 });
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Send';
      toast('Could not send: ' + err.message);
    }
  };
}

async function playVideo(id) {
  const v = S.videos.find(x => x.id === id);
  const url = await s.mediaUrl(v.storage_path);
  modal(`
    <h2>${fmtWhen(v.created_at)}</h2>
    ${url ? `<video src="${esc(url)}" controls autoplay playsinline class="preview"></video>`
      : isDemo ? '<div class="sample-clip"><canvas></canvas><span>Sample clip · demo</span></div>'
      : '<div class="empty">This video was cleared from storage after it was reviewed. The coach\'s stars and words are kept.</div>'}
    ${v.feedback ? `<div class="card" style="margin-top:12px"><div class="row spread"><span class="muted small">Coach</span>${starsHtml(v.stars)}</div><p class="quote serif">“${esc(v.feedback)}”</p></div>` : ''}
    <button class="ghost wide" data-close style="margin-top:14px">Close</button>`);
  const c = document.querySelector('.modal .sample-clip canvas');
  if (c) import('../lib/dancer.js?v=202612192039').then(m => m.mountDancer(c, { height: 0.86, base: 0.95 })).catch(() => {});
}

async function signOut() {
  await s.signOut();
  localStorage.removeItem('dawnce-child');
  location.reload();
}

// ---------- bits ----------

function untilText(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h ${m}m` : `${m} min`;
}
function starsHtml(n) {
  n = Number(n || 0);
  return `<span class="stars" aria-label="${n} of 3 stars">${'★'.repeat(n)}<i>${'★'.repeat(3 - n)}</i></span>`;
}
function badgeMedal(badge, size) {
  const colors = { silver: '#c4c4c4', gold: '#f1c75b', platinum: '#d9e4ee' };
  const c = badge ? colors[badge.key] : '#333';
  return `<svg class="medal" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="none" stroke="${c}" stroke-width="3"/>
    <circle cx="24" cy="24" r="15" fill="${badge ? c : 'none'}" stroke="${c}" stroke-width="1.5"/>
    <path d="M20 16v16h10" fill="none" stroke="${badge ? '#000' : c}" stroke-width="3"/></svg>`;
}
function iconSun() { return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'; }
function iconCam() { return '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/></svg>'; }
function iconStar() { return '<svg viewBox="0 0 24 24"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>'; }
function iconUser() { return '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>'; }
function iconPlay() { return '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>'; }
