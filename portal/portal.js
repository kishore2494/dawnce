// Dawnce coach portal. Pages are chosen by the URL hash (#dashboard, #students …).
import { store, isDemo } from '../lib/store.js?v=202612292247';
import { authScreen, demoBar, toast, modal, $, formData, SUN } from '../lib/ui.js?v=202612292247';
import { DEMO_COACH } from '../lib/demo.js?v=202612292247';
import { feeState, PILL, openReceipt } from '../lib/payfees.js?v=202612292247';
import { webPushSupported, webPushState, enableWebPush, disableWebPush, startWebPush } from '../lib/webpush.js?v=202612292247';
import { CONFIG } from '../config.js?v=202612292247';
import { taskState, tasksFor } from '../lib/tasks.js?v=202612292247';
import {
  esc, today, monthOf, addDays, daysInMonth, runsOn, classState, isHomeDay, setCheckinOpen, fmtDate, fmtMonth, fmtTime, fmtWhen, fmtDays, DAY_NAMES,
  monthStats, streak, leaderboard, money, waLink, initials, firstName, BADGES, cleanPhone, weekday } from '../lib/util.js?v=202612292247';

const root = $('#root');
// Team roles (supabase/roles.sql): the head coach sees everything; a trainer their own
// batches; the admin (front desk) leads, fees and families.
const ROLE_PAGES = {
  trainer: ['dashboard', 'attendance', 'calls', 'videos', 'tasks', 'lessons', 'students', 'rewards', 'announcements'],
  admin: ['dashboard', 'students', 'families', 'leads', 'fees', 'rewards', 'announcements'],
};
const ROLE_NAME = { coach: 'Head coach', trainer: 'Trainer', admin: 'Admin' };
const myPages = () => D.role === 'coach' ? PAGES : PAGES.filter(([k]) => ROLE_PAGES[D.role]?.includes(k));
const can = k => myPages().some(([x]) => x === k);
const D = {}; // all data
const UI = { attDate: today(), attBatch: '', regMonth: monthOf(today()), vidFilter: 'submitted', vidShow: 40, q: '', feeQ: '', stBatch: '', stStatus: 'active', feeMonth: monthOf(today()), rewMonth: monthOf(today()), taskMonth: monthOf(today()), taskBatch: '', leadFilter: 'open' };
let s;
// Attendance grows by about 3,000 rows a month in a full studio, so the portal loads it from the
// start of the month 12 months back. An older month is fetched when the coach picks it.
const monthsBack = n => { const d = new Date(monthOf(today()) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
let attFrom = monthsBack(12) + '-01';

const PAGES = [
  ['dashboard', 'Dashboard'], ['attendance', 'Attendance'], ['calls', 'Calls'], ['videos', 'Videos'], ['tasks', 'Monthly tasks'], ['lessons', 'Lessons'], ['students', 'Students'],
  ['families', 'Families'], ['batches', 'Batches'], ['leads', 'Leads'], ['fees', 'Fees'],
  ['rewards', 'Rewards'], ['announcements', 'Announcements'], ['settings', 'Settings'],
];

init();

// The portal could not start: the sign-in ran out, or there is no internet.
async function startFailed(err) {
  if (/permission denied|jwt|not authenticated|401/i.test(err?.message || '')) {
    await s.signOut().catch(() => {});
    toast('Please sign in again.');
    return authScreen(root, s, { audience: 'coach', demoEmail: DEMO_COACH, onDone: () => location.reload() });
  }
  root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center">
    <p>No internet connection, or the server did not answer.</p><button id="retry">Try again</button></div></div>`;
  $('#retry').onclick = () => location.reload();
}

async function init() {
  s = await store();
  trackWrites();
  let sess;
  try { sess = await s.session(); } catch (err) { return startFailed(err); }
  if (!sess) return authScreen(root, s, { audience: 'coach', demoEmail: DEMO_COACH, onDone: () => location.reload() });
  if (!['coach', 'trainer', 'admin'].includes(sess.profile?.role)) {
    root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center">
      <h2>This portal is for coaches</h2><p class="muted">You are signed in as ${esc(sess.user.email)}. Parents use the Dawnce app.</p>
      ${isDemo ? '<button id="as-coach">Switch to the coach demo</button>' : ''}
      <a class="btn ${isDemo ? 'ghost' : ''}" href="../app/">Open the Dawnce app</a><button class="ghost" id="so">Sign out</button></div></div>`;
    $('#so').onclick = async () => { await s.signOut(); location.reload(); };
    $('#as-coach')?.addEventListener('click', async () => { await s.signIn(DEMO_COACH); location.reload(); });
    return;
  }
  D.session = sess;
  D.role = sess.profile.role;
  try { await loadAll(); } catch (err) { return startFailed(err); }
  window.addEventListener('hashchange', () => { render(); if (current() === 'calls') refreshCalls(); else refreshPage(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshPage(); });
  window.addEventListener('focus', () => refreshPage()); // back from another window
  if (!isDemo) startWebPush(s, d => refreshPage(pushLists(d))); // a notification came: fetch the news
  s.onMeetings(() => refreshCalls());
  root.addEventListener('click', closeMenu, true);
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  // Search boxes hide the rows that do not match, without redrawing the page at every key.
  root.addEventListener('input', e => { if (e.target.matches('input[type=search][data-ui]')) { UI[e.target.dataset.ui] = e.target.value; findRows(e.target.value); } });
  document.addEventListener('click', keepTypedForm, true);
  root.addEventListener('change', e => { if (e.target.closest('#team-form') && e.target.name === 'role') e.target.form.querySelector('[data-team-batches]').hidden = e.target.value !== 'trainer'; });
  render();
  // Keep the open page fresh: check-ins, new practice videos and new trial leads
  // arrive while the coach has the portal open all day.
  setInterval(() => {
    if (document.hidden || $('.modal-back')) return;
    if (current() === 'calls') return refreshCalls();
    refreshPage();
  }, 30000);
}

// Phone menu: a tap beside it (on the dimmed page) closes it, and does not press what is underneath.
function closeMenu(e) {
  const shell = $('#shell');
  if (!shell?.classList.contains('open') || e.target.closest('.side, [data-act=menu]')) return;
  e.preventDefault(); e.stopPropagation();
  shell.classList.remove('open');
}

// lib/ui.js closes a form when the dark backdrop around it is tapped. On a phone that is an easy
// slip (to hide the keyboard), so a form with typed input stays open: Cancel closes it.
function keepTypedForm(e) {
  if (!e.target.classList?.contains('modal-back')) return;
  const form = e.target.querySelector('form');
  if (form && [...form.elements].some(edited)) { e.stopPropagation(); toast('Not saved yet: tap Save, or Cancel to close.'); }
}
const edited = el => (el.tagName === 'SELECT' ? el.selectedIndex !== Math.max(0, [...el.options].findIndex(o => o.defaultSelected))
  : el.tagName === 'TEXTAREA' ? el.value !== el.defaultValue
  : el.tagName !== 'INPUT' ? false
  : el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked
  : el.type === 'file' ? el.files.length > 0
  : el.value !== el.defaultValue);

// A refresh that was fetching while the coach saved something brings back rows older than what
// they just saved (a tick that vanishes for 30 s), so such a refresh is dropped.
let writes = 0, pendingWrites = 0;
function trackWrites() {
  for (const k of ['insert', 'insertMany', 'update', 'remove', 'makeMonthFees']) {
    const f = s[k];
    if (typeof f === 'function') s[k] = async (...a) => { pendingWrites++; try { return await f.apply(s, a); } finally { pendingWrites--; writes++; } };
  }
}

// What families can change while the portal is open, per page.
const LISTS = {
  profiles: () => s.list('profiles', {}, { order: 'full_name', asc: true }),
  students: () => s.list('students', {}, { order: 'name', asc: true }),
  attendance: (from = attFrom) => s.list('attendance', {}, { order: 'date', since: ['date', from] }),
  videos: () => s.list('videos'),
  leads: () => s.list('leads'),
  fees: () => s.list('fees', {}, { order: 'month' }),
  lessons: () => s.list('lessons'),
  tasks: () => s.list('tasks', {}, { order: 'pos', asc: true }),
  announcements: () => s.list('announcements'),
  danceDays: () => (can('videos') || can('students') ? s.list('dance_days', {}, { order: 'date', since: ['date', addDays(today(), -62)] }) : Promise.resolve([])),
};
const LIVE = {
  dashboard: ['attendance', 'videos', 'danceDays', 'leads', 'profiles', 'students', 'fees'],
  fees: ['fees', 'students', 'profiles'],
  attendance: ['attendance'],
  videos: ['videos', 'students'],
  tasks: ['tasks', 'videos', 'students'],
  leads: ['leads'],
  lessons: ['lessons'],
  rewards: ['attendance', 'videos'],
  families: ['profiles', 'students'],
  students: ['profiles', 'students'],
  announcements: ['announcements'],
};
// Lists a role cannot read come back empty (supabase/roles.sql): no need to ask every 30 s.
const READS = { videos: 'videos', leads: 'leads', fees: 'fees', lessons: 'lessons', tasks: 'tasks' };
// A coach notification names what changed (tag "lead-…", "claim-…", "online-…", "video-…"):
// fetch that list too, so the menu badge is right on any page.
const pushLists = d => [{ lead: 'leads', claim: 'fees', online: 'fees', video: 'videos' }[String(d?.tag || '').split('-')[0]]].filter(k => k && can(k));
// Attendance: the live refresh fetches only the part the open page shows; older rows stay as loaded.
function attCut() {
  const from = [addDays(today(), -15), monthOf(today()) + '-01', ...(current() === 'attendance' ? [UI.regMonth + '-01', UI.attDate] : []),
    ...(current() === 'rewards' ? [UI.rewMonth + '-01'] : [])].filter(Boolean).sort()[0];
  return from < attFrom ? attFrom : from;
}

// Never redraw under the coach's hands: an open form, typing, a loaded video, stars picked
// or feedback typed but not sent yet. Such a page redraws at the next quiet moment.
let stale = false;
function busy() {
  const a = document.activeElement;
  return !!($('.modal-back') || root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)
    || root.querySelector('video, .vcard[data-stars]')
    || [...root.querySelectorAll('main input, main textarea')].some(el => !el.matches('[data-ui]') && edited(el)));
}
function quietRender() { if (busy()) stale = true; else render(); }

let freshening = false;
async function refreshPage(extra = []) {
  if (stale && !busy()) render();
  const keys = [...new Set([...(LIVE[current()] || []), ...extra])].filter(k => !READS[k] || can(READS[k]));
  if (!keys.length || freshening || document.hidden || pendingWrites) return;
  freshening = true;
  const w = writes;
  try {
    const cut = keys.includes('attendance') ? attCut() : '';
    const rows = await Promise.all(keys.map(k => (k === 'attendance' ? LISTS.attendance(cut) : LISTS[k]())));
    if (pendingWrites || writes !== w) return; // the coach saved something meanwhile: these rows may be older
    let changed = false;
    keys.forEach((k, i) => {
      const mine = k === 'attendance' ? D.attendance.filter(a => a.date >= cut) : D[k];
      if (JSON.stringify(rows[i]) === JSON.stringify(mine)) return;
      changed = true;
      D[k] = k === 'attendance' ? [...rows[i], ...D.attendance.filter(a => a.date < cut)] : rows[i];
    });
    if (changed) quietRender();
  } catch { /* offline for a moment: the next round tries again */ } finally { freshening = false; }
}

async function loadAll() {
  [D.profiles, D.students, D.batches, D.attendance, D.videos, D.fees, D.leads, D.announcements, D.settings, D.meetings, D.invites] = await Promise.all([
    s.list('profiles', {}, { order: 'full_name', asc: true }),
    s.list('students', {}, { order: 'name', asc: true }),
    s.list('batches', {}, { order: 'start_time', asc: true }),
    LISTS.attendance(),
    s.list('videos'),
    s.list('fees', {}, { order: 'month' }),
    s.list('leads'),
    s.list('announcements'),
    s.getSettings(),
    s.list('meetings', {}, { order: 'starts_at', asc: true }),
    s.list('meeting_invites', {}, { order: null }),
  ]);
  D.recAnswers = await s.list('recording_consents', {}, { asc: true }).catch(() => []);
  D.lessons = await s.list('lessons').catch(() => []);
  D.tasks = await LISTS.tasks().catch(() => []);
  D.danceDays = await LISTS.danceDays().catch(() => []);
  D.batchTrainers = await s.list('batch_trainers', {}, { order: null }).catch(() => []);
  // A trainer works with their own batches only.
  if (D.role === 'trainer') D.batches = D.batches.filter(b => D.batchTrainers.some(x => x.batch_id === b.id && x.user_id === D.session.user.id));
  setCheckinOpen(D.settings.checkin_open_min);
  if (!UI.attBatch) UI.attBatch = D.batches.find(b => runsOn(b, today()))?.id || D.batches[0]?.id || '';
}

const page = () => (location.hash.slice(1) || 'dashboard').split('?')[0];
const current = () => (can(page()) ? page() : 'dashboard'); // the page on screen (a role's own pages only)
const parents = () => D.profiles.filter(p => p.role === 'parent');
const active = () => D.students.filter(st => st.status === 'active');
const batchById = id => D.batches.find(b => b.id === id);
const studentById = id => D.students.find(st => st.id === id);
const parentById = id => D.profiles.find(p => p.id === id);

function counts() {
  const m = monthOf(today());
  return {
    videos: D.videos.filter(v => v.status === 'submitted').length,
    leads: D.leads.filter(l => l.status === 'new').length,
    families: parents().filter(p => !D.students.some(st => st.parent_id === p.id)).length,
    fees: D.fees.filter(f => feeState(f) === 'claimed' || (f.month === m && feeState(f) === 'overdue')).length,
    calls: D.meetings.filter(x => x.status === 'live').length,
  };
}

function render() {
  stale = false;
  const p = current();
  const c = counts();
  const badge = { videos: c.videos, leads: c.leads, families: c.families, fees: c.fees, calls: c.calls };
  root.innerHTML = `
    ${demoBar(async () => { await s.reset(); location.reload(); })}
    <div class="shell" id="shell">
      <aside class="side">
        <div class="brand">${SUN}<div><b>${esc(CONFIG.programName)}</b><small>Coach portal</small></div></div>
        ${myPages().map(([k, label]) => `<a class="nav ${p === k ? 'on' : ''}" href="#${k}">${label}${badge[k] ? `<span class="count${k === 'calls' ? ' live' : ''}"${k === 'calls' ? ' title="Live now"' : ''}>${badge[k]}</span>` : ''}</a>`).join('')}
        <div class="foot"><div>${esc(D.session.profile.full_name || D.session.user.email)}<small class="muted" style="display:block">${ROLE_NAME[D.role] || ''}</small></div>
          <button class="link" data-act="signout" style="padding-left:0">Sign out</button> · <a href="../app/" class="muted">Parent app</a>${!can('settings') && !isDemo && webPushSupported() ? ' · <button class="link" data-act="notify-panel" style="padding-left:0">Notifications</button>' : ''}</div>
      </aside>
      <div>
        <div class="topbar"><button class="ghost small" data-act="menu" aria-label="Menu">☰</button><b>${esc(PAGES.find(x => x[0] === p)[1])}</b></div>
        <main class="main">${pages[p]()}</main>
      </div>
    </div>`;
  if (p === 'settings') { showUsage(); showPayKeys(); showNotify(); }
  const box = root.querySelector('main input[type=search][data-ui]');
  if (box?.value) findRows(box.value);
}

// Search boxes: hide the table rows that do not match (each row carries its words in data-row).
function findRows(q) {
  q = q.trim().toLowerCase();
  let n = 0;
  root.querySelectorAll('main tr[data-row]').forEach(tr => { tr.hidden = !!q && !tr.dataset.row.includes(q); if (!tr.hidden) n++; });
  const none = root.querySelector('main tr[data-none]');
  if (none) none.hidden = n > 0;
}
const findText = (...words) => esc(words.filter(Boolean).join(' ').toLowerCase());
const digits = p => String(p || '').replace(/\D/g, '');

// The n newest rows by a time, without sorting a whole long list (attendance grows fast).
function newest(rows, at, n = 8) {
  const top = [];
  for (const r of rows) {
    const k = String(at(r) || '');
    if (top.length === n && k <= top[n - 1][0]) continue;
    top.push([k, r]);
    top.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
    if (top.length > n) top.pop();
  }
  return top.map(x => x[1]);
}
// A month's attendance, and its practice videos give or take a day (util.js monthStats() then
// counts the month exactly in India time). Handing it these instead of every row keeps long lists fast.
const monthAtt = month => D.attendance.filter(a => String(a.date).startsWith(month));
function monthVideos(month) {
  const from = addDays(month + '-01', -1), to = addDays(addDays(month + '-01', 31).slice(0, 7) + '-01', 1);
  return D.videos.filter(v => { const c = String(v.created_at || ''); return c >= from && c < to; });
}
const presentMap = date => new Map(D.attendance.filter(a => a.date === date && a.status === 'present').map(a => [a.student_id, a]));
// First run: what to do when there is no batch or no student yet.
const noBatch = () => (D.role === 'trainer' ? 'No batch yet. The head coach gives you your batches in Settings, Team.'
  : D.role === 'coach' ? 'No batch yet. <a href="#batches">Add your first batch</a>: days, time and the class link.' : 'No batch yet. The head coach adds the batches.');
const noStudents = () => (D.role === 'trainer' ? 'No students in your batches yet.'
  : 'No students yet. Add one with "+ Add student", or add a child to a parent account under <a href="#families">Families</a>.');
function firstSteps() {
  if (D.role === 'trainer') return D.batches.length ? '' : `<div class="card" style="margin-bottom:16px">${noBatch()}</div>`;
  if (D.role === 'admin') return D.students.length ? '' : `<div class="card" style="margin-bottom:16px">${noStudents()}</div>`;
  if (D.batches.length && D.students.length) return '';
  const steps = [
    [D.batches.length, '<a href="#batches">Add your batches</a>: days, time and the class link.'],
    [parents().length, 'Share the parent app link (Settings, "Links to share"). Parents sign up there.'],
    [D.students.length, 'Add each child under their parent in <a href="#families">Families</a> (or in <a href="#students">Students</a>, and link the parent later).'],
    [Number(D.settings.fee_monthly) > 0 || D.settings.coach_whatsapp, '<a href="#settings">Settings</a>: your WhatsApp number, the monthly fee, the due day and your UPI ID.'],
  ];
  return `<div class="card" style="margin-bottom:16px"><h3>Getting started</h3>${steps.map(([done, html], i) => `<div class="row" style="padding:5px 0"><span class="pill ${done ? 'ok' : ''}">${done ? '✓' : i + 1}</span><span class="grow">${html}</span></div>`).join('')}</div>`;
}

// ================= pages =================

// Children who missed their batch's last 3 class days (all of them, and they did come before or
// joined earlier): a friendly message now is what keeps them.
function missingCard() {
  const t = today();
  const came = new Set(D.attendance.filter(a => a.status === 'present' && a.date >= addDays(t, -40)).map(a => a.student_id + '|' + a.date));
  const gone = active().filter(st => {
    const b = batchById(st.batch_id);
    if (!b || b.active === false) return false;
    const last = [];
    for (let i = 1; i <= 35 && last.length < 3; i++) { const d = addDays(t, -i); if (runsOn(b, d) && d >= (st.joined_on || '')) last.push(d); }
    return last.length === 3 && !last.some(d => came.has(st.id + '|' + d)) && !came.has(st.id + '|' + t);
  });
  if (!gone.length) return '';
  return `<div class="card" id="missing"><h3>Missing you</h3><div class="muted small" style="margin-bottom:6px">Did not come to the last 3 classes.</div>
    ${gone.slice(0, 8).map(st => {
      const p = D.profiles.find(x => x.id === st.parent_id);
      const wa = waLink(p?.phone, `Hi${p?.full_name ? ' ' + firstName(p.full_name) : ''}! We missed ${firstName(st.name)} in dance class. Is everything okay? We would love to see ${firstName(st.name)} at the next one.`);
      return `<div class="row" style="padding:6px 0"><span class="grow">${esc(st.name)}<small class="muted" style="display:block">${esc(batchById(st.batch_id)?.name || '')}</small></span>${wa ? `<a class="btn ghost small" href="${esc(wa)}" target="_blank" rel="noopener">Message</a>` : ''}</div>`;
    }).join('')}${gone.length > 8 ? `<div class="small muted">and ${gone.length - 8} more</div>` : ''}</div>`;
}

// Who played Lock It! in the kids' screen today: worth a word in class.
function homeDancers() {
  const ids = new Set((D.danceDays || []).filter(d => d.date === today()).map(d => d.student_id));
  const names = active().filter(st => ids.has(st.id)).map(st => firstName(st.name));
  return names.length ? `<div class="card"><h3>Danced at home today</h3><div>${names.map(esc).join(', ')}</div></div>` : '';
}

// Is the app used? On how many days a week does a child dance: in class, on video or with the day's game.
// This is what tells if a new screen works; days, not minutes or taps.
const NEW_KIDS_SCREEN = '2026-12-26';
function danceWeeks() {
  const t = today(), mon = addDays(t, -((weekday(t) + 6) % 7));
  const all = [
    ...D.attendance.filter(a => a.status === 'present').map(a => [a.student_id, a.date]),
    ...D.videos.map(v => [v.student_id, today(new Date(v.created_at))]),
    ...(D.danceDays || []).map(d => [d.student_id, d.date]),
  ];
  const seen = new Set(all.map(([id, d]) => id + d)), last = {}; // child and day, once; the last day of each child
  for (const [id, d] of all) if (d > (last[id] || '')) last[id] = d;
  const weeks = [];
  for (let w = 7; w >= 0; w--) {
    const from = addDays(mon, -7 * w), days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(from, i)).filter(d => d <= t);
    let n = 0, there = 0; // days danced; days the children were in the studio's list
    for (const st of D.students) {
      if (st.status !== 'active' && !(last[st.id] >= from)) continue; // one who left counts until the last day danced
      for (const d of days) { const danced = seen.has(st.id + d); n += danced; there += danced || (st.joined_on || '') <= d; }
    }
    weeks.push({ from, now: w === 0, avg: there ? n / there * days.length : 0, isNew: NEW_KIDS_SCREEN >= from && NEW_KIDS_SCREEN <= addDays(from, 6) });
  }
  if (!weeks.some(w => w.avg)) return '';
  const max = Math.max(...weeks.map(w => w.avg));
  return `<div class="card"><h3>Days danced per child, each week</h3>
    <div class="bars">${weeks.map(w => `<div class="${w.avg ? '' : 'zero'}${w.now ? ' part' : ''}" style="height:${w.avg ? Math.max(3, Math.round(w.avg / max * 84)) : 2}%" title="Week of ${fmtDate(w.from)}: ${w.avg.toFixed(1)} days"><span>${w.avg ? w.avg.toFixed(1) : ''}</span></div>`).join('')}</div>
    <div class="bars-x">${weeks.map(w => `<span>${w.now ? 'now' : fmtDate(w.from, { day: 'numeric', month: 'short' })}</span>`).join('')}</div>
    <div class="muted small" style="margin-top:8px">Class, practice video or the day's game: each day counts once. The open bar is this week so far.${weeks.some(w => w.isNew) ? ` The moving kids' screen came on ${fmtDate(NEW_KIDS_SCREEN)}.` : ''}</div></div>`;
}

// The studio's TeraBox (its two folders were made for this). terabox.com does not open on some Indian
// networks; 1024terabox.com is TeraBox's own second address.
const teraUrl = folder => 'https://www.1024terabox.com/main?category=all&path=' + encodeURIComponent('/' + folder);
const teraBox = folder => (D.role === 'coach' ? `<a class="btn small ghost" href="${teraUrl(folder)}" target="_blank" rel="noopener">Open TeraBox</a>` : '');

const pages = {
  dashboard() {
    const t = today();
    const m = monthOf(t);
    const c = counts();
    const todays = D.batches.filter(b => b.active !== false && runsOn(b, t));
    const expected = todays.flatMap(b => active().filter(st => st.batch_id === b.id));
    const presentToday = D.attendance.filter(a => a.date === t && a.status === 'present');
    const dueSum = D.fees.filter(f => f.month === m && f.status === 'due').reduce((n, f) => n + Number(f.amount || 0), 0);
    const got = presentMap(t);
    const vids = can('videos'); // the front desk does not see practice videos (supabase/roles.sql)
    const top = leaderboard(active(), m, monthAtt(m), vids ? monthVideos(m) : [], D.settings);
    if (!vids) top.sort((a, b) => b.classes - a.classes || a.student.name.localeCompare(b.student.name));

    // attendance rate for the last 14 class days
    const days = [];
    const presentOn = {};
    for (const a of D.attendance) if (a.status === 'present' && a.date >= addDays(t, -13)) presentOn[a.date] = (presentOn[a.date] || 0) + 1;
    for (let i = 13; i >= 0; i--) {
      const date = addDays(t, -i);
      const exp = active().filter(st => runsOn(batchById(st.batch_id), date) && (st.joined_on || '') <= date).length;
      days.push({ date, exp, pct: exp ? Math.round(((presentOn[date] || 0) / exp) * 100) : 0 });
    }
    const feed = [
      ...newest(D.attendance.filter(a => a.method === 'self'), a => a.checked_in_at || a.created_at).map(a => ({ at: a.checked_in_at || a.created_at, html: `<b>${esc(studentById(a.student_id)?.name || '?')}</b> checked in` })),
      ...newest(D.videos, v => v.created_at).map(v => ({ at: v.created_at, html: `<b>${esc(studentById(v.student_id)?.name || '?')}</b> sent a practice video` })),
      ...newest(D.leads, l => l.created_at).map(l => ({ at: l.created_at, html: `New lead: <b>${esc(l.name)}</b>${l.child_name ? ` for ${esc(l.child_name)}` : ''}` })),
    ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);

    return `
      <div class="page-head"><div><div class="muted">${fmtDate(t, { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>Good ${greeting()}, ${esc(firstName(D.session.profile.full_name) || 'Coach')}</h1></div></div>
      ${!isDemo && webPushSupported() && Notification.permission === 'default' && !localStorage.getItem('dawnce-notify-later') ? `<div class="card row notify-nudge" style="margin-bottom:16px;align-items:center;gap:12px">
        <div class="grow"><b>Get a notification</b> ${notifyWhat()}</div>
        <button data-act="notify-on">Turn on</button><button class="ghost" data-act="notify-later">Not now</button></div>` : ''}
      ${firstSteps()}
      <div class="kpis">
        <a class="kpi" href="#students"><span>Active students</span><b>${active().length}</b><span>${D.batches.filter(b => b.active !== false).length} batches</span></a>
        <a class="kpi" href="#attendance"><span>Checked in today</span><b>${presentToday.length}<small class="muted" style="font-size:20px">/${expected.length}</small></b><span>${todays.length ? todays.map(b => esc(b.name)).join(', ') : 'No class today'}</span></a>
        ${can('videos') ? '' : '<!--'}<a class="kpi" href="#videos"><span>Videos to review</span><b>${c.videos}</b><span>practice clips waiting</span></a>${can('videos') ? '' : '-->'}
        ${can('leads') ? '' : '<!--'}<a class="kpi" href="#leads"><span>New leads</span><b>${c.leads}</b><span>${D.leads.filter(l => l.status === 'trial').length} on trial</span></a>${can('leads') ? '' : '-->'}
        ${can('fees') ? '' : '<!--'}<a class="kpi" href="#fees"><span>Fees due · ${fmtDate(m + '-01', { month: 'short' })}</span><b>${c.fees}</b><span>${money(dueSum)}</span></a>${can('fees') ? '' : '-->'}
      </div>
      <div class="cols">
        <div class="stack">
          ${todays.length ? todays.map(b => {
            const kids = active().filter(st => st.batch_id === b.id);
            const st8 = classState(b);
            return `<div class="card">
              <div class="row spread"><h3 style="margin:0">${esc(b.name)} · ${fmtTime(b.start_time)}</h3>
                <span class="pill ${st8 === 'open' ? 'solid' : ''}">${isHomeDay(b) ? (st8 === 'before' ? 'Home workout today' : '● Home workout') : st8 === 'open' ? '● Live now' : st8 === 'before' ? 'Later today' : 'Finished'}</span></div>
              <div class="checklist" style="margin-top:8px">${kids.map(st => attRow(st, b, t, got)).join('') || '<div class="muted">No students in this batch.</div>'}</div>
              <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
                ${isHomeDay(b) || !can('calls') ? '' : `<button class="small" data-start-class="${b.id}">${D.meetings.some(x => x.kind === 'batch' && x.batch_id === b.id && x.status === 'live') ? 'Join video class' : 'Start video class'}</button>`}
                ${b.meet_url && !isHomeDay(b) ? `<a class="btn ghost small" href="${esc(b.meet_url)}" target="_blank" rel="noopener">Open class link</a>` : ''}
                <a class="btn ghost small" href="${esc('https://wa.me/?text=' + encodeURIComponent(isHomeDay(b)
                  ? `Good morning! Today is a home workout day for ${b.name}. ${b.home_note ? b.home_note.replace(/[.!?]*$/, '.') : ''} When you finish, tap "We did it" in the ${CONFIG.programName} app.`.replace(/\s+/g, ' ')
                  : `Good morning! ${b.name} starts at ${fmtTime(b.start_time)}. Open the ${CONFIG.programName} app and tap "I'm here" to check in.`))}" target="_blank" rel="noopener" title="Opens WhatsApp: pick the batch group">Send reminder on WhatsApp</a>
              </div>
            </div>`;
          }).join('') : `<div class="card"><h3>No class today</h3><div class="muted">${D.batches.length ? `Next classes: ${D.batches.map(b => `${esc(b.name)} (${fmtDays(b.days)})`).join(', ')}.` : noBatch()}</div></div>`}
          <div class="card"><h3>Attendance, last 14 days</h3>
            <div class="bars">${days.map(d => `<div class="${d.exp ? '' : 'zero'}" style="height:${d.exp ? Math.max(3, d.pct) : 2}%" title="${fmtDate(d.date)}: ${d.exp ? d.pct + '%' : 'no class'}"></div>`).join('')}</div>
            <div class="bars-x">${days.map(d => `<span>${Number(d.date.slice(8))}</span>`).join('')}</div>
          </div>
        </div>
        <div class="stack">
          <div class="card"><h3>${vids ? 'Top this month' : 'Most classes this month'}</h3>${top.slice(0, 5).map((r, i) => `
            <div class="row" style="padding:6px 0"><span class="muted" style="width:18px">${i + 1}</span><span class="grow">${esc(r.student.name)}</span>${r.badge ? `<span class="badge-dot" style="background:${r.badge.color}" title="${r.badge.label}"></span>` : ''}<b>${vids ? r.points : r.classes}</b></div>`).join('') || '<div class="muted">No students yet.</div>'}
            <a href="#rewards" class="small muted">All rewards ›</a></div>
          ${missingCard()}
          ${homeDancers()}
          ${can('videos') && can('students') ? danceWeeks() : ''}
          <div class="card feed"><h3>Latest</h3>${feed.map(f => `<div class="item"><span class="grow">${f.html}</span><span class="faint small">${fmtWhen(f.at)}</span></div>`).join('') || '<div class="muted">Nothing yet.</div>'}</div>
        </div>
      </div>`;
  },

  attendance() {
    if (!batchById(UI.attBatch) && D.batches.length) UI.attBatch = D.batches[0].id; // the picked batch was deleted
    const b = batchById(UI.attBatch);
    const kids = active().filter(st => st.batch_id === UI.attBatch);
    const days = daysInMonth(UI.regMonth);
    const t = today();
    const got = presentMap(UI.attDate);
    const present = new Set(D.attendance.filter(a => a.status === 'present').map(a => a.student_id + '|' + a.date));
    let head = '<tr><th></th>', body = '';
    for (let d = 1; d <= days; d++) {
      const date = `${UI.regMonth}-${String(d).padStart(2, '0')}`;
      head += `<th>${DAY_NAMES[new Date(date + 'T00:00:00Z').getUTCDay()][0]}<br>${d}</th>`;
    }
    head += '<th>Total</th></tr>';
    for (const st of kids) {
      let n = 0;
      body += `<tr><td class="name">${esc(st.name)}</td>`;
      for (let d = 1; d <= days; d++) {
        const date = `${UI.regMonth}-${String(d).padStart(2, '0')}`;
        const on = present.has(st.id + '|' + date);
        if (on) n++;
        const classDay = b && runsOn(b, date);
        body += date > t ? `<td class="future ${classDay ? '' : 'off'}"></td>`
          : `<td class="${classDay ? '' : 'off'}"><button class="${on ? 'on' : ''}" data-reg="${st.id}|${date}" title="${esc(st.name)}, ${fmtDate(date)}">${on ? '✓' : ''}</button></td>`;
      }
      body += `<td><b>${n}</b></td></tr>`;
    }
    return `
      <div class="page-head"><h1>Attendance</h1>
        <div class="tools">
          <select data-ui="attBatch">${D.batches.map(x => `<option value="${x.id}" ${x.id === UI.attBatch ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
          <input type="date" data-ui="attDate" value="${UI.attDate}" max="${t}">
        </div></div>
      ${!b ? `<div class="card empty">${noBatch()}</div>` : `
      <div class="card">
        <div class="row spread"><h3 style="margin:0">${fmtDate(UI.attDate, { weekday: 'long', day: 'numeric', month: 'long' })}${runsOn(b, UI.attDate) ? '' : ' <span class="pill warn">No class on this day</span>'}</h3>
          <button class="ghost small" data-act="all-present">Mark all present</button></div>
        <div class="checklist" style="margin-top:8px">${kids.map(st => attRow(st, b, UI.attDate, got)).join('') || '<div class="muted">No active students in this batch.</div>'}</div>
      </div>
      <div class="page-head" style="margin-top:28px"><h2 class="serif" style="font-size:28px">Register</h2>
        <div class="tools"><input type="month" data-ui="regMonth" value="${UI.regMonth}" max="${monthOf(t)}"><button class="ghost small" data-act="att-csv">Download CSV</button></div></div>
      <div class="table-wrap"><table class="register"><thead>${head}</thead><tbody>${body || `<tr><td class="name muted">No students</td></tr>`}</tbody></table></div>
      <p class="small faint">Tap a box to mark or unmark. Striped columns are days without this batch's class.</p>`}`;
  },

  calls() {
    const live = D.meetings.filter(m => m.status === 'live');
    const next = D.meetings.filter(m => m.status === 'scheduled');
    const past = D.meetings.filter(m => m.status === 'ended')
      .sort((a, b) => String(b.live_at || b.starts_at).localeCompare(String(a.live_at || a.starts_at))).slice(0, 20);
    return `
      <div class="page-head"><div><h1>Video calls</h1><div class="muted">Families join from the Dawnce app. No Zoom or Meet needed.${D.role === 'coach' ? ' A recorded class is saved on this computer: to keep it in TeraBox, open TeraBox and drag it in.' : ''}</div></div>
        <div class="tools">${teraBox('Dawnce classes')}<button class="small" data-act="new-call">+ New call</button></div></div>
      <h3 class="section-h">Live now</h3>
      ${live.length ? `<div class="cards">${live.map(m => `<div class="card call-row stack">
        <div class="row spread"><span class="pill live-pill"><i></i>Live${m.live_at ? ` since ${hhmm(m.live_at)}` : ''}</span><span class="muted small">${callKind(m)}</span></div>
        <h3>${esc(m.title)}</h3><div class="muted small">${esc(invitedNames(m))}</div>
        <div class="row wrap"><button class="small" data-join-call="${m.id}">Join</button><button class="danger small" data-end-call="${m.id}">End for everyone</button>
          <button class="ghost small" data-wa-call="${m.id}">Send on WhatsApp</button></div></div>`).join('')}</div>`
        : '<div class="card empty">No call is live. Start one with "+ New call", or with "Start video class" on the dashboard.</div>'}
      <h3 class="section-h">Coming up</h3>
      ${next.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>When</th><th>Call</th><th>Invited</th><th></th></tr></thead><tbody>${next.map(m => `<tr>
        <td><b>${fmtDate(m.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })}</b><div class="small muted">${hhmm(m.starts_at)} · ${m.duration_min} min${Date.parse(m.starts_at) < Date.now() ? ' · <span class="warn-t">time passed</span>' : ''}</div></td>
        <td>${esc(m.title)}<div class="small muted">${callKind(m)}</div></td><td class="small">${esc(invitedNames(m))}</td>
        <td><div class="acts"><button class="small" data-start-call="${m.id}">Start</button><button class="ghost small" data-wa-call="${m.id}">WhatsApp</button>
          <button class="ghost small" data-edit-call="${m.id}">Edit time</button><button class="danger small" data-cancel-call="${m.id}">Cancel</button></div></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="card empty">Nothing scheduled.</div>'}
      <h3 class="section-h">Past</h3>
      ${past.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>When</th><th>Call</th><th>Invited</th><th>Joined</th><th>Length</th></tr></thead><tbody>${past.map(m => {
        const joined = D.invites.filter(i => i.meeting_id === m.id && i.joined_at).map(i => studentById(i.student_id)?.name).filter(Boolean);
        const mins = m.live_at && m.ended_at ? Math.max(1, Math.round((Date.parse(m.ended_at) - Date.parse(m.live_at)) / 60000)) : null;
        return `<tr><td>${fmtWhen(m.live_at || m.starts_at)}</td><td>${esc(m.title)}<div class="small muted">${callKind(m)}</div></td>
          <td class="small">${esc(invitedNames(m))}</td><td class="small">${joined.length ? esc(joined.join(', ')) : '<span class="faint">Nobody</span>'}${recordAnswers(m)}</td>
          <td>${mins ? mins + ' min' : '<span class="faint">Not started</span>'}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<div class="card empty">No calls yet.</div>'}`;
  },

  videos() {
    const list = D.videos.filter(v => UI.vidFilter === 'all' || v.status === UI.vidFilter)
      .sort((a, b) => (UI.vidFilter === 'submitted' ? 1 : -1) * a.created_at.localeCompare(b.created_at));
    const chips = ['Great energy!', 'Sharper locks', 'Watch the timing', 'Bend the knees more', 'Bigger points', 'Smile and enjoy it', 'Super progress!'];
    return `
      <div class="page-head"><div><h1>Practice videos</h1>${window.showDirectoryPicker && D.role === 'coach' ? '<div class="muted">To keep the clips, save them to a folder on this computer. To keep them in TeraBox, open TeraBox and drag them in.</div>' : ''}</div>
        <div class="tools">${teraBox('Dawnce practice videos')}${window.showDirectoryPicker && D.role === 'coach' ? '<button class="small ghost" data-act="save-videos">Save all to a folder</button>' : ''}${[['submitted', 'To review'], ['reviewed', 'Reviewed'], ['all', 'All']].map(([k, l]) => `<button class="small ${UI.vidFilter === k ? '' : 'ghost'}" data-vf="${k}">${l}</button>`).join('')}</div></div>
      ${list.length ? `<div class="vgrid">${list.slice(0, UI.vidShow).map(v => {
        const st = studentById(v.student_id);
        return `<div class="card vcard stack" data-vid="${v.id}">
          <div class="row spread"><div class="who"><div class="avatar">${esc(initials(st?.name))}</div><div><b>${esc(st?.name || 'Unknown')}</b><small>${fmtWhen(v.created_at)} · ${esc(batchById(st?.batch_id)?.name || '')}</small></div></div>
            <span class="pill ${v.status === 'reviewed' ? 'ok' : 'warn'}">${v.status === 'reviewed' ? 'Reviewed' : 'New'}</span></div>
          ${v.task_id ? `<div class="small"><b>${taskLabel(v)}</b></div>` : ''}
          ${v.note ? `<div class="muted small">“${esc(v.note)}”</div>` : ''}
          ${D.profiles.find(p => p.id === st?.parent_id)?.media_ok ? '<div class="small"><b>Parent allows sharing this clip in posts</b></div>' : '<div class="small faint">Private: not for posts</div>'}
          <div class="ph" id="ph-${v.id}">${v.storage_path ? `<button class="small" data-load="${v.id}">▶ Play</button>` : isDemo ? `<button class="small" data-sample="${v.id}">▶ Play sample</button>` : '<span class="small">File cleared after review</span>'}</div>
          <div class="starpick">${[1, 2, 3].map(n => `<button data-star="${n}" class="${(v.stars || 0) >= n ? 'on' : ''}" aria-label="${n} stars">★</button>`).join('')}</div>
          <textarea placeholder="Feedback for ${esc(firstName(st?.name))}" data-fb>${esc(v.feedback || '')}</textarea>
          <div class="chips">${chips.map(c => `<button data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
          <button data-act="save-review">${v.status === 'reviewed' ? 'Update review' : 'Send review'}</button>
          ${D.role === 'coach' ? `<button class="link small" data-del-video="${v.id}">Delete this video</button>` : ''}
        </div>`;
      }).join('')}</div>${list.length > UI.vidShow ? `<div class="center" style="margin-top:14px"><button class="ghost" data-act="more-videos">Show more (${list.length - UI.vidShow} more)</button></div>` : ''}`
        : `<div class="card empty">${UI.vidFilter === 'submitted' ? 'All caught up. No videos waiting.' : 'No videos yet. Families send practice videos from the app.'}</div>`}`;
  },

  students() {
    const m = monthOf(today());
    const list = D.students.filter(st => (!UI.stBatch || st.batch_id === UI.stBatch) && (!UI.stStatus || st.status === UI.stStatus));
    // Worked out once, not per child: hundreds of children and a year of attendance.
    const mAtt = monthAtt(m), mVids = monthVideos(m), attBy = {}, feeBy = {};
    for (const a of D.attendance) (attBy[a.student_id] ||= []).push(a);
    for (const f of D.fees) if (f.month === m && !feeBy[f.student_id]) feeBy[f.student_id] = f;
    const fees = can('fees'); // a trainer does not see fees (supabase/roles.sql)
    const cols = fees ? 7 : 6;
    return `
      <div class="page-head"><h1>Students</h1>
        <div class="tools">
          <input type="search" placeholder="Search" data-ui="q" value="${esc(UI.q)}">
          <select data-ui="stBatch"><option value="">All batches</option>${D.batches.map(b => `<option value="${b.id}" ${b.id === UI.stBatch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
          <select data-ui="stStatus">${[['active', 'Active'], ['paused', 'Paused'], ['left', 'Left'], ['', 'Everyone']].map(([v, l]) => `<option value="${v}" ${v === UI.stStatus ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${D.role === 'trainer' ? '' : '<button class="small" data-act="add-student">+ Add student</button>'}
        </div></div>
      <div class="table-wrap"><table class="t">
        <thead><tr><th>Student</th><th>Batch</th><th>Parent</th><th>This month</th><th>Streak</th>${fees ? '<th>Fee</th>' : ''}<th></th></tr></thead>
        <tbody>${list.map(st => {
          const p = parentById(st.parent_id);
          const b = batchById(st.batch_id);
          const ms = monthStats(st.id, m, mAtt, mVids, D.settings);
          const fee = feeBy[st.id];
          return `<tr data-row="${findText(st.name, p?.full_name, p?.phone, digits(p?.phone))}">
            <td><div class="who"><div class="avatar">${esc(initials(st.name))}</div><div><b>${esc(st.name)}</b><small>${st.age ? st.age + ' yrs · ' : ''}since ${fmtDate(st.joined_on, { month: 'short', year: 'numeric' })}</small></div></div></td>
            <td>${b ? esc(b.name) : '<span class="pill warn">None</span>'}${st.status !== 'active' ? ` <span class="pill">${esc(st.status)}</span>` : ''}</td>
            <td>${p ? `${esc(p.full_name)}<div class="small"><a class="muted" href="${esc(waLink(p.phone))}" target="_blank" rel="noopener">${esc(p.phone || p.email)}</a></div>` : '<span class="pill warn">No account yet</span>'}</td>
            <td>${ms.classes} classes · ${ms.videos} videos${ms.badge ? ` <span class="badge-dot" style="background:${ms.badge.color}" title="${ms.badge.label}"></span>` : ''}</td>
            <td>${streak(st.id, b, attBy[st.id] || [])}</td>
            ${fees ? `<td>${fee ? `<span class="pill ${PILL[feeState(fee)]}">${FEE_LABEL[feeState(fee)]}</span>` : '<span class="faint">-</span>'}</td>` : ''}
            <td><div class="acts">${D.role === 'trainer' ? '' : `<button class="ghost small" data-edit-student="${st.id}">Edit</button>`}</div></td></tr>`;
        }).join('')}${list.length ? `<tr data-none hidden><td colspan="${cols}" class="empty">No students match.</td></tr>`
          : `<tr><td colspan="${cols}" class="empty">${D.students.length ? 'No students match.' : noStudents()}</td></tr>`}</tbody></table></div>`;
  },

  families() {
    const list = parents().map(p => ({ p, kids: D.students.filter(st => st.parent_id === p.id) }))
      .sort((a, b) => (a.kids.length ? 1 : 0) - (b.kids.length ? 1 : 0) || (a.p.full_name || '').localeCompare(b.p.full_name || ''));
    return `
      <div class="page-head"><div><h1>Families</h1><div class="muted">Parents who created an account in the Dawnce app. Add their child to link them.</div></div></div>
      <div class="table-wrap"><table class="t">
        <thead><tr><th>Parent</th><th>Contact</th><th>Children</th><th>Joined</th><th></th></tr></thead>
        <tbody>${list.map(({ p, kids }) => `<tr>
          <td><div class="who"><div class="avatar">${esc(initials(p.full_name))}</div><b>${esc(p.full_name || '(no name)')}</b></div></td>
          <td>${esc(p.email)}<div class="small"><a class="muted" href="${esc(waLink(p.phone))}" target="_blank" rel="noopener">${esc(p.phone || '')}</a></div></td>
          <td>${kids.length ? kids.map(k => esc(k.name)).join(', ') : '<span class="pill warn">Waiting: add child</span>'}</td>
          <td>${fmtDate(p.created_at)}<div class="small ${p.consent_at ? 'muted' : 'faint'}">${p.consent_at ? 'Agreed to video review' : 'No consent recorded'}${p.media_ok ? ' · clips OK for posts' : ''}</div></td>
          <td><div class="acts"><button class="small ${kids.length ? 'ghost' : ''}" data-add-child="${p.id}">+ Add child</button></div></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No parent accounts yet. Share the app link with parents.</td></tr>'}</tbody></table></div>`;
  },

  batches() {
    return `
      <div class="page-head"><h1>Batches</h1><div class="tools"><button class="small" data-act="add-batch">+ Add batch</button></div></div>
      <div class="cards">${D.batches.map(b => {
        const n = active().filter(st => st.batch_id === b.id).length;
        return `<div class="card batch-card stack">
          <div class="row spread"><h3>${esc(b.name)}</h3><span class="pill ${b.active === false ? '' : 'ok'}">${b.active === false ? 'Stopped' : 'Running'}</span></div>
          <div class="muted">${esc(b.level || '')}</div>
          <div><b>${fmtDays(b.days)}</b><div class="muted">${fmtTime(b.start_time)} · ${b.duration_min} min · ${b.mode === 'online' ? 'Online' : esc(b.location || 'In studio')}</div>
            ${b.home_days?.length ? `<div class="small muted">Home workout: ${b.home_days.map(d => DAY_NAMES[d]).join(', ')}</div>` : ''}</div>
          <div class="row spread"><span>${b.capacity ? `${n} of ${b.capacity} seats${n >= b.capacity ? ' · <span class="pill warn small">Full</span>' : ''}` : `${n} student${n === 1 ? '' : 's'}`}</span><button class="ghost small" data-edit-batch="${b.id}">Edit</button></div>
        </div>`;
      }).join('') || '<div class="card empty">No batches yet. Add your first class with "+ Add batch": days, time and the class link.</div>'}</div>`;
  },

  // The month's tasks in order, and where each child is (lib/tasks.js has the rules).
  tasks() {
    const m = UI.taskMonth, b = UI.taskBatch = D.batches.some(x => x.id === UI.taskBatch) ? UI.taskBatch : D.role === 'trainer' ? D.batches[0]?.id || '' : '';
    const list = tasksFor(D.tasks, b, m), goal = Number(D.settings.tasks_goal) || 8;
    const mine = x => D.role === 'coach' || !!x.batch_id; // a trainer changes the tasks of their own batches only
    const move = list.every(mine) && list.length > 1;
    const kids = active().filter(st => !b || st.batch_id === b);
    const past = m < monthOf(today());
    return `
      <div class="page-head"><div><h1>Monthly tasks</h1><div class="muted">The children do them in this order. Sending a video for one opens the next. ${goal} done opens the month's lock${D.settings.points_tasks ? ` and gives ${D.settings.points_tasks} points` : ''}${D.settings.tasks_prize ? `, and the prize: ${esc(D.settings.tasks_prize)}` : ''}.${D.role === 'coach' ? ' Change this in <a href="#settings">Settings</a>.' : ''}</div></div>
        <div class="tools"><select data-ui="taskBatch" aria-label="Batch">${D.role === 'trainer' ? '' : '<option value="">Tasks for every batch</option>'}${D.batches.map(x => `<option value="${x.id}" ${x.id === b ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
          <input type="month" data-ui="taskMonth" value="${m}" aria-label="Month"><button class="small" data-act="add-task" ${past ? 'disabled title="This month is over"' : ''}>+ Add task</button></div></div>
      <div class="card stack">
        <div class="row spread"><h3>${fmtMonth(m)}</h3><span class="pill ${list.length >= goal ? 'ok' : 'warn'}">${list.length} of ${goal} tasks ready</span></div>
        ${m > monthOf(today()) ? '<div class="small muted">Families see these from the 1st of that month.</div>' : ''}
        ${list.length ? `<div class="task-list">${list.map((x, i) => `<div class="task-row" data-task-row="${x.id}"><span class="task-n">${i + 1}</span>
          <div class="grow"><b>${esc(x.title)}</b>${b && !x.batch_id ? ' <span class="pill">Every batch</span>' : ''}${x.note ? `<div class="muted small">${esc(x.note)}</div>` : ''}
            <div class="small">${x.storage_path ? `<button class="link small" data-tplay="${x.id}">▶ Play the clip</button>` : x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(hostOf(x.link))}</a>` : '<span class="faint">No clip yet</span>'}</div></div>
          <div class="acts">${move ? `<button class="ghost small" data-task-up="${x.id}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button class="ghost small" data-task-down="${x.id}" aria-label="Move down" ${i < list.length - 1 ? '' : 'disabled'}>↓</button>` : ''}${mine(x) ? `<button class="ghost small" data-edit-task="${x.id}">Edit</button>` : ''}</div></div>`).join('')}</div>`
        : '<div class="empty">No tasks for this month yet. Add the first one: a short clip where you explain it or dance it.</div>'}
      </div>
      <h2 style="margin-top:22px">Where the children are</h2>
      <div class="table-wrap"><table class="t"><thead><tr><th>Student</th><th>Done</th><th>Now on</th><th>Last sent</th></tr></thead><tbody>${kids.map(st => {
        const x = taskState(st, D, m), last = D.videos.filter(v => v.student_id === st.id && v.task_id && monthOf(istDate(v.created_at)) === m).map(v => v.created_at).sort().pop();
        return `<tr><td><b>${esc(st.name)}</b><div class="small muted">${esc(batchById(st.batch_id)?.name || 'No batch')}</div></td>
          <td><span class="tdots" role="img" aria-label="${x.done} of ${goal}">${Array.from({ length: Math.max(goal, x.done) }, (_, i) => `<i class="${i < x.done ? 'on' : ''}"></i>`).join('')}</span> <b>${x.done}</b> of ${goal}${x.full ? ' <span class="pill ok">Lock open</span>' : ''}</td>
          <td>${x.open ? `${x.open.n}. ${esc(x.open.task.title)}` : `<span class="faint">${x.any ? 'All done so far' : 'No tasks'}</span>`}</td><td>${last ? fmtWhen(last) : '<span class="faint">-</span>'}</td></tr>`;
      }).join('') || `<tr><td colspan="4" class="empty">${D.students.length ? 'No active students in this batch.' : noStudents()}</td></tr>`}</tbody></table></div>`;
  },

  lessons() {
    const list = [...(D.lessons || [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
    return `
      <div class="page-head"><div><h1>Lessons</h1><div class="muted">Clips families learn from, in the app's Practice tab under "Learn". Upload a video, or paste a YouTube, TeraBox, Instagram or Google Drive link to save space.</div></div>
        <div class="tools"><button class="small" data-act="add-lesson">+ Add lesson</button></div></div>
      ${list.length ? `<div class="vgrid">${list.map(l => `<div class="card vcard lcard stack" data-lesson="${l.id}">
          <div class="row spread"><b>${esc(l.title)}</b><span class="pill">${l.batch_id ? esc(batchById(l.batch_id)?.name || 'Batch') : 'All batches'}</span></div>
          <div class="small faint">${fmtWhen(l.created_at)}</div>
          ${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}
          ${l.storage_path ? `<div class="ph" id="lph-${l.id}"><button class="small" data-lplay="${l.id}">▶ Play</button></div>`
            : `<a class="btn ghost small" href="${esc(l.link)}" target="_blank" rel="noopener">Open link: ${esc(hostOf(l.link))}</a>`}
          <div class="row"><span class="grow"></span><button class="ghost small" data-edit-lesson="${l.id}">Edit</button></div>
        </div>`).join('')}</div>` : '<div class="card empty">No lessons yet. Add the first clip: the routine of the week, a step broken down, a warm-up.</div>'}`;
  },

  leads() {
    const STAT = [['new', 'New'], ['called', 'Called'], ['trial', 'Trial booked'], ['attended', 'Trial attended'], ['joined', 'Joined'], ['lost', 'Not now']];
    const list = D.leads.filter(l => UI.leadFilter === 'all' || (UI.leadFilter === 'open' ? !['joined', 'lost'].includes(l.status) : l.status === UI.leadFilter));
    // Same WhatsApp number as another lead or a parent account: flag it, so one family is not called twice.
    const key = p => String(p || '').replace(/\D/g, '').slice(-10);
    const seen = {};
    for (const l of D.leads) if (key(l.phone).length === 10) (seen[key(l.phone)] ||= []).push(l);
    const parentByPhone = Object.fromEntries(D.profiles.filter(p => p.role !== 'coach' && key(p.phone).length === 10).map(p => [key(p.phone), p]));
    const dupNote = l => {
      const k = key(l.phone); if (k.length !== 10) return '';
      if (parentByPhone[k]) return `<span class="pill warn small" title="Same number as a parent account">Parent: ${esc(parentByPhone[k].full_name || 'account')}</span>`;
      const others = (seen[k] || []).filter(x => x.id !== l.id);
      return others.length ? `<span class="pill warn small" title="Same number as ${others.length} other lead${others.length === 1 ? '' : 's'}">Asked ${others.length + 1}×</span>` : '';
    };
    return `
      <div class="page-head"><div><h1>Leads</h1><div class="muted">From the sign-up form at <a href="../enroll/" target="_blank">/enroll</a>, or added by hand.</div></div>
        <div class="tools">
          <select data-ui="leadFilter">${[['open', 'Open'], ...STAT, ['all', 'All']].map(([v, l]) => `<option value="${v}" ${v === UI.leadFilter ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button class="small" data-act="add-lead">+ Add lead</button></div></div>
      ${leadFunnel()}
      <div class="table-wrap"><table class="t leads-t">
        <thead><tr><th>Parent</th><th>Child</th><th>Batch wanted</th><th>Source</th><th>Status</th><th>Notes</th><th></th></tr></thead>
        <tbody>${list.map(l => `<tr data-lead="${l.id}">
          <td><b>${esc(l.name)}</b> ${dupNote(l)}<div class="small">${l.phone ? `<a class="muted" href="${esc(waLink(l.phone, `Hi ${firstName(l.name)}, this is Coach Tamizh from ${CONFIG.programName}. Thanks for your interest!`))}" target="_blank" rel="noopener">WhatsApp ${esc(l.phone)}</a> · <a class="muted" href="tel:${esc(l.phone)}">Call</a>` : esc(l.email || '')}</div>
            <div class="small faint">${fmtWhen(l.created_at)}</div></td>
          <td>${l.for_self ? '<span class="pill info small">Adult, for themself</span>' : esc(l.child_name || '')}${l.child_age ? `<div class="small muted">${l.child_age} yrs</div>` : ''}${l.age_group ? `<div class="small muted">${esc(l.age_group)}</div>` : ''}</td>
          <td>${esc(batchById(l.preferred_batch)?.name || l.preferred_batch || '')}</td>
          <td>${esc(l.source || '')}${l.message ? `<div class="small muted">“${esc(l.message)}”</div>` : ''}</td>
          <td><select data-lead-status>${STAT.map(([v, t]) => `<option value="${v}" ${l.status === v ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
          <td><input data-lead-notes value="${esc(l.notes || '')}" placeholder="Add a note"></td>
          <td><div class="acts">${l.status !== 'joined' ? `<button class="small" data-convert="${l.id}">Add as student</button>` : ''}<button class="ghost small" data-del-lead="${l.id}" title="Delete this lead">Delete</button></div></td></tr>`).join('')
          || `<tr><td colspan="7" class="empty">${D.leads.length ? 'No leads here.' : `No leads yet. Share the trial form: <a href="../enroll/" target="_blank" rel="noopener">${esc(new URL('../enroll/', location.href).href)}</a>`}</td></tr>`}</tbody></table></div>`;
  },

  fees() {
    const m = UI.feeMonth;
    const feeBy = {};
    for (const f of D.fees) if (f.month === m && !feeBy[f.student_id]) feeBy[f.student_id] = f;
    const rows = D.students.filter(st => st.status !== 'left').map(st => ({ st, fee: feeBy[st.id] }));
    const by = k => rows.filter(r => r.fee && feeState(r.fee) === k);
    const sum = list => money(list.reduce((n, r) => n + Number(r.fee.amount), 0));
    const missing = rows.filter(r => !r.fee && r.st.status === 'active');
    const claims = D.fees.filter(f => feeState(f) === 'claimed').sort((a, b) => a.claimed_at.localeCompare(b.claimed_at));
    const st8 = D.settings;
    const how = st8.razorpay_key_id ? 'Online payment (Razorpay) is on.' : st8.upi_id ? `Parents pay by UPI to ${esc(st8.upi_id)} and tell you; confirm below.` : `Online payment is off: parents pay you as usual. ${D.role === 'coach' ? 'Turn it on in Settings.' : 'The head coach can turn it on in Settings.'}`;
    return `
      <div class="page-head"><div><h1>Fees</h1><div class="muted small">${how} Fees are made on the 1st${st8.fee_auto ? '' : ' (off: use the button)'}, due on the ${ordinal(st8.fee_due_day || 5)}. Parents get reminders by push.</div></div>
        <div class="tools"><input type="search" placeholder="Find a child or parent" data-ui="feeQ" value="${esc(UI.feeQ)}"><input type="month" data-ui="feeMonth" value="${m}">
        ${missing.length ? `<button class="small" data-act="make-fees">Add ${fmtDate(m + '-01', { month: 'short' })} fees for ${missing.length} student${missing.length === 1 ? '' : 's'}</button>` : ''}
        <button class="ghost small" data-act="fees-csv">Export CSV</button></div></div>
      ${claims.length ? `<div class="card claims" style="margin-bottom:16px"><h3>Parents say they paid (${claims.length})</h3>
        <div class="muted small" style="margin-bottom:8px">Check your UPI app or bank, then confirm. The family gets a receipt by push.</div>
        ${claims.map(f => { const st = studentById(f.student_id); return `<div class="item"><span class="grow"><b>${esc(st?.name || '?')}</b> · ${fmtMonth(f.month)} · <b>${money(f.amount)}</b>
          <div class="small muted">${esc(parentById(st?.parent_id)?.full_name || '')} · said paid ${fmtWhen(f.claimed_at)}${f.claim_ref ? ` · ref <span class="mono">${esc(f.claim_ref)}</span>` : ''}</div></span>
          <button class="small" data-confirm-fee="${f.id}">Confirm paid</button><button class="ghost small" data-reject-fee="${f.id}">Not received</button></div>`; }).join('')}</div>` : ''}
      <div class="kpis">
        <div class="kpi"><span>Collected</span><b>${sum(by('paid'))}</b><span>${by('paid').length} paid</span></div>
        <div class="kpi"><span>Due</span><b>${sum(by('due'))}</b><span>${by('due').length} not yet due</span></div>
        <div class="kpi"><span>Overdue</span><b>${sum(by('overdue'))}</b><span>${by('overdue').length} late</span></div>
        <div class="kpi"><span>To confirm</span><b>${sum(by('claimed'))}</b><span>${by('claimed').length} said paid</span></div>
      </div>
      <div class="table-wrap"><table class="t">
        <thead><tr><th>Student</th><th>Parent</th><th>Amount</th><th>Status</th><th>Paid</th><th></th></tr></thead>
        <tbody>${rows.map(({ st, fee }) => {
          const p = parentById(st.parent_id);
          const k = fee ? feeState(fee) : '';
          const remind = (k === 'due' || k === 'overdue') && p?.phone ? waLink(p.phone, `Hi ${firstName(p.full_name)}, a gentle reminder: ${st.name}'s ${CONFIG.programName} fee for ${fmtMonth(m)} (${money(fee.amount)}) is due${fee.due_on ? ` on ${fmtDate(fee.due_on)}` : ''}. You can pay in the app under Me > Fees. Thank you!`) : '';
          return `<tr data-row="${findText(st.name, p?.full_name, digits(p?.phone))}"><td><b>${esc(st.name)}</b></td><td>${esc(p?.full_name || '-')}</td>
            <td>${fee ? money(fee.amount) : '<span class="faint">-</span>'}</td>
            <td>${fee ? `<span class="pill ${PILL[k]}">${FEE_LABEL[k]}</span>${fee.due_on && (k === 'due' || k === 'overdue') ? `<div class="small faint">by ${fmtDate(fee.due_on)}</div>` : ''}` : '<span class="faint">Not added</span>'}</td>
            <td>${fee?.paid_on ? fmtDate(fee.paid_on) + (fee.method ? ` · ${esc(fee.method)}` : '') + (fee.receipt_no ? `<div class="small faint mono">${esc(fee.receipt_no)}</div>` : '') : ''}</td>
            <td><div class="acts">${remind ? `<a class="btn ghost small" href="${esc(remind)}" target="_blank" rel="noopener">Remind</a>` : ''}
              ${fee?.status === 'paid' ? `<button class="ghost small" data-fee-receipt="${fee.id}">Receipt</button>` : ''}
              ${fee ? `<button class="small ${fee.status === 'due' ? '' : 'ghost'}" data-fee="${fee.id}">${fee.status === 'due' ? 'Mark paid' : 'Edit'}</button>` : `<button class="ghost small" data-newfee="${st.id}">Add fee</button>`}</div></td></tr>`;
        }).join('')}${rows.length ? '<tr data-none hidden><td colspan="6" class="empty">No one matches.</td></tr>'
          : `<tr><td colspan="6" class="empty">${noStudents()} Then add the month's fees here.</td></tr>`}</tbody></table></div>
      ${feeReport()}`;
  },

  rewards() {
    const m = UI.rewMonth;
    const s8 = D.settings;
    const vids = can('videos'); // the front desk does not see practice videos (supabase/roles.sql)
    const mAtt = monthAtt(m), mVids = vids ? monthVideos(m) : [];
    return `
      <div class="page-head"><div><h1>Rewards</h1><div class="muted">${vids ? `Badges by practice videos in a month: Silver ${s8.badge_silver}, Gold ${s8.badge_gold}, Platinum ${s8.badge_platinum}.${D.role === 'coach' ? ' Change these in Settings.' : ''}`
        : 'Classes attended in the month, per batch. Practice videos, stars, points and badges show only to the coaches.'}</div></div>
        <div class="tools"><input type="month" data-ui="rewMonth" value="${m}" max="${monthOf(today())}"></div></div>
      ${D.batches.length ? '' : `<div class="card empty">${noBatch()}</div>`}
      ${D.batches.map(b => {
        const rows = leaderboard(D.students.filter(st => st.batch_id === b.id), m, mAtt, mVids, s8);
        if (!vids) rows.sort((x, y) => y.classes - x.classes || x.student.name.localeCompare(y.student.name));
        return `<div class="card" style="margin-bottom:14px"><h3>${esc(b.name)}</h3>
          <div class="scroll-x"><table class="t"><thead><tr><th>#</th><th>Student</th><th>Classes</th>${vids ? '<th>Videos</th><th>Stars</th><th>Points</th><th>Badge</th>' : ''}</tr></thead><tbody>
          ${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.student.name)}</b></td><td>${r.classes}</td>${vids ? `<td>${r.videos}</td><td>${r.stars}</td><td><b>${r.points}</b></td>
            <td>${r.badge ? `<span class="pill"><span class="badge-dot" style="background:${r.badge.color}"></span>${r.badge.label}</span>` : '<span class="faint">-</span>'}</td>` : ''}</tr>`).join('') || `<tr><td colspan="${vids ? 7 : 3}" class="muted">No students.</td></tr>`}
          </tbody></table></div></div>`;
      }).join('')}`;
  },

  announcements() {
    // A trainer sees the posts for everyone and for their own batches, and may delete only
    // their batches' posts (supabase/roles.sql).
    const trainer = D.role === 'trainer';
    const list = D.announcements.filter(a => !trainer || !a.batch_id || batchById(a.batch_id));
    return `
      <div class="page-head"><div><h1>Announcements</h1><div class="muted">Shown on the Today screen of the app.</div></div></div>
      <div class="cols">
        <div class="stack">${list.map(a => `<div class="card">
          <div class="row spread"><span class="muted small">${fmtWhen(a.created_at)} · ${a.batch_id ? esc(batchById(a.batch_id)?.name || '') : 'Everyone'}</span>
            ${!trainer || a.batch_id ? `<button class="danger small" data-del-ann="${a.id}">Delete</button>` : ''}</div>
          <h3 style="margin:6px 0">${esc(a.title)}</h3><p class="pre" style="white-space:pre-wrap;margin:0">${esc(a.body)}</p></div>`).join('') || '<div class="card empty">Nothing posted yet.</div>'}</div>
        ${trainer && !D.batches.length ? `<div class="card"><h3>New announcement</h3><div class="muted">${noBatch()}</div></div>` : `<form class="card stack" id="ann-form"><h3>New announcement</h3>
          <div><label>Title</label><input name="title" required maxlength="80"></div>
          <div><label>Message</label><textarea name="body" required></textarea></div>
          <div><label>Who sees it</label><select name="batch_id">${D.role === 'trainer' ? '' : '<option value="">Everyone</option>'}${D.batches.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
          <button type="submit">Post</button></form>`}
      </div>`;
  },

  settings() {
    const x = D.settings;
    const num = (name, label, hint = '') => `<div><label>${label}</label><input type="number" min="0" name="${name}" data-num value="${esc(x[name])}">${hint ? `<div class="small faint">${hint}</div>` : ''}</div>`;
    return `
      <div class="page-head"><h1>Settings</h1></div>
      ${teamCard()}
      <form class="card stack" id="settings-form" style="max-width:640px">
        <div><label>Coach WhatsApp number</label><input name="coach_whatsapp" type="tel" value="${esc(x.coach_whatsapp)}" placeholder="10-digit number">
          <div class="small faint">Parents see a "Message the coach" button with this number.</div></div>
        <h3 style="margin-top:20px">Fees</h3>
        ${num('fee_monthly', 'Default monthly fee (₹)', 'A batch or a child can have its own fee (Batches, Students).')}
        <div class="grid2">${num('fee_due_day', 'Due on day of the month', '1 to 28. Reminders go out on the day fees are made, on the due day, then 3 and 7 days late.')}
          <div><label class="tick" style="margin-top:26px"><input type="checkbox" name="fee_auto" ${x.fee_auto !== false ? 'checked' : ''}> <span>Make each month's fees on the 1st by themselves</span></label></div></div>
        <div class="grid2"><div><label>Your UPI ID (for direct UPI payment)</label><input name="upi_id" value="${esc(x.upi_id || '')}" placeholder="name@okhdfcbank" pattern="^$|^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.]{2,}$">
          <div class="small faint">Parents tap "Pay with a UPI app" and GPay, PhonePe or Paytm opens with the amount filled in. A business UPI ID (GPay for Business, PhonePe Business) works best.</div></div>
          <div><label>Name on the UPI account</label><input name="upi_name" value="${esc(x.upi_name || '')}" maxlength="60"></div></div>
        <div class="grid2"><div><label>Name on receipts</label><input name="studio_name" value="${esc(x.studio_name || '')}" maxlength="60"></div>
          <div><label>Receipt number start</label><input name="receipt_prefix" value="${esc(x.receipt_prefix || 'DAW')}" maxlength="8" pattern="[A-Za-z0-9]{1,8}"></div></div>
        <div><label>Address on receipts (optional)</label><input name="studio_address" value="${esc(x.studio_address || '')}" maxlength="140"></div>
        <h3 style="margin-top:20px">Badges (practice videos in a month)</h3>
        <div class="grid2">${num('badge_silver', 'Silver')}${num('badge_gold', 'Gold')}</div>
        ${num('badge_platinum', 'Platinum')}
        <h3 style="margin-top:20px">Monthly tasks</h3>
        <div class="grid2">${num('tasks_goal', 'Tasks a month', 'This many tasks done opens the month\'s lock. 1 to 31.')}${num('points_tasks', 'Extra points for doing them all')}</div>
        <div><label>Prize for doing them all (optional)</label><input name="tasks_prize" value="${esc(x.tasks_prize || '')}" maxlength="120" placeholder="A Locker Tamizh sticker">
          <div class="small faint">Families see it next to the lock. You give it yourself.</div></div>
        <h3 style="margin-top:20px">Points</h3>
        <div class="grid2">${num('points_attendance', 'Per class attended')}${num('points_video', 'Per practice video')}</div>
        ${num('points_star', 'Per star from coach')}
        <h3 style="margin-top:20px">Check-in</h3>
        ${num('checkin_open_min', 'Check-in opens this many minutes before class', 'Families with the Android app get a reminder on their phone at that moment, and 5 minutes before a video call.')}
        <h3 style="margin-top:20px">Video storage</h3>
        ${num('video_keep_days', 'Delete the file of a reviewed video after (days)')}
        <div class="muted small" style="margin-top:-6px">Stars and feedback are kept. <span id="usage">Checking space…</span></div>
        <button type="submit">Save settings</button>
      </form>
      <div class="card stack" style="max-width:640px;margin-top:14px">
        <h3>Notifications on this device</h3>
        <div class="small muted">A notification on this laptop or phone for a new trial request, a parent's "I've paid", an online payment and a new practice video, even with the portal closed. Turn it on in each browser you use.</div>
        <div id="notify-status" class="row" style="align-items:center;gap:10px"><span class="muted small">Checking…</span></div>
      </div>
      <form class="card stack" id="pay-keys-form" style="max-width:640px;margin-top:14px">
        <h3>Online payment (Razorpay)</h3>
        <div class="small muted">Parents pay by UPI, card or netbanking inside the app, and the fee turns Paid by itself with a receipt. Razorpay charges a small fee on each payment.
          <ol class="small" style="margin:8px 0 0 18px;padding:0">
            <li>Sign up at razorpay.com with the studio's phone, and finish KYC (PAN and bank account) to take real money.</li>
            <li>Razorpay Dashboard &gt; Account &amp; Settings &gt; API Keys: generate keys and paste both below.</li>
            <li>Dashboard &gt; Webhooks &gt; Add: URL <b class="mono" style="word-break:break-all">${esc((s.functionsUrl || '') + 'pay?webhook=1')}</b>, events <i>payment.captured</i>, <i>order.paid</i>, <i>payment.failed</i>, and a secret of your choice; paste the same secret below.</li>
          </ol></div>
        <div id="pay-status" class="small muted">Checking…</div>
        <div><label>Key ID</label><input name="key_id" value="${esc(x.razorpay_key_id || '')}" placeholder="rzp_live_… or rzp_test_…" pattern="^$|^rzp_(live|test)_[A-Za-z0-9]{8,}$"></div>
        <div class="grid2"><div><label>Key secret</label><input name="key_secret" type="password" autocomplete="off" placeholder="leave empty to keep"></div>
          <div><label>Webhook secret</label><input name="webhook_secret" type="password" autocomplete="off" placeholder="leave empty to keep"></div></div>
        <div class="small faint">The secrets are stored on the server and can never be read back, not even here.</div>
        <div class="row"><button type="button" class="ghost danger" data-act="pay-off">Turn off online payment</button><span class="grow"></span><button type="submit">Save payment keys</button></div>
      </form>
      <div class="card" style="max-width:640px;margin-top:14px"><h3>Links to share</h3>
        <div class="stack small">
          <div>Parent app: <a href="../app/" target="_blank">${esc(new URL('../app/', location.href).href)}</a></div>
          <div>Sign-up form: <a href="../enroll/" target="_blank">${esc(new URL('../enroll/', location.href).href)}</a></div>
        </div></div>
      ${isDemo ? `<div class="card" style="max-width:640px;margin-top:14px"><h3>Demo data</h3><p class="muted">Everything is stored in this browser only.</p><button class="danger" data-act="demo-reset">Reset demo data</button></div>` : ''}`;
  },
};

// Settings page: how full the video storage is (free plan: 1 GB; Pro: 100 GB).
// Settings page: which Razorpay keys are saved (never their values).
// How leads move on, in a period: asked -> called -> trial booked -> attended -> joined,
// by source, and how many students who joined 3+ months ago still dance.
const LEAD_RANK = { new: 0, called: 1, trial: 2, attended: 3, joined: 4 };
function leadFunnel() {
  const days = Number(UI.funnelDays || 90);
  const since = days ? addDays(today(), -days) : '';
  const ls = D.leads.filter(l => !since || String(l.created_at).slice(0, 10) >= since);
  const reached = r => ls.filter(l => (LEAD_RANK[l.status] ?? -1) >= r).length;
  const steps = [['Asked', ls.length], ['Called', reached(1)], ['Trial booked', reached(2)], ['Trial attended', reached(3)], ['Joined', reached(4)]];
  const pct = n => ls.length ? Math.round((n / ls.length) * 100) + '%' : '';
  const src = {};
  for (const l of ls) { const k = l.source || 'Not known'; (src[k] ||= [0, 0]); src[k][0]++; if (l.status === 'joined') src[k][1]++; }
  const old = D.students.filter(st => st.joined_on && st.joined_on <= addDays(today(), -90));
  const stay = old.filter(st => st.status === 'active').length;
  return `<div class="card funnel" style="margin-bottom:16px">
    <div class="row spread"><h3>How leads move on</h3>
      <select data-ui="funnelDays" style="width:auto">${[['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months'], ['0', 'All time']].map(([v, t]) => `<option value="${v}" ${String(days) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="kpis" style="margin-top:10px">${steps.map(([t, n], i) => `<div class="kpi"><span>${t}</span><b>${n}</b><span>${i ? pct(n) : 'trial requests'}</span></div>`).join('')}</div>
    <div class="small muted" style="margin-top:8px">${Object.entries(src).sort((a, b) => b[1][0] - a[1][0]).map(([k, [n, j]]) => `${esc(k)}: ${n} asked, ${j} joined`).join(' · ') || 'No leads in this period.'}</div>
    <div class="small muted">Still dancing 3 months after joining: <b>${old.length ? `${stay} of ${old.length} (${Math.round((stay / old.length) * 100)}%)` : 'nobody has been here 3 months yet'}</b>. "Not now" leads count only as asked.</div>
  </div>`;
}

// "Task 3: Toe tap" on a practice video.
function taskLabel(v) {
  const x = D.tasks.find(y => y.id === v.task_id), st = studentById(v.student_id);
  return x ? `Task ${tasksFor(D.tasks, st?.batch_id, x.month).indexOf(x) + 1 || ''}: ${esc(x.title)}` : 'A monthly task (deleted)';
}

// Up or down in the order the children see. Only the places that change are saved.
async function moveTask(id, by) {
  const list = tasksFor(D.tasks, UI.taskBatch, UI.taskMonth), i = list.findIndex(x => x.id === id), j = i + by;
  if (i < 0 || !list[j]) return;
  [list[i], list[j]] = [list[j], list[i]];
  try { for (const [k, x] of list.entries()) if (x.pos !== k + 1) Object.assign(x, await s.update('tasks', x.id, { pos: k + 1 })); } catch (err) { toast('Could not move it: ' + err.message); }
  render();
}

// Add or edit a lesson or a monthly task: a video file (uploaded to the "lessons" bucket) or a link.
function lessonForm(l = {}, task = false) {
  const editing = !!l.id, table = task ? 'tasks' : 'lessons', word = task ? 'task' : 'lesson';
  if (task && !editing) l = { batch_id: UI.taskBatch };
  if (!editing && D.role === 'trainer' && !D.batches.length) return toast('No batch yet: the head coach gives you your batches in Settings, Team.');
  let uploaded = null; // [file, path]: a retry after a failed save does not upload the video again
  const m = modal(`<form class="stack" id="lf">
      <h2>${editing ? 'Edit ' + word : task ? `Add task ${tasksFor(D.tasks, UI.taskBatch, UI.taskMonth).length + 1} for ${fmtMonth(UI.taskMonth)}` : 'Add a lesson'}</h2>
      <div><label>Title</label><input name="title" required maxlength="120" value="${esc(l.title || '')}" placeholder="${task ? 'Toe tap, 8 counts' : 'Week 3 routine, slow'}"></div>
      <div><label>For</label><select name="batch_id">${D.role === 'trainer' ? '' : '<option value="">All batches</option>'}${D.batches.map(b => `<option value="${b.id}" ${l.batch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>
      <div><label>Note (optional)</label><textarea name="note" maxlength="1000" placeholder="What to watch for">${esc(l.note || '')}</textarea></div>
      ${editing && !task ? (l.storage_path ? '<div class="small muted">Video uploaded. To change it, delete this lesson and add a new one.</div>' : `<div><label>Link</label><input name="link" type="url" value="${esc(l.link || '')}"></div>`)
        : `${editing && l.storage_path ? '<div class="small muted">A clip is uploaded. Choose a new one only to change it.</div>' : ''}<div><label>Video file (up to ${CONFIG.maxVideoMB} MB)</label><input name="file" type="file" accept="video/*"></div>
      <div class="small muted center">or</div>
      <div><label>Link (YouTube, Instagram, Google Drive)</label><input name="link" type="url" value="${esc(l.link || '')}" placeholder="https://youtu.be/…"></div>`}
      <div class="bar" hidden><i style="width:0"></i></div>
      <div class="err small"></div>
      <div class="row">${editing ? '<button type="button" class="danger" data-del>Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  const form = m.el.querySelector('#lf');
  const err = form.querySelector('.err');
  const dropFile = () => s.removeFile(l.storage_path, 'lessons').catch(() => {}); // a file left behind only uses space
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    const did = task ? new Set(D.videos.filter(v => v.task_id === l.id).map(v => v.student_id)).size : 0;
    if (!confirm(`Delete "${l.title}"? Families will not see it any more.${did ? ` ${did} ${did === 1 ? 'child' : 'children'} did it already: that still counts for them.` : ''}`)) return;
    // The row first: if that fails the clip still plays. A trainer may delete a file only while its row is there (roles.sql, tasks.sql).
    try { if (D.role === 'trainer') await dropFile(); await s.remove(table, l.id); if (D.role !== 'trainer') await dropFile(); D[table] = await LISTS[table](); m.close(); render(); toast(task ? 'Task deleted' : 'Lesson deleted'); }
    catch (e) { err.textContent = 'Could not delete: ' + e.message; }
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const file = form.elements.file?.files?.[0];
    const link = (form.elements.link?.value || '').trim();
    const row = { title: form.elements.title.value.trim(), note: form.elements.note.value.trim() || null, batch_id: form.elements.batch_id.value || null };
    if (!row.title) return (err.textContent = `Give the ${word} a title.`);
    if (task ? !file && !link && !l.storage_path : !editing && !file && !link) return (err.textContent = 'Choose a video file or paste a link.');
    if (link && !/^https:\/\//.test(link)) return (err.textContent = 'The link must start with https://');
    if (file && file.size > CONFIG.maxVideoMB * 1048576) return (err.textContent = `This video is ${Math.round(file.size / 1048576)} MB. The limit is ${CONFIG.maxVideoMB} MB: trim it, or upload it to YouTube (unlisted) and paste the link.`);
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; err.textContent = '';
    try {
      if (editing && !task) await s.update('lessons', l.id, { ...row, ...(l.storage_path ? {} : { link: link || l.link }) });
      else {
        if (file) {
          if (uploaded?.[0] !== file) {
            const bar = form.querySelector('.bar'); bar.hidden = false;
            const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4';
            uploaded = [file, await s.upload(file, `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`, p => { bar.firstElementChild.style.width = Math.round(p * 100) + '%'; }, 'lessons')];
          }
          row.storage_path = uploaded[1];
          if (editing) row.link = null;
        } else if (link) { row.link = link; if (editing) row.storage_path = null; }
        if (editing) {
          const newClip = l.storage_path && 'storage_path' in row;
          if (newClip && D.role === 'trainer') await dropFile();
          await s.update('tasks', l.id, row);
          if (newClip && D.role !== 'trainer') await dropFile();
        } else if (task) {
          const last = Math.max(0, ...D.tasks.filter(x => x.month === UI.taskMonth && (!row.batch_id || !x.batch_id || x.batch_id === row.batch_id)).map(x => x.pos));
          await s.insert('tasks', { ...row, month: UI.taskMonth, pos: last + 1 });
        } else await s.insert('lessons', row);
      }
      D[table] = await LISTS[table]();
      m.close(); render(); toast(task ? (editing ? 'Task saved' : 'Task added') : editing ? 'Lesson saved' : 'Lesson added: families see it in Practice, under Learn');
    } catch (e2) { btn.disabled = false; err.textContent = 'Could not save: ' + e2.message; }
  };
}

// Settings, Team: trainers (their batches) and the admin. Head coach only.
function teamCard() {
  if (D.role !== 'coach' || isDemo) return '';
  const staff = D.profiles.filter(p => p.role === 'trainer' || p.role === 'admin');
  const batchesOf = id => D.batchTrainers.filter(x => x.user_id === id).map(x => batchById(x.batch_id)?.name).filter(Boolean);
  return `<div class="card stack" style="max-width:640px;margin-bottom:14px">
    <h3>Team</h3>
    <div class="small muted">A <b>trainer</b> sees only the batches you give them: attendance, practice videos, lessons, calls and announcements for those batches. The <b>admin</b> (front desk) handles leads, fees and families, and does not see videos. Both sign in here, at the coach portal.</div>
    ${staff.length ? staff.map(p => `<div class="item"><span class="grow"><b>${esc(p.full_name || p.email)}</b> <span class="pill small">${ROLE_NAME[p.role]}</span>
        <div class="small muted">${esc(p.email || '')}${p.role === 'trainer' ? ' · ' + (batchesOf(p.id).map(esc).join(', ') || 'no batch yet') : ''}</div></span>
        <button class="ghost small" data-team-edit="${p.id}">Change</button></div>`).join('') : '<div class="muted small">Only you so far.</div>'}
    <form class="stack" id="team-form" style="border-top:1px solid var(--line);padding-top:12px">
      <div class="small">Add someone: they first sign up in the Dawnce app with their email, then you add that email here.</div>
      <div class="grid2"><div><label>Their email</label><input name="email" type="email" required></div>
        <div><label>Role</label><select name="role"><option value="trainer">Trainer</option><option value="admin">Admin (front desk)</option><option value="parent">Not on the team</option></select></div></div>
      <div data-team-batches><label>Trainer's batches</label><div class="row" style="flex-wrap:wrap;gap:6px 14px">${D.batches.map(b => `<label class="tick"><input type="checkbox" name="tb" value="${b.id}"> ${esc(b.name)}</label>`).join('')}</div></div>
      <div class="row"><span class="grow"></span><button type="submit">Save</button></div>
    </form>
  </div>`;
}

// What this person's notifications are about (coach-push sends by role).
const notifyWhat = () => (D.role === 'trainer' ? 'for each new practice video from your batches, even with the portal closed.'
  : D.role === 'admin' ? 'for new trial requests, a parent\'s "I\'ve paid" and online payments, even with the portal closed.'
  : 'for new trial requests, payments and practice videos, even with the portal closed.');
// Trainers and the front desk have no Settings page: they turn notifications on or off here (menu, "Notifications").
function notifyPanel() {
  const m = modal(`<h2>Notifications on this device</h2><div class="small muted">A notification ${notifyWhat()} Turn it on in each browser you use.</div>
    <div id="notify-status" class="row" style="align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap"><span class="muted small">Checking…</span></div>
    <button class="ghost" data-close style="margin-top:16px;width:100%">Done</button>`);
  m.el.addEventListener('click', onClick);
  showNotify();
}

async function showNotify() {
  const el = $('#notify-status');
  if (!el) return;
  const st = await webPushState().catch(() => 'off');
  el.innerHTML = {
    on: '<span class="pill ok">On</span><span class="small grow">This browser gets notifications.</span><button class="ghost" data-act="notify-off">Turn off</button><button class="ghost" data-act="notify-test">Send a test</button>',
    off: '<span class="pill">Off</span><span class="grow"></span><button data-act="notify-on">Turn on notifications</button>',
    blocked: '<span class="pill bad">Blocked</span><span class="small grow">This browser blocks notifications from this site. Allow them in the address bar (the icon left of the address), then reload.</span>',
    unsupported: '<span class="pill">Not here</span><span class="small grow">This browser cannot show notifications from the portal. Use Chrome, Edge or Firefox; on an iPhone, add the portal to the home screen first.</span>',
  }[st];
}

async function showPayKeys() {
  const el = $('#pay-status');
  if (!el) return;
  try {
    const k = await s.paymentKeysStatus();
    const on = k.key_id && k.has_secret;
    el.innerHTML = on
      ? `<span class="pill ok">On</span> ${k.key_id.startsWith('rzp_test_') ? 'Test mode: no real money moves.' : 'Live: parents can pay online.'} ${k.has_webhook ? 'Webhook secret saved.' : '<b>Add the webhook secret</b> so payments made with the app closed still count.'}`
      : '<span class="pill">Off</span> Parents see UPI or "pay the coach as usual" until keys are saved.';
  } catch { el.textContent = ''; }
}

async function showUsage() {
  const el = $('#usage');
  if (!el) return;
  try {
    const u = await s.storageUsage();
    const mb = u.bytes / 1048576;
    el.textContent = `Now: ${u.files} video files, ${mb < 1024 ? Math.round(mb) + ' MB' : (mb / 1024).toFixed(1) + ' GB'}.`;
  } catch { el.textContent = ''; }
}

function greeting() {
  const h = Number(new Date().toLocaleString('en-GB', { timeZone: CONFIG.timeZone, hour: '2-digit', hourCycle: 'h23' }));
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}

// ---------- video calls ----------

const istTime = iso => new Date(iso).toLocaleTimeString('en-GB', { timeZone: CONFIG.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const istDate = iso => today(new Date(iso));
const hhmm = iso => fmtTime(istTime(iso));
const fromIst = (date, time) => new Date(`${date}T${time}:00+05:30`).toISOString();
const callKind = m => (m.kind === 'one' ? '1-to-1' : m.kind === 'batch' ? `Whole batch · ${esc(batchById(m.batch_id)?.name || '')}` : 'Group');
const invitedKids = m => D.invites.filter(i => i.meeting_id === m.id).map(i => studentById(i.student_id)).filter(Boolean);
function invitedNames(m) {
  const kids = invitedKids(m).map(st => st.name);
  if (m.kind === 'batch') return `${batchById(m.batch_id)?.name || 'Batch'} (${kids.length} ${kids.length === 1 ? 'child' : 'children'})`;
  return kids.join(', ') || 'Nobody yet';
}

// What each parent said when the class was recorded (their last answer in that call).
function recordAnswers(m) {
  const by = new Map();
  for (const a of D.recAnswers) if (a.meeting_id === m.id) by.set(a.profile_id, { names: a.students, ok: a.ok, was: a.ok || by.get(a.profile_id)?.was });
  const say = (label, f) => { const n = [...by.values()].filter(f).map(x => x.names); return n.length ? `<div class="small muted">${label}: ${esc(n.join(', '))}</div>` : ''; };
  return say('May be in the recording', x => x.ok) + say('Said yes, then no', x => !x.ok && x.was) + say('Said no to recording', x => !x.ok && !x.was);
}

let callFetch = null;
function refreshCalls() {
  return (callFetch ||= (async () => {
    try {
      if (stale && !busy()) render();
      const sig = () => JSON.stringify([D.meetings.map(m => [m.id, m.status, m.starts_at, m.duration_min]), D.invites.map(i => [i.meeting_id, i.student_id, i.joined_at])]);
      const before = sig();
      const liveBefore = counts().calls;
      const w = writes;
      const [mts, inv] = await Promise.all([s.list('meetings', {}, { order: 'starts_at', asc: true }), s.list('meeting_invites', {}, { order: null })]);
      if (pendingWrites || writes !== w) return; // the coach just changed a call: keep theirs, the next round fetches again
      [D.meetings, D.invites] = [mts, inv];
      if (sig() !== before && (['calls', 'dashboard'].includes(current()) || counts().calls !== liveBefore)) quietRender();
    } catch { /* offline: keep what is shown */ } finally { callFetch = null; }
  })());
}

async function startCall(m) {
  const { openCall } = await import('../lib/call.js?v=202612292247');
  await openCall({ meeting: m, store: s, role: 'coach', keep: D.role === 'coach' ? { href: teraUrl('Dawnce classes'), label: 'Put it in TeraBox' } : null });
  D.recAnswers = await s.list('recording_consents', {}, { asc: true }).catch(() => D.recAnswers);
  await refreshCalls();
  render();
}

async function endCall(m) {
  if (!confirm(`End "${m.title}" for everyone? Families still in the call are sent out.`)) return;
  try {
    Object.assign(m, await s.update('meetings', m.id, { status: 'ended', ended_at: new Date().toISOString() }));
    toast('Call ended');
  } catch (err) { toast('Could not end: ' + err.message); }
  render();
}

async function createCall({ title, kind, batch_id = null, students, starts_at, duration_min }) {
  const m = await s.insert('meetings', { title, kind, batch_id, starts_at, duration_min, status: 'scheduled' });
  try { D.invites.push(...await s.insertMany('meeting_invites', students.map(id => ({ meeting_id: m.id, student_id: id })))); }
  catch (err) { await s.remove('meetings', m.id).catch(() => {}); throw err; } // no half-made call left behind
  D.meetings.push(m);
  return m;
}

// Dashboard: today's class as a video call for the whole batch (reused if one is already open today).
let starting = false; // a second tap while the first is saving would make a second call (two rings)
async function startClass(batchId) {
  if (starting) return;
  const b = batchById(batchId);
  let m = D.meetings.find(x => x.kind === 'batch' && x.batch_id === batchId && x.status !== 'ended' && istDate(x.starts_at) === today());
  starting = true;
  try {
    m ||= await createCall({
      title: b.name, kind: 'batch', batch_id: b.id, students: active().filter(st => st.batch_id === b.id).map(st => st.id),
      starts_at: new Date().toISOString(), duration_min: Math.min(240, Math.max(5, Number(b.duration_min) || 30)),
    });
  } catch (err) { return toast('Could not start: ' + err.message); } finally { starting = false; }
  startCall(m);
}

function callInviteText(m, parent, kids) {
  const coach = firstName(D.session.profile.full_name);
  const by = coach ? `Coach ${coach}` : 'The coach';
  const hi = firstName(parent.full_name) ? `Hi ${firstName(parent.full_name)}, ` : 'Hello! ';
  const who = kids.map(k => firstName(k.name)).join(' and ');
  if (m.status === 'live') return `${hi}${by} is on a video call with ${who} right now. Open the ${CONFIG.programName} app and tap "Join now".`;
  const d = istDate(m.starts_at);
  const day = d === today() ? 'today' : d === addDays(today(), 1) ? 'tomorrow' : `on ${fmtDate(m.starts_at, { weekday: 'long', day: 'numeric', month: 'short' })}`;
  return `${hi}${by} has a video call with ${who} ${day} at ${hhmm(m.starts_at)}. Open the ${CONFIG.programName} app a few minutes before and tap "Join now" when the call starts.`;
}

function waInvites(m) {
  const kids = m.kind === 'batch' ? active().filter(st => st.batch_id === m.batch_id) : invitedKids(m);
  const families = [...new Set(kids.map(st => st.parent_id).filter(Boolean))]
    .map(id => ({ p: parentById(id), kids: kids.filter(st => st.parent_id === id) })).filter(f => f.p);
  const rows = families.map(({ p, kids: ks }) => {
    const link = p.phone ? waLink(p.phone, callInviteText(m, p, ks)) : '';
    return `<div class="item"><div class="grow"><b>${esc(p.full_name || p.email)}</b><div class="small muted">${esc(ks.map(k => k.name).join(', '))}</div></div>
      ${link ? `<a class="btn small" href="${esc(link)}" target="_blank" rel="noopener">Send on WhatsApp</a>` : '<span class="small faint">No phone number</span>'}</div>`;
  });
  const noAccount = kids.filter(st => !st.parent_id).length;
  modal(`<h2>Invite on WhatsApp</h2>
    <p class="muted" style="margin-top:-6px">${esc(m.title)} · ${m.status === 'live' ? 'live now' : `${fmtDate(m.starts_at, { weekday: 'short', day: 'numeric', month: 'short' })}, ${hhmm(m.starts_at)}`}</p>
    <div class="checklist">${rows.join('') || '<div class="muted">No invited family has an account yet.</div>'}</div>
    ${noAccount ? `<p class="small faint">${noAccount} invited ${noAccount === 1 ? 'child has' : 'children have'} no parent account yet, so they cannot join from the app.</p>` : ''}
    <button class="ghost" data-close style="margin-top:14px;width:100%">Done</button>`);
}

function callForm() {
  const kids = active();
  if (!kids.length) return toast(D.role === 'trainer' ? 'No students in your batches yet.' : 'No active students yet: add students first.');
  const groups = [...D.batches.map(b => ({ name: b.name, id: b.id, kids: kids.filter(st => st.batch_id === b.id) })),
    { name: 'No batch', id: 'none', kids: kids.filter(st => !batchById(st.batch_id)) }].filter(g => g.kids.length);
  const soon = new Date(Date.now() + 3600e3).toISOString();
  const m = modal(`
    <h2>New video call</h2>
    <p class="small muted" style="margin-top:-6px">Families with the Android app get a ring on their phone, even with the app closed, and a reminder 5 minutes before a call set for later.</p>
    <form class="stack" id="cf">
      <div><label>Title</label><input name="title" value="Video call" maxlength="80" required></div>
      <div><label>Who</label><div class="seg">${[['one', 'One child'], ['group', 'Several children'], ['batch', 'Whole batch']].map(([v, l], i) => `<label><input type="radio" name="who" value="${v}" ${i ? '' : 'checked'}><span>${l}</span></label>`).join('')}</div></div>
      <div data-who="one"><select name="student">${groups.map(g => `<optgroup label="${esc(g.name)}">${g.kids.map(st => `<option value="${st.id}">${esc(st.name)}</option>`).join('')}</optgroup>`).join('')}</select></div>
      <div data-who="group" hidden>
        <input type="search" placeholder="Search children" data-kid-q>
        <div class="kid-pick">${groups.map(g => `<div class="kid-group"><div class="kid-batch"><b>${esc(g.name)}</b><button type="button" class="link small" data-all="${g.id}">Pick all</button></div>
          ${g.kids.map(st => `<label data-kid="${esc(st.name.toLowerCase())}"><input type="checkbox" name="kids" data-group value="${st.id}" data-batch="${g.id}"> ${esc(st.name)}</label>`).join('')}</div>`).join('')}</div>
        <div class="small muted" data-picked></div>
      </div>
      <div data-who="batch" hidden><select name="batch">${D.batches.filter(b => b.active !== false).map(b => `<option value="${b.id}">${esc(b.name)} · ${kids.filter(st => st.batch_id === b.id).length} children</option>`).join('')}</select></div>
      <div><label>When</label><div class="seg">${[['now', 'Now'], ['later', 'Later']].map(([v, l], i) => `<label><input type="radio" name="when" value="${v}" ${i ? '' : 'checked'}><span>${l}</span></label>`).join('')}</div></div>
      <div class="grid3">
        <div data-when="later" hidden><label>Date</label><input type="date" name="date" value="${istDate(soon)}" min="${today()}"></div>
        <div data-when="later" hidden><label>Time</label><input type="time" name="time" value="${istTime(soon).slice(0, 2)}:00"></div>
        <div><label>Length (minutes)</label><input type="number" name="duration_min" data-num min="5" max="240" value="30"></div>
      </div>
      <div class="row"><span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Start call now</button></div>
    </form>`);
  const form = m.el.querySelector('#cf');
  const titleIn = form.elements.title;
  let titleAuto = true;
  titleIn.addEventListener('input', () => { titleAuto = false; });
  const val = name => form.querySelector(`[name=${name}]:checked`)?.value;
  const sync = () => {
    const who = val('who');
    const when = val('when');
    form.querySelectorAll('[data-who]').forEach(x => { x.hidden = x.dataset.who !== who; });
    form.querySelectorAll('[data-when]').forEach(x => { x.hidden = x.dataset.when !== when; });
    form.querySelector('[type=submit]').textContent = when === 'now' ? 'Start call now' : 'Schedule call';
    if (titleAuto) titleIn.value = who === 'batch' ? batchById(form.elements.batch.value)?.name || 'Video call' : 'Video call';
    const n = form.querySelectorAll('[name=kids]:checked').length;
    form.querySelector('[data-picked]').textContent = n ? `${n} picked` : 'None picked';
  };
  form.addEventListener('change', sync);
  form.querySelector('[data-kid-q]').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    form.querySelectorAll('[data-kid]').forEach(l => { l.hidden = !!q && !l.dataset.kid.includes(q); });
  });
  form.addEventListener('click', e => {
    const all = e.target.closest('[data-all]');
    if (!all) return;
    const boxes = [...form.querySelectorAll(`[name=kids][data-batch="${all.dataset.all}"]`)].filter(b => !b.closest('label').hidden);
    const on = !boxes.every(b => b.checked);
    boxes.forEach(b => { b.checked = on; });
    sync();
  });
  sync();
  form.onsubmit = async e => {
    e.preventDefault();
    const f = formData(form);
    const who = val('who');
    const later = val('when') === 'later';
    const duration = Number(f.duration_min) || 30;
    if (duration < 5 || duration > 240) return toast('Length must be 5 to 240 minutes.');
    let students = [];
    if (who === 'one') students = f.student ? [f.student] : [];
    if (who === 'group') students = f.kids || [];
    if (who === 'batch') {
      if (!f.batch) return toast('Add a batch first.');
      students = kids.filter(st => st.batch_id === f.batch).map(st => st.id);
    }
    if (who !== 'batch' && !students.length) return toast(who === 'one' ? 'Pick a child.' : 'Pick at least one child.');
    let starts = new Date().toISOString();
    if (later) {
      if (!f.date || !f.time) return toast('Pick the date and time.');
      starts = fromIst(f.date, f.time);
      if (Date.parse(starts) < Date.now() - 60000) return toast('That time has passed. Pick a later time.');
    }
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const call = await createCall({ title: f.title || 'Video call', kind: who, batch_id: who === 'batch' ? f.batch : null, students, starts_at: starts, duration_min: duration });
      m.close();
      render();
      if (later) { toast('Call scheduled'); waInvites(call); } else startCall(call);
    } catch (err) { btn.disabled = false; toast('Could not save: ' + err.message); }
  };
}

function callTimeForm(mt) {
  const m = modal(`
    <h2>Edit time</h2><p class="muted" style="margin-top:-6px">${esc(mt.title)}</p>
    <form class="stack" id="ctf">
      <div class="grid3"><div><label>Date</label><input type="date" name="date" value="${istDate(mt.starts_at)}" min="${today()}"></div>
        <div><label>Time</label><input type="time" name="time" value="${istTime(mt.starts_at)}"></div>
        <div><label>Length (minutes)</label><input type="number" name="duration_min" data-num min="5" max="240" value="${mt.duration_min}"></div></div>
      <div class="row"><span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  m.el.querySelector('#ctf').onsubmit = async e => {
    e.preventDefault();
    const f = formData(e.target);
    const duration = Number(f.duration_min) || 30;
    if (!f.date || !f.time) return toast('Pick the date and time.');
    if (duration < 5 || duration > 240) return toast('Length must be 5 to 240 minutes.');
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      Object.assign(mt, await s.update('meetings', mt.id, { starts_at: fromIst(f.date, f.time), duration_min: duration }));
      m.close(); toast('Saved'); render();
    } catch (err) { btn.disabled = false; toast('Could not save: ' + err.message); }
  };
}

// One child in a class list. got: child id -> that day's present row (presentMap). A role that may not
// mark attendance (the front desk, supabase/roles.sql) sees the tick without a button.
function attRow(st, b, date, got) {
  const a = got.get(st.id);
  return `<div class="item">${can('attendance') ? `<button class="tick ${a ? 'on' : ''}" data-tick="${st.id}|${date}|${b.id}" aria-label="Present">✓</button>`
    : `<span class="tick ${a ? 'on' : ''}" aria-label="${a ? 'Present' : 'Not checked in'}">✓</span>`}
    <span class="grow"><b>${esc(st.name)}</b></span>
    <span class="small muted">${a ? (a.method === 'self' ? 'Checked in ' + (a.checked_in_at ? new Date(a.checked_in_at).toLocaleTimeString('en-IN', { timeZone: CONFIG.timeZone, hour: 'numeric', minute: '2-digit' }) : '') : 'Marked by coach') : ''}</span></div>`;
}

// ================= fees helpers =================
const FEE_LABEL = { paid: 'Paid', waived: 'Waived', claimed: 'Parent says paid', overdue: 'Overdue', due: 'Due' };
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

// Last 6 months: billed, collected, still to collect.
function feeReport() {
  const months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
  const line = m => {
    const fs = D.fees.filter(f => f.month === m && f.status !== 'waived');
    const billed = fs.reduce((n, f) => n + Number(f.amount), 0);
    const got = fs.filter(f => f.status === 'paid').reduce((n, f) => n + Number(f.amount), 0);
    return { m, billed, got, left: billed - got, online: fs.filter(f => f.method === 'Online').length };
  };
  const L = months.map(line);
  if (!L.some(x => x.billed)) return '';
  return `<div class="card" style="margin-top:16px"><h3>Last 6 months</h3><div class="scroll-x"><table class="t">
    <thead><tr><th>Month</th><th>Billed</th><th>Collected</th><th>Still due</th><th>Paid online</th></tr></thead>
    <tbody>${L.map(x => `<tr><td>${fmtMonth(x.m)}</td><td>${money(x.billed)}</td><td>${money(x.got)}</td><td>${x.left ? `<b>${money(x.left)}</b>` : '-'}</td><td>${x.online || '-'}</td></tr>`).join('')}</tbody></table></div></div>`;
}

// A CSV file for Excel or Google Sheets, made in the browser from the rows already loaded.
// A cell that starts with = + - @ gets a ' in front, so a name or UPI reference a parent typed
// can never run as a formula.
function downloadCsv(name, rows) {
  const q = v => { let x = String(v ?? ''); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return `"${x.replace(/"/g, '""')}"`; };
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function feesCsv() {
  const head = ['Month', 'Student', 'Batch', 'Parent', 'Phone', 'Amount', 'Status', 'Due on', 'Paid on', 'Method', 'Reference', 'Receipt', 'Note'];
  const lines = [...D.fees].sort((a, b) => b.month.localeCompare(a.month)).map(f => {
    const st = studentById(f.student_id); const p = parentById(st?.parent_id);
    return [f.month, st?.name, batchById(st?.batch_id)?.name, p?.full_name, p?.phone, f.amount, FEE_LABEL[feeState(f)], f.due_on, f.paid_on, f.method, f.reference || f.claim_ref, f.receipt_no, f.note];
  });
  downloadCsv(`dawnce-fees-${today()}.csv`, [head, ...lines]);
}

// Attendance register of the chosen batch and month: P = present, as on the page.
function attendanceCsv() {
  const b = batchById(UI.attBatch);
  if (!b) return toast('Pick a batch first.');
  const dates = Array.from({ length: daysInMonth(UI.regMonth) }, (_, i) => `${UI.regMonth}-${String(i + 1).padStart(2, '0')}`);
  const present = new Set(D.attendance.filter(a => a.status === 'present').map(a => a.student_id + '|' + a.date));
  const head = ['Student', ...dates.map(d => `${Number(d.slice(8))} ${DAY_NAMES[new Date(d + 'T00:00:00Z').getUTCDay()]}${runsOn(b, d) ? '' : ' (no class)'}`), 'Present'];
  const lines = active().filter(st => st.batch_id === b.id).map(st => {
    const marks = dates.map(d => (present.has(st.id + '|' + d) ? 'P' : ''));
    return [st.name, ...marks, marks.filter(Boolean).length];
  });
  downloadCsv(`dawnce-attendance-${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'batch'}-${UI.regMonth}.csv`, [head, ...lines]);
}
const hostOf = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return 'link'; } };

// ================= actions =================

const ticking = new Set(); // a second tap while the first is saving would add the child twice
async function togglePresent(studentId, date, batchId) {
  const key = studentId + '|' + date;
  if (ticking.has(key)) return;
  ticking.add(key);
  const existing = D.attendance.find(a => a.student_id === studentId && a.date === date);
  try {
    if (existing) {
      await s.remove('attendance', existing.id);
      D.attendance = D.attendance.filter(a => a.id !== existing.id);
    } else {
      D.attendance.push(await s.insert('attendance', { student_id: studentId, batch_id: batchId, date, status: 'present', method: 'coach', checked_in_at: null }));
    }
  } catch (err) { toast('Could not save: ' + err.message); } finally { ticking.delete(key); }
  render();
}

// Older attendance than the portal loaded (12 months): fetch from that month on, then draw again.
async function olderAttendance(from) {
  toast('Loading older attendance…');
  try { D.attendance = await LISTS.attendance(from); attFrom = from; } catch (err) { return toast('Could not load that month: ' + err.message); }
  render();
}

async function onClick(e) {
  const t = e.target;
  const d = sel => t.closest(`[${sel}]`)?.getAttribute(sel);
  const act = d('data-act');
  if (act === 'menu') return $('#shell').classList.toggle('open');
  if (t.closest('.nav')) $('#shell')?.classList.remove('open');
  if (act === 'signout') { await disableWebPush(s).catch(() => {}); await s.signOut(); return location.reload(); }
  if (act === 'notify-later') { localStorage.setItem('dawnce-notify-later', '1'); return render(); }
  if (act === 'notify-panel') return notifyPanel();
  if (act === 'notify-on') {
    t.disabled = true;
    try {
      const st = await enableWebPush(s);
      toast(st === 'on' ? 'Notifications are on for this browser' : st === 'blocked' ? 'Notifications are blocked: allow them in the address bar' : 'Notifications stay off');
    } catch (err) { toast('Could not turn on: ' + err.message); }
    localStorage.setItem('dawnce-notify-later', '1');
    return $('#notify-status') ? showNotify() : render();
  }
  if (act === 'notify-off') { await disableWebPush(s); toast('Notifications are off for this browser'); return showNotify(); }
  if (act === 'notify-test') {
    try {
      const r = await navigator.serviceWorker.getRegistration('sw.js');
      if (!r) return toast('Turn notifications on first.');
      await r.showNotification('Dawnce: notifications work', { body: 'New trial requests, payments and videos will show like this.', icon: '../assets/icon-192.png' });
    } catch (err) { toast('Could not show it: ' + err.message); }
    return;
  }
  if (act === 'demo-reset') { await s.reset(); return location.reload(); }

  const tick = d('data-tick');
  if (tick) { const [sid, date, bid] = tick.split('|'); return togglePresent(sid, date, bid); }
  const reg = d('data-reg');
  if (reg) { const [sid, date] = reg.split('|'); return togglePresent(sid, date, UI.attBatch); }
  if (act === 'all-present') {
    const btn = t.closest('button');
    if (btn.disabled) return;
    btn.disabled = true;
    let failed = 0;
    for (const st of active().filter(x => x.batch_id === UI.attBatch)) {
      if (D.attendance.some(a => a.student_id === st.id && a.date === UI.attDate)) continue;
      try { D.attendance.push(await s.insert('attendance', { student_id: st.id, batch_id: UI.attBatch, date: UI.attDate, status: 'present', method: 'coach', checked_in_at: null })); } catch { failed++; }
    }
    if (failed) toast(`${failed} could not be saved. Check the internet and tap again.`);
    return render();
  }
  if (act === 'att-csv') return attendanceCsv();

  const vf = d('data-vf');
  if (vf) { UI.vidFilter = vf; UI.vidShow = 40; return render(); }
  if (act === 'save-videos') return saveVideosToFolder(e.target.closest('button'));
  if (act === 'more-videos') { UI.vidShow += 40; return render(); }
  const dv = d('data-del-video');
  if (dv) {
    // Coach only (the database refuses others): the file first, then the row with its stars and feedback.
    const v = D.videos.find(x => x.id === dv);
    if (!v || !confirm(`Delete this practice video of ${studentById(v.student_id)?.name || 'this child'}? Its stars and feedback go too.${v.task_id ? ' The task it was for opens again, so the child can send a new one.' : ''}`)) return;
    try { await s.removeFile(v.storage_path); await s.remove('videos', v.id); } catch (err) { return toast('Could not delete: ' + err.message); }
    D.videos = D.videos.filter(x => x.id !== v.id);
    toast('Video deleted');
    return render();
  }
  const sample = d('data-sample');
  if (sample) {
    const box = $('#ph-' + sample);
    box.outerHTML = `<div class="sample-clip" id="sc-${sample}"><canvas></canvas><span>Sample clip · demo</span></div>`;
    const c = $('#sc-' + sample + ' canvas');
    if (c) (await import('../lib/dancer.js?v=202612292247')).mountDancer(c, { height: 0.86, base: 0.95 });
    return;
  }
  const load = d('data-load');
  if (load) {
    const v = D.videos.find(x => x.id === load);
    let url = '';
    try { url = await s.mediaUrl(v.storage_path); } catch (err) { return toast('Could not open the video: ' + err.message); }
    const box = $('#ph-' + load);
    if (box) box.outerHTML = url ? `<video src="${esc(url)}" controls autoplay playsinline></video>` : '<div class="ph">Video file not found</div>';
    return;
  }
  const card = t.closest('.vcard');
  const star = d('data-star');
  if (star && card) {
    card.querySelectorAll('[data-star]').forEach(b => b.classList.toggle('on', Number(b.dataset.star) <= Number(star)));
    card.dataset.stars = star;
    return;
  }
  const chip = d('data-chip');
  if (chip && card) {
    const ta = card.querySelector('[data-fb]');
    ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + chip;
    return;
  }
  if (act === 'save-review' && card) {
    const v = D.videos.find(x => x.id === card.dataset.vid);
    const stars = Number(card.dataset.stars || v.stars || 0);
    if (!stars) return toast('Pick 1 to 3 stars first.');
    const btn = t.closest('button');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      Object.assign(v, await s.update('videos', v.id, { stars, feedback: card.querySelector('[data-fb]').value.trim(), status: 'reviewed', reviewed_at: new Date().toISOString() }));
      toast('Review sent');
      render();
    } catch (err) { btn.disabled = false; toast('Could not save: ' + err.message); }
    return;
  }

  if (act === 'new-call') return callForm();
  const callAct = ['join-call', 'start-call', 'end-call', 'cancel-call', 'edit-call', 'wa-call'].find(k => d('data-' + k));
  if (callAct) {
    const mt = D.meetings.find(x => x.id === d('data-' + callAct));
    if (!mt) return;
    if (callAct === 'join-call' || callAct === 'start-call') return startCall(mt);
    if (callAct === 'end-call') return endCall(mt);
    if (callAct === 'edit-call') return callTimeForm(mt);
    if (callAct === 'wa-call') return waInvites(mt);
    if (callAct === 'cancel-call' && confirm(`Cancel "${mt.title}"? It is removed for everyone.`)) {
      try { await s.remove('meetings', mt.id); } catch (err) { return toast('Could not cancel: ' + err.message); }
      D.meetings = D.meetings.filter(x => x.id !== mt.id);
      D.invites = D.invites.filter(x => x.meeting_id !== mt.id);
      toast('Call cancelled');
      return render();
    }
    return;
  }
  const sc = d('data-start-class');
  if (sc) return startClass(sc);
  if (act === 'add-student') return studentForm();
  const es = d('data-edit-student');
  if (es) return studentForm(studentById(es));
  const ac = d('data-add-child');
  if (ac) return studentForm({ parent_id: ac });
  const dl = d('data-del-lead');
  if (dl) {
    const l = D.leads.find(x => x.id === dl);
    if (!l || !confirm(`Delete the lead "${l.name}"? To keep it in the numbers, set it to "Not now" instead.`)) return;
    try { await s.remove('leads', l.id); } catch (err) { return toast('Could not delete: ' + err.message); }
    D.leads = D.leads.filter(x => x.id !== l.id);
    toast('Lead deleted');
    return render();
  }
  const conv = d('data-convert');
  if (conv) {
    const l = D.leads.find(x => x.id === conv);
    const p = parents().find(pp => (l.email && pp.email === l.email.toLowerCase()) || (l.phone && pp.phone && pp.phone.replace(/\D/g, '').endsWith(l.phone.replace(/\D/g, '').slice(-10))));
    return studentForm({ name: (l.for_self ? l.name : l.child_name) || '', age: l.child_age, batch_id: batchById(l.preferred_batch) ? l.preferred_batch : '', parent_id: p?.id || '' }, l);
  }
  const te = d('data-team-edit');
  if (te) {
    const p = D.profiles.find(x => x.id === te), f = $('#team-form');
    if (!p || !f) return;
    f.email.value = p.email || ''; f.role.value = p.role;
    f.querySelectorAll('[name=tb]').forEach(c => { c.checked = D.batchTrainers.some(x => x.user_id === p.id && x.batch_id === c.value); });
    f.querySelector('[data-team-batches]').hidden = p.role !== 'trainer';
    f.scrollIntoView({ block: 'center' }); f.email.focus();
    return;
  }
  if (act === 'add-task') return lessonForm({}, true);
  const et = d('data-edit-task');
  if (et) return lessonForm(D.tasks.find(x => x.id === et), true);
  const up = d('data-task-up'), down = d('data-task-down');
  if (up || down) return moveTask(up || down, up ? -1 : 1);
  const tp = d('data-tplay');
  if (tp) {
    const x = D.tasks.find(y => y.id === tp), url = await s.mediaUrl(x.storage_path, 'lessons').catch(() => '');
    modal(`<h2>${esc(x.title)}</h2>${url ? `<video src="${esc(url)}" controls autoplay playsinline style="width:100%;max-height:60vh;background:var(--ink);border-radius:12px"></video>` : '<div class="empty">Video file not found</div>'}<button class="ghost" data-close style="margin-top:12px">Close</button>`);
    return;
  }
  if (act === 'add-lesson') return lessonForm();
  const el = d('data-edit-lesson');
  if (el) return lessonForm(D.lessons.find(x => x.id === el));
  const lp = d('data-lplay');
  if (lp) {
    const l = D.lessons.find(x => x.id === lp);
    const url = await s.mediaUrl(l.storage_path, 'lessons').catch(() => '');
    const box = $('#lph-' + lp);
    if (box) box.outerHTML = url ? `<video src="${esc(url)}" controls autoplay playsinline></video>` : '<div class="ph">Video file not found</div>';
    return;
  }
  if (act === 'add-batch') return batchForm();
  const eb = d('data-edit-batch');
  if (eb) return batchForm(batchById(eb));
  if (act === 'add-lead') return leadForm();
  if (act === 'make-fees') {
    t.closest('button').disabled = true;
    try {
      const n = await s.makeMonthFees(UI.feeMonth);
      D.fees = await s.list('fees', {}, { order: 'month' });
      toast(n ? `${n} fee${n === 1 ? '' : 's'} added` : 'No fees to add: set a fee in Settings, or on the batch or child');
    } catch (err) { toast('Could not add: ' + err.message); }
    return render();
  }
  if (act === 'fees-csv') return feesCsv();
  if (act === 'pay-off') {
    if (!confirm('Turn off online payment? Parents will see UPI or "pay the coach as usual".')) return;
    try { await s.setPaymentKeys('', '', ''); D.settings = await s.getSettings(); toast('Online payment is off'); render(); } catch (err) { toast('Could not save: ' + err.message); }
    return;
  }
  const cf = d('data-confirm-fee');
  if (cf) {
    const f = D.fees.find(x => x.id === cf);
    t.closest('button').disabled = true;
    try { Object.assign(f, await s.update('fees', f.id, { status: 'paid', method: 'UPI', paid_on: today(), reference: f.claim_ref || null })); toast(`Confirmed. Receipt ${f.receipt_no || ''} sent.`); } catch (err) { toast('Could not save: ' + err.message); }
    return render();
  }
  const rj = d('data-reject-fee');
  if (rj) {
    const f = D.fees.find(x => x.id === rj);
    if (!confirm('Tell the family the payment was not found?')) return;
    try { Object.assign(f, await s.update('fees', f.id, { claimed_at: null })); toast('The family was told.'); } catch (err) { toast('Could not save: ' + err.message); }
    return render();
  }
  const fr = d('data-fee-receipt');
  if (fr) {
    const f = D.fees.find(x => x.id === fr);
    const st = studentById(f.student_id);
    return openReceipt(f, { parentName: parentById(st?.parent_id)?.full_name || '', studentName: st?.name || '', settings: D.settings });
  }
  const fee = d('data-fee');
  if (fee) { const f = D.fees.find(x => x.id === fee); return feeForm(f, f.status === 'due'); }
  const nf = d('data-newfee');
  if (nf) return feeForm({ student_id: nf, month: UI.feeMonth, amount: D.settings.fee_monthly, status: 'due' });
  const da = d('data-del-ann');
  if (da && confirm('Delete this announcement?')) {
    try { await s.remove('announcements', da); } catch (err) { return toast('Could not delete: ' + err.message); }
    D.announcements = D.announcements.filter(a => a.id !== da);
    toast('Deleted');
    return render();
  }
}

async function onChange(e) {
  const t = e.target;
  const key = t.dataset.ui;
  if (key) {
    if (t.type === 'search') return; // filtered while typing (findRows)
    if (!t.value && /^(attDate|regMonth|feeMonth|rewMonth|taskMonth)$/.test(key)) return render(); // a cleared picker keeps its date
    UI[key] = t.value;
    if (key === 'attDate' && t.value) UI.regMonth = monthOf(t.value);
    if (key === 'regMonth' && t.value) UI.attDate = t.value === monthOf(today()) ? today() : `${t.value}-01`;
    render();
    const month = { attDate: UI.regMonth, regMonth: UI.regMonth, rewMonth: UI.rewMonth }[key];
    if (month && month + '-01' < attFrom) olderAttendance(month + '-01');
    return;
  }
  const leadRow = t.closest('[data-lead]');
  if (leadRow && (t.matches('[data-lead-status]') || t.matches('[data-lead-notes]'))) {
    const l = D.leads.find(x => x.id === leadRow.dataset.lead);
    const patch = t.matches('[data-lead-status]') ? { status: t.value } : { notes: t.value };
    try {
      Object.assign(l, await s.update('leads', l.id, patch)); toast('Saved');
      if (!patch.status) t.defaultValue = t.value; // saved: no longer counts as typing (busy)
    } catch (err) { toast('Could not save: ' + err.message); }
    if (patch.status) render();
  }
}

// Forms submitted inside the page (not in a modal).
root.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'ann-form') {
    const f = formData(e.target);
    if (!f.title || !f.body) return toast('Write a title and a message.');
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      D.announcements.unshift(await s.insert('announcements', { title: f.title, body: f.body, batch_id: f.batch_id || null }));
      toast('Posted');
      render();
    } catch (err) { btn.disabled = false; toast('Could not post: ' + err.message); }
  }
  if (e.target.id === 'team-form') {
    const f = e.target;
    const batches = [...f.querySelectorAll('[name=tb]:checked')].map(c => c.value);
    const btn = f.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const r = await s.setTeamMember(f.email.value.trim(), f.role.value, f.role.value === 'trainer' ? batches : []);
      [D.profiles, D.batchTrainers] = await Promise.all([LISTS.profiles(), s.list('batch_trainers', {}, { order: null })]);
      toast(f.role.value === 'parent' ? `${r.name || 'They'} left the team` : `${r.name || 'Saved'}: ${ROLE_NAME[f.role.value]}`);
      render();
    } catch (err) { btn.disabled = false; toast(err.message); }
    return;
  }
  if (e.target.id === 'pay-keys-form') {
    const f = formData(e.target);
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      await s.setPaymentKeys(f.key_id, f.key_secret || null, f.webhook_secret || null);
      D.settings = await s.getSettings();
      toast('Payment keys saved');
      render();
    } catch (err) { btn.disabled = false; toast('Could not save: ' + err.message); }
    return;
  }
  if (e.target.id === 'settings-form') {
    const f = formData(e.target);
    const empty = [...e.target.querySelectorAll('[data-num]')].find(el => el.value === '');
    if (empty) { empty.focus(); return toast('Fill in every number (0 is fine).'); }
    if (f.fee_due_day < 1 || f.fee_due_day > 28) return toast('The due day must be from 1 to 28.');
    if (!(f.tasks_goal >= 1 && f.tasks_goal <= 31)) return toast('Tasks a month must be from 1 to 31.');
    if (!(f.badge_silver <= f.badge_gold && f.badge_gold <= f.badge_platinum)) return toast('Badges go up: Silver, then Gold, then Platinum.');
    if (f.coach_whatsapp) {
      const p = cleanPhone(f.coach_whatsapp);
      if (!p) return toast('Check the WhatsApp number: 10 digits, or + and the country code.');
      f.coach_whatsapp = p; // saved as "+91 98765 43210", like the parents' numbers
    }
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try { await s.saveSettings(f); D.settings = await s.getSettings(); } catch (err) { btn.disabled = false; return toast('Could not save: ' + err.message); }
    setCheckinOpen(D.settings.checkin_open_min);
    toast('Settings saved');
    render();
  }
});

// ================= modal forms =================

function studentForm(st = {}, fromLead = null) {
  const editing = Boolean(st.id);
  // Families, "+ Add child": the child may already be a student without a parent (added under
  // Students, or from a lead). Linking that one keeps one record of the child.
  const loose = !editing && st.parent_id ? D.students.filter(x => !x.parent_id && x.status !== 'left') : [];
  const m = modal(`
    <h2>${editing ? 'Edit student' : 'Add student'}</h2>
    <form class="stack" id="sf">
      ${loose.length ? `<div><label>Already added as a student?</label><select name="link_id"><option value="">No: a new child</option>${loose.map(x => `<option value="${x.id}">${esc(x.name)}${batchById(x.batch_id) ? ' · ' + esc(batchById(x.batch_id).name) : ''}</option>`).join('')}</select>
        <div class="small faint">Pick the child to link them to this parent. The rest of this form is then not used.</div></div>` : ''}
      <div class="grid2"><div><label>Child's name</label><input name="name" required value="${esc(st.name || '')}"></div>
        <div><label>Age</label><input name="age" type="number" min="3" max="80" data-num value="${esc(st.age ?? '')}"></div></div>
      <div><label>Monthly fee for this child (₹, optional)</label><input name="fee" type="number" min="0" data-num value="${esc(st.fee ?? '')}" placeholder="Default: batch or Settings">
        <div class="small faint">For a sibling discount or a special rate. Leave empty to use the batch fee.</div></div>
      <div><label>Batch</label><select name="batch_id"><option value="">No batch yet</option>${D.batches.map(b => `<option value="${b.id}" ${b.id === st.batch_id ? 'selected' : ''}>${esc(b.name)} · ${fmtTime(b.start_time)}</option>`).join('')}</select></div>
      <div><label>Parent account</label><select name="parent_id"><option value="">Not signed up yet</option>${parents().map(p => `<option value="${p.id}" ${p.id === st.parent_id ? 'selected' : ''}>${esc(p.full_name || p.email)} · ${esc(p.phone || p.email)}</option>`).join('')}</select>
        <div class="small faint">The parent creates an account in the app first. Then pick it here to link the child.</div></div>
      <div class="grid2"><div><label>Status</label><select name="status">${['active', 'paused', 'left'].map(v => `<option ${v === (st.status || 'active') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>Joined on</label><input type="date" name="joined_on" value="${esc(st.joined_on || today())}"></div></div>
      <div><label>Notes (the family can read them)</label><textarea name="notes">${esc(st.notes || '')}</textarea></div>
      <div class="row">${editing ? '<button type="button" class="danger" data-del>Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  const form = m.el.querySelector('#sf');
  form.elements.link_id?.addEventListener('change', e => { form.elements.name.required = !e.target.value; });
  form.onsubmit = async e => {
    e.preventDefault();
    const { link_id: linkId, ...f } = formData(form);
    const btn = form.querySelector('[type=submit]');
    if (linkId) {
      const x = studentById(linkId);
      btn.disabled = true;
      try { Object.assign(x, await s.update('students', x.id, { parent_id: st.parent_id })); } catch (err) { btn.disabled = false; return toast('Could not save: ' + err.message); }
      m.close(); toast(`${x.name} is linked to this parent`); return render();
    }
    if (!f.name) return toast('Enter a name.');
    if (!f.joined_on) return toast('Pick the date they joined.');
    if (!st.id && D.students.some(x => x.name.trim().toLowerCase() === f.name.toLowerCase())
      && !confirm(`A student named "${f.name}" is already on the list. Add another one?`)) return;
    const row = { ...f, batch_id: f.batch_id || null, parent_id: f.parent_id || null };
    btn.disabled = true;
    try {
      // After a failed try the child may already be saved: then the next try updates it.
      if (st.id) Object.assign(st, await s.update('students', st.id, row));
      else { Object.assign(st, await s.insert('students', row)); D.students.push(st); }
    } catch (err) { btn.disabled = false; return toast('Could not save: ' + err.message); }
    let note = 'Saved';
    if (fromLead) {
      try { Object.assign(fromLead, await s.update('leads', fromLead.id, { status: 'joined' })); } catch (err) { note = 'Saved. The lead could not be set to "Joined": ' + err.message; }
    }
    D.students.sort((a, b) => a.name.localeCompare(b.name));
    m.close(); toast(note); render();
  };
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!confirm(`Delete ${st.name} and all their attendance, videos and fees? To keep the history, set the status to "left" instead.`)) return;
    try {
      // Their practice video files first (only the head coach may delete files; the rows go with the child).
      if (D.role === 'coach') for (const v of D.videos.filter(x => x.student_id === st.id && x.storage_path)) await s.removeFile(v.storage_path).catch(() => {});
      await s.remove('students', st.id);
      D.students = D.students.filter(x => x.id !== st.id);
      D.attendance = D.attendance.filter(x => x.student_id !== st.id);
      D.videos = D.videos.filter(x => x.student_id !== st.id);
      D.fees = D.fees.filter(x => x.student_id !== st.id);
      m.close(); render();
    } catch (err) { toast('Could not delete: ' + err.message); }
  });
}

function batchForm(b = {}) {
  const editing = Boolean(b.id);
  const m = modal(`
    <h2>${editing ? 'Edit batch' : 'Add batch'}</h2>
    <form class="stack" id="bf">
      <div class="grid2"><div><label>Name</label><input name="name" required value="${esc(b.name || '')}" placeholder="Dawnce Kids"></div>
        <div><label>Level / ages</label><input name="level" value="${esc(b.level || '')}" placeholder="Ages 5-8"></div></div>
      <div><label>Days</label><div class="days-pick">${DAY_NAMES.map((n, i) => `<label><input type="checkbox" name="days" data-group data-num value="${i}" ${(b.days || [1, 2, 3, 4, 5]).includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div></div>
      <div><label>Home workout days (no live class; check-in stays open all day)</label><div class="days-pick">${DAY_NAMES.map((n, i) => `<label><input type="checkbox" name="home_days" data-group data-num value="${i}" ${(b.home_days || []).includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div></div>
      <div><label>What to do on a home workout day</label><input name="home_note" value="${esc(b.home_note || '')}" placeholder="10-minute warm-up, then Monday's routine twice"></div>
      <div class="grid2"><div><label>Start time</label><input type="time" name="start_time" required value="${esc(b.start_time || '06:00')}"></div>
        <div><label>Length (minutes)</label><input type="number" name="duration_min" data-num min="10" max="240" value="${esc(b.duration_min || 30)}"></div></div>
      <div class="grid2"><div><label>Where</label><select name="mode"><option value="online" ${b.mode !== 'offline' ? 'selected' : ''}>Online</option><option value="offline" ${b.mode === 'offline' ? 'selected' : ''}>In studio</option></select></div>
        <div><label>Studio address (in studio)</label><input name="location" value="${esc(b.location || '')}"></div></div>
      <div><label>Class link (Google Meet or Zoom)</label><input name="meet_url" type="url" value="${esc(b.meet_url || '')}" placeholder="https://meet.google.com/…"></div>
      <div class="grid2"><div><label>Monthly fee for this batch (₹)</label><input name="fee" type="number" min="0" data-num value="${esc(b.fee ?? '')}" placeholder="Default: ${esc(money(D.settings.fee_monthly || 0))}">
        <div class="small faint">Empty: the default fee from Settings.</div></div>
        <div><label>Seats (most students)</label><input name="capacity" type="number" min="1" max="500" data-num value="${esc(b.capacity ?? '')}" placeholder="No limit">
        <div class="small faint">The trial form shows "3 seats left" when 5 or fewer are left.</div></div></div>
      <label style="display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" name="active" style="width:auto;min-height:0" ${b.active === false ? '' : 'checked'}> Batch is running</label>
      <div class="row">${editing ? '<button type="button" class="danger" data-del>Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  const form = m.el.querySelector('#bf');
  form.onsubmit = async e => {
    e.preventDefault();
    const f = formData(form);
    if (!f.days?.length) return toast('Pick at least one day.');
    f.days.sort();
    f.home_days = (f.home_days || []).filter(d => f.days.includes(d)).sort(); // a home day must be a class day
    f.home_note = f.home_note || null;
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      if (editing) Object.assign(b, await s.update('batches', b.id, f));
      else D.batches.push(await s.insert('batches', f));
      D.batches.sort((x, y) => x.start_time.localeCompare(y.start_time));
      m.close(); toast('Saved'); render();
    } catch (err) { btn.disabled = false; toast('Could not save: ' + err.message); }
  };
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (active().some(st => st.batch_id === b.id)) return toast('Move its students to another batch first.');
    if (!confirm(`Delete ${b.name}?`)) return;
    try { await s.remove('batches', b.id); D.batches = D.batches.filter(x => x.id !== b.id); m.close(); render(); } catch (err) { toast('Could not delete: ' + err.message); }
  });
}

function leadForm() {
  const m = modal(`
    <h2>Add lead</h2>
    <form class="stack" id="lf">
      <div class="grid2"><div><label>Parent's name</label><input name="name" required></div><div><label>Phone</label><input name="phone" type="tel"></div></div>
      <div class="grid2"><div><label>Child's name</label><input name="child_name"></div><div><label>Child's age</label><input name="child_age" type="number" data-num min="3" max="80"></div></div>
      <div class="grid2"><div><label>Batch wanted</label><select name="preferred_batch"><option value="">Not sure</option>${D.batches.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
        <div><label>Source</label><select name="source">${['Instagram', 'WhatsApp', 'Friend', 'Website', 'Walk-in', 'Other'].map(x => `<option>${x}</option>`).join('')}</select></div></div>
      <div><label>Notes (the family can read them)</label><textarea name="notes"></textarea></div>
      <div class="row"><span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  m.el.querySelector('#lf').onsubmit = async e => {
    e.preventDefault();
    const f = formData(e.target);
    if (!f.name) return toast('Enter a name.');
    if (f.phone) {
      const p = cleanPhone(f.phone);
      if (!p) return toast('Check the phone number: 10 digits, or + and the country code.');
      f.phone = p; // "+91 98765 43210", like the trial form
    }
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try { D.leads.unshift(await s.insert('leads', { ...f, status: 'new', email: '', message: '' })); m.close(); toast('Lead added'); render(); } catch (err) { btn.disabled = false; toast('Could not save: ' + err.message); }
  };
}

function feeForm(fee, markPaid = false) {
  const paid = markPaid || fee.status === 'paid';
  const st = studentById(fee.student_id);
  const m = modal(`
    <h2>${esc(st?.name || '')} · ${fmtMonth(fee.month)}</h2>
    <form class="stack" id="ff">
      <div class="grid2"><div><label>Amount (₹)</label><input name="amount" type="number" data-num min="0" value="${esc(fee.amount ?? '')}"></div>
        <div><label>Status</label><select name="status"><option value="paid" ${paid ? 'selected' : ''}>Paid</option><option value="due" ${!paid && fee.status !== 'waived' ? 'selected' : ''}>Due</option><option value="waived" ${!markPaid && fee.status === 'waived' ? 'selected' : ''}>Waived (no fee this month)</option></select></div></div>
      <div class="grid2"><div><label>Paid on</label><input type="date" name="paid_on" value="${esc(fee.paid_on || today())}"></div>
        <div><label>Method</label><select name="method">${['UPI', 'Cash', 'Bank transfer', 'Card', ''].map(x => `<option value="${x}" ${x === (fee.method || 'UPI') ? 'selected' : ''}>${x || 'Other'}</option>`).join('')}</select></div></div>
      <div class="grid2"><div><label>Reference (UPI ref, cheque no.)</label><input name="reference" maxlength="60" value="${esc(fee.reference || fee.claim_ref || '')}"></div>
        <div><label>Note (the family can read it)</label><input name="note" maxlength="120" value="${esc(fee.note || '')}"></div></div>
      ${fee.receipt_no ? `<div class="small muted">Receipt ${esc(fee.receipt_no)}</div>` : ''}
      <div class="row">${fee.id ? '<button type="button" class="danger" data-del>Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  const form = m.el.querySelector('#ff');
  form.onsubmit = async e => {
    e.preventDefault();
    const f = formData(form);
    if (f.status === 'paid' && !f.paid_on) return toast('Pick the date it was paid.');
    const row = { amount: f.amount || 0, status: f.status, paid_on: f.status === 'paid' ? f.paid_on : null, method: f.status === 'paid' ? f.method : '', reference: f.reference || null, note: f.note || null };
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      // After a failed try the fee may already be saved: then the next try updates it.
      if (fee.id) Object.assign(fee, await s.update('fees', fee.id, row));
      else { Object.assign(fee, await s.insert('fees', { student_id: fee.student_id, month: fee.month, ...row })); D.fees.push(fee); }
      m.close(); toast('Saved'); render();
    } catch (err) { btn.disabled = false; toast('Could not save: ' + err.message); }
  };
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!confirm(`Delete this fee${fee.receipt_no ? ` and its receipt ${fee.receipt_no}` : ''}? To keep it in the accounts, set it to "Waived" instead.`)) return;
    try { await s.remove('fees', fee.id); } catch (err) { return toast('Could not delete: ' + err.message); }
    D.fees = D.fees.filter(x => x.id !== fee.id); m.close(); toast('Fee deleted'); render();
  });
}

// Copies every practice clip that is still stored into a folder the coach picks: one
// folder per child, clips that are already there are skipped. Works in Chrome and Edge.
async function saveVideosToFolder(btn) {
  let dir;
  try { dir = await showDirectoryPicker({ id: 'dawnce-clips', mode: 'readwrite', startIn: 'videos' }); } catch { return; }
  const list = D.videos.filter(v => v.storage_path);
  const label = btn.textContent;
  btn.disabled = true;
  const clean = x => String(x || 'Unknown').replace(/[^\p{L}\p{M}\p{N} _-]+/gu, '').trim() || 'Unknown';
  let saved = 0, there = 0, failed = 0;
  for (const [i, v] of list.entries()) {
    btn.textContent = `Saving ${i + 1} of ${list.length}…`;
    let sub, name;
    try {
      sub = await dir.getDirectoryHandle(`${clean(studentById(v.student_id)?.name)} ${String(v.student_id).slice(0, 4)}`, { create: true });
      name = `${String(v.created_at).slice(0, 10)} ${String(v.id).slice(0, 8)}.${v.storage_path.split('.').pop()}`;
      const old = await sub.getFileHandle(name).then(h => h.getFile(), () => null);
      if (old?.size) { there++; continue; }
      const res = await fetch(await s.mediaUrl(v.storage_path));
      if (!res.ok) throw new Error(res.status);
      const out = await (await sub.getFileHandle(name, { create: true })).createWritable();
      await res.body.pipeTo(out); // only becomes the real file once it is complete
      saved++;
    } catch { failed++; }
  }
  btn.disabled = false; btn.textContent = label;
  toast(`${saved} saved${there ? `, ${there} already there` : ''}${failed ? `, ${failed} failed: try again` : ''}.`);
}
