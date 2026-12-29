// Dawnce mobile app for parents and children. This page is what the Android
// capsule shows. Tabs: Today, Practice, Progress, Me.
import { store, isDemo } from '../lib/store.js?v=202612292247';
import { authScreen, demoBar, toast, modal, $, formData } from '../lib/ui.js?v=202612292247';
import { DEMO_PARENT } from '../lib/demo.js?v=202612292247';
import { CONFIG } from '../config.js?v=202612292247';
import { t, useLang, langSwitch, lang } from '../lib/i18n.js?v=202612292247';
import {
  toMinutes, nowMinutes, esc, today, monthOf, addDays, daysInMonth, runsOn, classState, nextClassDate, fmtDate, fmtMonth, fmtTime,
  fmtWhen, fmtDays, dayName, monthStats, streak, firstName, nextBadge, money, waLink, initials, uid, isHomeDay, setCheckinOpen, checkinOpenMin,
} from '../lib/util.js?v=202612292247';
import { scheduleReminders, scheduleCallReminders, remindersSupported, remindersOn, setReminders } from '../lib/remind.js?v=202612292247';

import { startPush, stopPush, ringStatus, openRingSettings, pushReady, setPushRemind } from '../lib/push.js?v=202612292247';
import { openPay, openReceipt, payable, feeState, PILL, feeLabel } from '../lib/payfees.js?v=202612292247';
import { kidsHome, kidsLocker, kidsStage, kidsMount, dancedDates, STICKERS } from '../lib/kids.js?v=202612292247';
import { playGame, gameOf } from '../lib/games.js?v=202612292247';
import { taskState, taskPath, lockRow, openLocks } from '../lib/tasks.js?v=202612292247';
import { canRecord, openRecorder, shrink, durationOf, VIDEO } from '../lib/video.js?v=202612292247';

useLang();
const root = $('#root');
root.innerHTML = `<div class="auth"><div class="muted">${t('loading')}</div></div>`;
const S = { tab: 'today', month: monthOf(today()), picking: 0 };
let s;
// The sign-in ran out (signed out on another phone, password changed, account
// deleted): the server then refuses with one of these errors.
const signedOut = err => /permission denied|jwt|not authenticated|401/i.test(err?.message || '') || err?.message === t('err.signInAgain');

// Files kept on the phone (sw.js): the next start does not wait for the network.
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- last known data ----------
// The last loaded data stays on this phone, so the app opens with it at once and
// refreshes behind. Removed on sign-out. It is this family's own data only.
const SAVED = 'dawnce-last';
const dropSaved = () => { try { localStorage.removeItem(SAVED); } catch { /* storage blocked */ } };
function readSaved() {
  if (isDemo) return null;
  try {
    const c = JSON.parse(localStorage.getItem(SAVED));
    const key = Object.keys(localStorage).find(k => /^sb-.*-auth-token$/.test(k));
    const uidNow = key && JSON.parse(localStorage.getItem(key))?.user?.id;
    return c?.v === 1 && uidNow && c.session.user.id === uidNow && Date.now() - c.at < 14 * 86400e3 ? c : null;
  } catch { return null; }
}
function save(raw) {
  if (isDemo) return;
  try { localStorage.setItem(SAVED, JSON.stringify({ v: 1, at: Date.now(), session: S.session, raw })); } catch { dropSaved(); }
}

// ---------- game days ----------
// A finished game counts on the screen at once. The day waits on this phone until it is seen in the
// server's list, so a game without internet is not lost. The server takes days up to a week old (supabase/kids.sql).
const WAITING = 'dawnce-days';
const sameDay = (a, b) => a.student_id === b.student_id && a.date === b.date;
let waiting = [], sending = null;
try { waiting = JSON.parse(localStorage.getItem(WAITING)) || []; } catch { /* storage blocked */ }
const setWaiting = list => { waiting = list; try { localStorage.setItem(WAITING, JSON.stringify(list)); } catch { /* storage blocked */ } };
function sendDays() {
  return (sending ||= (async () => {
    for (const d of waiting.filter(x => !x.sent && S.students.some(st => st.id === x.student_id))) {
      try { await s.insert('dance_days', { student_id: d.student_id, date: d.date }); }
      catch (err) { if (!/duplicate|unique/i.test(err.message)) continue; } // no internet: with the next load, or when it is back
      setWaiting(waiting.map(x => (sameDay(x, d) ? { ...x, sent: true } : x)));
    }
  })().finally(() => { sending = null; }));
}

// The app could not start: the sign-in ran out, or there is no internet.
async function startFailed(err) {
  // The sign-in ran out (password changed, long time away): sign in again.
  if (signedOut(err)) {
    await s.signOut().catch(() => {});
    toast(t('err.signInAgain'));
    return showAuth();
  }
  // No internet, or the server did not answer: say so, with a way to try again.
  if (S.early && s) { // keep the last data (the offline bar says why) and try again when the internet is back
    if (navigator.onLine && !S.told) { S.told = true; toast(err.message); }
    const go = () => { removeEventListener('online', go); clearTimeout(id); start(); };
    const id = setTimeout(go, 30000);
    addEventListener('online', go);
    return;
  }
  root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center">
    <p>${t('err.offline')}</p><button data-act="retry">${t('retry')}</button></div></div>`;
  root.onclick = e => { if (e.target.closest('[data-act=retry]')) location.reload(); };
}

// The sign-in ran out while the app was open: start again at the sign-in screen.
// Only when the session is really gone; a single refused request is just shown.
async function signInAgain(err) {
  if (await s.session().catch(() => true)) { if (err) toast(err.message); return; }
  await s.signOut().catch(() => {});
  try { sessionStorage.setItem('dawnce-signin-again', '1'); } catch { /* storage blocked */ }
  location.reload();
}

async function init() {
  const saved = readSaved();
  if (saved) {
    try { S.session = saved.session; useData(saved.raw); render(); S.early = true; } catch (err) { console.warn('saved page not used:', err.message); S.early = false; dropSaved(); }
  }
  // Very slow mobile data: after 20 seconds say so, with "Try again", instead of a
  // "Loading…" that never ends. The app still opens if the data arrives later.
  const slow = setTimeout(() => {
    if (S.early) return; // the last data is on screen
    root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center">
      <p>${t('err.slow')}</p><button data-act="retry">${t('retry')}</button></div></div>`;
    root.onclick = e => { if (e.target.closest('[data-act=retry]')) location.reload(); };
  }, 20000);
  try { await start(); } finally { clearTimeout(slow); }
}

async function start() {
  try { s = await store(); } catch (err) { return startFailed(err); } // the backend's code did not download
  if (S.early) { bind(); listenPush(); } // taps work while the fresh data loads, also a tapped notification or a call's Join
  let sess;
  try { sess = await s.session(); } catch (err) { return startFailed(err); }
  if (!sess) return showAuth();
  if (['coach', 'trainer', 'admin'].includes(sess.profile?.role)) { // the team uses the portal
    root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center">
      <h2>${t('coach.signedIn')}</h2><p class="muted">${t('coach.laptop')}</p>
      <a class="btn" href="../portal/">${t('coach.open')}</a>
      ${isDemo ? `<button class="ghost" data-act="as-parent">${t('coach.asParent')}</button>` : ''}
      <button class="ghost" data-act="signout">${t('signOut')}</button></div></div>`;
    root.onclick = async e => {
      if (e.target.closest('[data-act=signout]')) signOut();
      if (e.target.closest('[data-act=as-parent]')) { await s.signIn(DEMO_PARENT); location.reload(); }
    };
    return;
  }
  S.session = sess;
  try { await loadData(); } catch (err) { return startFailed(err); }
  // Do not redraw under a sheet, a game or a call the family already opened.
  if (!S.early || !document.querySelector('.modal-back, .call, .rec, .lockit, .celebrate')) render();
  if (!S.early) window.scrollTo(0, 0); // the sign-in form may have been scrolled up for the keyboard
  bind();
  remind();
  listenPush();
  checkRing();
}

let pushFor = '';
function listenPush() {
  if (pushFor === S.session.user.id) return; // once per page and person: the next person's sign-in saves the phone for them
  pushFor = S.session.user.id;
  startPush({
    store: s, lang: lang(), remind: remindersOn(),
    onJoin: id => joinFromRing(id),
    onPush: d => { if (d.type === 'call' || d.type === 'end' || d.type === 'scheduled' || d.type === 'soon') refreshCalls(); if (d.type === 'fee') refreshFees(); if (d.type === 'news') s.list('lessons').then(r => { S.lessons = r; if (S.tab === 'practice') render(); }, () => {}); },
    onOpen: what => { if (what === 'fees') openFees(); else if (what === 'practice') openLessons(); else if (what === 'today' && S.tab !== 'today') { S.tab = 'today'; render(); } }, // 'today': reminder and new-call taps (APK 14+)
    onSaved: () => remind(), // the server sends reminders now: clear the phone's own
  });
}

// Join tapped on the ring: fetch the calls (the app may have just opened) and go in.
async function joinFromRing(id) {
  if (document.querySelector('.call')) return;
  if (!S.meetings?.some(m => m.id === id)) await refreshCalls();
  const m = S.meetings?.find(x => x.id === id);
  if (!m) return toast(t('call.ended'));
  if (S.tab !== 'today') { S.tab = 'today'; render(); }
  joinCall(id);
}

// ---------- fees ----------
const feeCtx = () => ({ store: s, settings: S.settings, students: S.students, onDone: refreshFees });
async function refreshFees() {
  try {
    const ids = new Set(S.students.map(st => st.id));
    S.fees = (await s.list('fees', {}, { order: 'month' })).filter(f => ids.has(f.student_id));
    render();
  } catch { /* offline: the next load shows it */ }
}
async function payFees() {
  // Just opened, the app shows the last saved data. Money needs today's fees and payment settings.
  if (!S.fresh) { try { await loadData(); render(); } catch (err) { return toast(err.message); } }
  const due = payable(S.fees);
  if (due.length) openPay(due, feeCtx());
}
function showReceipt(id) {
  const f = S.fees.find(x => x.id === id);
  if (!f) return;
  const st = S.students.find(x => x.id === f.student_id);
  openReceipt(f, { parentName: S.session.profile?.full_name || '', studentName: st?.name || '', settings: S.settings });
}
const feeWhat = list => [...new Set(list.map(f => fmtMonth(f.month)))].join(', ');
// Today: a line at the top when a fee is due (and not already reported as paid).
function feeBanner() {
  const due = payable(S.fees);
  if (!due.length) return '';
  const total = due.reduce((n, f) => n + Number(f.amount), 0);
  const late = due.some(f => feeState(f) === 'overdue');
  return `<div class="card fee-banner ${late ? 'late' : ''}"><div class="grow"><b>${t('fee.banner', { what: feeWhat(due), amount: money(total) })}</b>
    <div class="small muted">${late ? t('fee.state.overdue') : t('fee.dueBy', { date: fmtDate(due[0].due_on || today()) })}</div></div>
    <button class="small" data-act="pay">${t('fee.payNow')}</button></div>`;
}
function feeDueCard() {
  const due = payable(S.fees);
  if (!due.length) return '';
  const total = due.reduce((n, f) => n + Number(f.amount), 0);
  return `<div class="card fee-banner"><div class="grow"><b>${money(total)}</b><div class="small muted">${feeWhat(due)}</div></div>
    <button data-act="pay">${t('fee.payAll', { amount: money(total) })}</button></div>`;
}
// A fee notification was tapped: show the Fees part of the Me tab.
// A "new lesson" notification was tapped: Practice, with the lessons fetched fresh.
async function openLessons() {
  S.lessons = await s.list('lessons').catch(() => S.lessons || []);
  S.tab = 'practice'; render(); window.scrollTo(0, 0);
}

function openFees() {
  S.tab = 'me'; render();
  requestAnimationFrame(() => document.getElementById('fees')?.scrollIntoView({ block: 'start' }));
  refreshFees();
}

// Me tab: say so when this phone cannot ring for calls. Shown again only when
// it changed, so the card also goes away once the parent turned the setting on.
async function checkRing() {
  const st = await ringStatus();
  const off = !!st && (!st.notifications || !st.fullScreen);
  if (off === !!S.ringOff) return;
  S.ringOff = off;
  if (S.tab === 'me' && S.students?.length) render();
}

// Phone reminders for this family's batches (Android app only). Once the
// push token is saved the server sends them (supabase/remind.sql) and the
// phone's own ones are cleared, so nobody gets two.
function remind() {
  const server = pushReady();
  const mine = S.batches.filter(b => b.active !== false && S.students.some(st => st.batch_id === b.id && st.status === 'active'));
  scheduleReminders(mine, { openMin: S.settings.checkin_open_min ?? 30, programName: CONFIG.programName, timeZone: CONFIG.timeZone, server });
  scheduleCallReminders(S.meetings, { timeZone: CONFIG.timeZone, server });
}

function showAuth() {
  dropSaved(); S.early = false;
  S.out = true; // the timers of the page before this one must not draw over the form
  // Back here because the sign-in ran out while the app was open (signInAgain): say why.
  try { if (sessionStorage.getItem('dawnce-signin-again')) { sessionStorage.removeItem('dawnce-signin-again'); toast(t('err.signInAgain')); } } catch { /* storage blocked */ }
  // After sign-in, go straight on to load the data: a full page reload here
  // cost about 2 seconds on a 2 GB phone.
  authScreen(root, s, { audience: 'parent', demoEmail: DEMO_PARENT, onDone: () => { S.out = false; root.onclick = null; root.onsubmit = null; root.innerHTML = `<div class="auth"><div class="muted">${t('loading')}</div></div>`; init(); } });
}

async function loadData() {
  const uidMe = S.session.user.id;
  // One round of requests: the access rules already limit attendance, videos
  // and fees to this parent's children, so we need not wait for the child list.
  // (A slow phone on mobile data pays for every extra round trip.)
  const [students, batches, announcements, settings, attendance, videos, fees, meetings, invites, lessons, danceDays, tasks] = await Promise.all([
    s.list('students', { parent_id: uidMe }, { order: 'name', asc: true }),
    s.list('batches', {}, { order: 'start_time', asc: true }),
    s.list('announcements'),
    s.getSettings('app'),
    s.list('attendance', {}, { order: 'date' }),
    s.list('videos'),
    s.list('fees', {}, { order: 'month' }),
    s.list('meetings', {}, { order: 'starts_at', asc: true }),
    s.list('meeting_invites', {}, { order: null }),
    s.list('lessons').catch(() => S.lessons || []), // older backends have no lessons yet
    s.list('dance_days', {}, { order: 'date' }).catch(() => null),
    s.list('tasks', {}, { order: 'pos', asc: true }).catch(() => S.tasks || []), // only the open ones: the server hides the rest
  ]);
  if (danceDays) setWaiting(waiting.filter(d => d.date >= addDays(today(), -7) && !danceDays.some(x => sameDay(x, d))));
  const raw = { students, batches, announcements, settings, attendance, videos, fees, meetings, invites, lessons, danceDays: danceDays || S.danceDays || [], tasks };
  useData(raw);
  S.fresh = true;
  save(raw);
  sendDays();
}

function useData({ students, batches, announcements, settings, attendance, videos, fees, meetings, invites, lessons, danceDays = [], tasks = [] }) {
  S.danceDays = [...danceDays, ...waiting.filter(d => !danceDays.some(x => sameDay(x, d)))];
  setMeetings(meetings, invites);
  S.lessons = lessons;
  S.tasks = tasks;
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

// ---------- video calls ----------

const LIVE_MS = 4 * 3600e3;
const isLive = m => m.status === 'live' && Date.parse(m.live_at || m.starts_at) > Date.now() - LIVE_MS;
const isUpcoming = m => m.status === 'scheduled' && Date.parse(m.starts_at) + m.duration_min * 60000 > Date.now();
const kidsIn = m => S.students.filter(st => S.invites.some(i => i.meeting_id === m.id && i.student_id === st.id) || (m.kind === 'batch' && m.batch_id && st.batch_id === m.batch_id));
const callSig = () => JSON.stringify(S.meetings.map(m => [m.id, m.status, m.starts_at, m.title]));

/** Keeps the call list; returns true when it changed. Buzzes when a call goes live while the app is open. */
function setMeetings(meetings, invites) {
  const before = S.meetings ? callSig() : null;
  const wasLive = new Set((S.meetings || []).filter(isLive).map(m => m.id));
  S.meetings = meetings.filter(m => m.status !== 'ended');
  S.invites = invites;
  if (before === null) return true;
  if (S.meetings.some(m => isLive(m) && !wasLive.has(m.id))) navigator.vibrate?.([200, 100, 200]);
  return before !== callSig();
}

let callFetch = null;
function refreshCalls() {
  if (S.out) return;
  return (callFetch ||= (async () => {
    try {
      const [meetings, invites] = await Promise.all([s.list('meetings', {}, { order: 'starts_at', asc: true }), s.list('meeting_invites', {}, { order: null })]);
      if (!setMeetings(meetings, invites)) return;
      remind();
      if (S.tab === 'today' && !$('.modal-back') && !$('.celebrate') && !$('.lockit')) render();
    } catch { /* offline: keep what is shown */ } finally { callFetch = null; }
  })());
}

// which: 'now' = live and today's calls (the child's Home), 'later' = the rest (Grown-ups), '' = all.
function callCards(which = '') {
  const isToday = m => today(new Date(m.starts_at)) === today();
  const live = which === 'later' ? [] : S.meetings.filter(isLive);
  const next = S.meetings.filter(m => isUpcoming(m) && (!which || isToday(m) === (which === 'now'))).slice(0, 2);
  const names = m => kidsIn(m).map(st => esc(st.name)).join(', ');
  if (live.length) import('../lib/call.js?v=202612292247').then(c => c.preloadCall()).catch(() => {});
  return live.map(m => `
    <div class="card call-card">
      <div class="row"><span class="live-dot"></span><b>${t('call.live')}</b></div>
      <h2 class="serif mid">${esc(m.title)}</h2>
      ${names(m) ? `<div class="muted small">${t('call.forKids', { names: names(m) })}</div>` : ''}
      <button class="call-join" data-act="join-call" data-meeting="${m.id}">${iconCam()}${t('call.joinNow')}</button>
    </div>`).join('') + next.map(m => `
    <div class="card call-next">
      <div class="call-next-icon">${iconCam()}</div>
      <div class="grow"><div class="muted small">${t('call.upcoming')}</div><b>${esc(m.title)}</b>
        <div class="small">${fmtWhen(m.starts_at)} · ${t('minutes', { n: m.duration_min })}</div></div>
    </div>`).join('');
}

async function joinCall(id) {
  const m = S.meetings.find(x => x.id === id);
  if (!m) return;
  const { openCall } = await import('../lib/call.js?v=202612292247');
  await openCall({ meeting: { ...m }, store: s, role: 'family' });
  refreshCalls();
}
const batchOf = st => S.batches.find(b => b.id === st?.batch_id);

// ---------- layout ----------

// The kids' look (lib/kids.js) is for children up to 12; the family can choose the other look in Me.
const LOOK = 'dawnce-look';
const lookChoice = () => { try { return localStorage.getItem(LOOK) || ''; } catch { return ''; } };
const kidsLook = () => (lookChoice() ? lookChoice() === 'kids' : (child()?.age ? child().age <= 12 : child()?.name !== S.session.profile?.full_name)); // no age: a child, unless the account holder is the dancer
function kidCtx() {
  const st = child(), b = batchOf(st), td = today(), state = classState(b);
  const on = !!b && st.status !== 'paused' && b.active !== false;
  return {
    st, attendance: S.attendance, videos: S.videos, danceDays: S.danceDays || [], starsHtml, monthName: fmtMonth(monthOf(today())),
    cls: { today: on && runsOn(b, td), open: on && state === 'open', over: state === 'after', home: on && isHomeDay(b, td), time: b ? fmtTime(b.start_time) : '' },
    live: childCalls(), task: tasksOf(st).open, locks: locksOf(st),
    feedback: S.videos.filter(v => v.student_id === st.id && v.status === 'reviewed').sort((a, c) => (c.reviewed_at || '').localeCompare(a.reviewed_at || ''))[0],
  };
}
const childCalls = () => callCards('now');
const tasksOf = st => taskState(st, S);
const locksOf = st => lockRow(tasksOf(st), openLocks(st, S.videos));
const needsParent = () => payable(S.fees).length > 0;

function render() {
  if (S.closed || S.out) return; // the account was just deleted, or the sign-in form is shown: keep that
  if (!S.students.length) return renderWaiting();
  const tabs = [['today', t('tab.today'), iconSun], ['practice', t('tab.practice'), iconCam], ['progress', t('tab.progress'), iconStar], ['me', t('tab.me'), iconUser]];
  const kids = kidsLook();
  document.documentElement.classList.toggle('kids-look', kids);
  if (kids) { tabs[0][1] = t('kid.tabHome'); tabs[1][1] = t('kid.tabShow'); tabs[2][1] = t('kid.tabLocker'); tabs[3][1] = t('kid.tabMe'); }
  const view = kids && S.tab === 'today' ? childSwitcher() + kidsHome(kidCtx())
    : kids && S.tab === 'progress' ? childSwitcher() + kidsLocker(kidCtx())
    : (kids && S.tab === 'me' ? feeBanner() + callCards('later') + newsCards() + weekLine() : '') + views[S.tab]();
  root.innerHTML = `
    ${demoBar(async () => { await s.reset(); location.reload(); })}
    <main class="screen" id="screen">${view}</main>
    <nav class="tabbar">${tabs.map(([k, label, icon]) => `
      <button class="tab ${S.tab === k ? 'on' : ''}" data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${icon()}<span>${label}</span>${kids && k === 'me' && needsParent() ? '<i class="alert"></i>' : ''}</button>`).join('')}
    </nav>`;
  if (kids) { kidsMount(root, S.tab, S.childId); if (S.tab === 'progress') loadTeam(); }
  else if (S.tab === 'progress') loadLeaderboard();
}

// For the parent: how the week went, per child.
function weekLine() {
  const td = today();
  return `<div class="card">${S.students.map(st => {
    const n = [...dancedDates({ ...kidCtx(), st })].filter(d => d > addDays(td, -7) && d <= td).length;
    return `<div>${t(n === 1 ? 'kid.weekParent1' : 'kid.weekParentN', { name: `<b>${esc(firstName(st.name))}</b>`, n })}</div>`;
  }).join('')}</div>`;
}

const newsCards = () => S.announcements.slice(0, 2).map(a => `<div class="card"><div class="muted small">${fmtDate(a.created_at)}</div><h3 style="margin:4px 0 6px">${esc(a.title)}</h3><p class="pre">${esc(a.body)}</p></div>`).join('');

// Kids: what the whole class danced together this month, instead of a ranking.
async function loadTeam() {
  const el = $('#team-n'), st = child();
  if (!st?.batch_id) { el.closest('.card').remove(); return; }
  try { el.textContent = (await s.leaderboard(st.batch_id, monthOf(today()))).reduce((n, r) => n + r.videos + r.classes, 0); } catch { el.closest('.card')?.remove(); }
}

function playToday() {
  const st = child(), day = { student_id: st.id, date: today() }; // the child and the day the game was started
  const danced = () => dancedDates({ ...kidCtx(), st }).size;
  playGame(gameOf(day.date), { date: day.date, onDone: async () => {
    const before = danced();
    if (!S.danceDays.some(d => sameDay(d, day))) { S.danceDays.push(day); setWaiting([...waiting, day]); }
    sendDays();
    render();
    const now = danced();
    const won = now > before && STICKERS.includes(now);
    (await import('../lib/dancer.js?v=202612292247')).celebrate({ title: t(won ? 'kid.newSticker' : 'kid.great'), sub: t(won ? 'kid.inLocker' : 'kid.greatSub', { name: firstName(st.name) }), ms: won ? 3400 : 2600 });
  } });
}

function childSwitcher() {
  if (S.students.length < 2) return '';
  return `<div class="kids">${S.students.map(st => `
    <button class="kid ${st.id === S.childId ? 'on' : ''}" data-child="${st.id}" aria-pressed="${st.id === S.childId}">${esc(st.name)}</button>`).join('')}</div>`;
}

// Signed up, but no child linked yet. The language switch and "Delete my account"
// are here too: a parent whose child is never added must still be able to delete
// the account inside the app (Google Play).
function renderWaiting() {
  const p = S.session.profile || {};
  const wa = waLink(S.settings.coach_whatsapp, t('wait.wa', { who: p.full_name || S.session.user.email }));
  root.innerHTML = `
    ${demoBar(async () => { await s.reset(); location.reload(); })}
    <main class="screen"><div class="hello"><div class="muted small">${p.full_name ? t('wait.welcomeName', { name: esc(p.full_name) }) : t('wait.welcome')}</div>
      <h1 class="serif big">${t('wait.title')}</h1></div>
      <div class="card stack">
        <p>${t('wait.body')}</p>
        ${wa ? `<a class="btn" href="${esc(wa)}" target="_blank" rel="noopener">${t('wait.message')}</a>` : ''}
        <button class="ghost" data-act="refresh">${t('wait.refresh')}</button>
      </div>
      <div style="margin-top:24px;text-align:center"><button class="link" data-act="signout">${t('signOut')}</button></div>
      <div class="lang-row" style="margin-top:12px">${langSwitch('ghost wide')}</div>
      <p class="small center" style="margin-top:16px"><a class="faint" href="../privacy/" target="_blank" rel="noopener">${t('privacy')}</a> · <button class="link small faint" data-act="delete-account">${t('del.link')}</button></p>
    </main>`;
}

// ---------- Today ----------

const views = {
  today() {
    const st = child();
    const b = batchOf(st);
    const td = today();
    const state = classState(b);
    const done = S.attendance.find(a => a.student_id === st.id && a.date === td && a.status === 'present');
    const ms = monthStats(st.id, monthOf(td), S.attendance, S.videos, S.settings); // "this month", whatever month Progress shows
    const strk = streak(st.id, b, S.attendance);
    const nb = nextBadge(ms.videos, S.settings);
    const batchCall = b && S.meetings.find(m => isLive(m) && m.kind === 'batch' && m.batch_id === b.id);
    const lastFb = S.videos.filter(v => v.student_id === st.id && v.status === 'reviewed').sort((a, c) => (c.reviewed_at || '').localeCompare(a.reviewed_at || ''))[0];
    const hour = Number(new Date().toLocaleString('en-GB', { timeZone: CONFIG.timeZone, hour: '2-digit', hourCycle: 'h23' }));
    const greet = t(hour < 12 ? 'greet.morning' : hour < 17 ? 'greet.afternoon' : 'greet.evening');

    const meet = b?.mode === 'online' ? webUrl(b.meet_url) : '';

    let classCard;
    if (!b) classCard = `<div class="card"><p class="muted">${t('today.noBatch', { name: esc(st.name) })}</p></div>`;
    // A paused child or a stopped batch has no class to check in to (the database refuses it too).
    else if (st.status === 'paused' || b.active === false) classCard = `<div class="card"><p class="muted">${st.status === 'paused' ? t('today.paused', { name: esc(st.name) }) : t('today.batchOff', { batch: esc(b.name) })}</p></div>`;
    else if (state === 'open' && isHomeDay(b, td)) classCard = `
      <div class="card class-card live">
        <div class="row spread"><span class="pill solid">${t('today.homePill')}</span><span class="muted small">${t('today.noLive')}</span></div>
        <h2 class="serif mid">${esc(b.name)}</h2>
        <p>${esc(b.home_note || t('today.homeNote'))}</p>
        ${done ? `<div class="checked">${t('today.didWorkout', { name: esc(st.name) })}</div>` : `<button class="checkin" data-act="checkin">${t('today.weDid')}</button>`}
      </div>`;
    else if (state === 'open') classCard = `
      <div class="card class-card live">
        <div class="row spread"><span class="pill solid">${t('today.classOn')}</span><span class="muted small">${fmtTime(b.start_time)} · ${t('minutes', { n: b.duration_min })}</span></div>
        <h2 class="serif mid">${esc(b.name)}</h2>
        ${done ? `<div class="checked">${t('today.checkedIn', { name: esc(st.name) })}</div>` : `<button class="checkin" data-act="checkin">${t('today.imHere')}</button>`}
        ${batchCall ? `<button class="ghost wide" data-act="join-call" data-meeting="${batchCall.id}">${t('today.join')}</button>` : meet ? `<a class="btn ghost wide" href="${esc(meet)}" target="_blank" rel="noopener">${t('today.join')}</a>` : b.location ? `<div class="muted small">${t('today.at', { place: esc(b.location) })}</div>` : ''}
      </div>`;
    else {
      const nd = nextClassDate(b);
      const when = nd === td ? t('today.today') : nd === addDays(td, 1) ? t('today.tomorrow') : nd ? fmtDate(nd, { weekday: 'long', day: 'numeric', month: 'short' }) : '';
      classCard = `
      <div class="card class-card">
        <div class="row spread"><span class="pill">${state === 'after' && done ? t('today.attended') : t('today.next')}</span><span class="muted small">${esc(b.mode === 'online' ? t('mode.online') : t('mode.studio'))}</span></div>
        <h2 class="serif mid">${when ? esc(when) : t('today.noClass')}</h2>
        ${nd === td && state === 'before' ? `<div class="countdown">${t('today.startsIn', { time: untilText(toMinutes(b.start_time) - nowMinutes()) })}</div>` : ''}
        ${nd ? `<div class="muted">${fmtTime(b.start_time)} · ${esc(b.name)}${isHomeDay(b, nd) ? t('today.homeSuffix') : ''}</div><div class="small faint" style="margin-top:6px">${t('today.opens', { n: checkinOpenMin() })}</div>` : ''}
      </div>`;
    }

    return `
      ${callCards()}
      ${feeBanner()}
      ${childSwitcher()}
      <div class="hello"><div class="muted small">${greet}</div><h1 class="serif big">${esc(st.name)}</h1></div>
      ${classCard}
      <div class="stats">
        <div class="stat"><b>${strk}</b><span>${t('stat.streak')}</span></div>
        <div class="stat"><b>${ms.classes}</b><span>${t('stat.classes')}</span></div>
        <div class="stat"><b>${ms.videos}</b><span>${t('stat.videos')}</span></div>
      </div>
      <button class="card badge-strip" data-tab="progress">
        ${badgeMedal(ms.badge, 44)}
        <div class="grow" style="text-align:left">
          <div><b>${ms.badge ? t('today.badgeMonth', { badge: badgeName(ms.badge) }) : t('today.noBadge')}</b></div>
          <div class="muted small">${nb ? t(nb.left === 1 ? 'today.more1' : 'today.moreN', { n: nb.left, badge: badgeName(nb) }) : t('today.top')}</div>
        </div><span class="muted" aria-hidden="true">›</span>
      </button>
      ${taskStrip(st)}
      ${lastFb ? `<div class="card"><div class="row spread"><span class="muted small">${t('today.feedback', { date: fmtDate(lastFb.reviewed_at) })}</span>${starsHtml(lastFb.stars)}</div>
        <p class="quote serif">“${esc(lastFb.feedback || t('today.wellDone'))}”</p><div class="small faint">${esc(lastFb.note || '')}</div></div>` : ''}
      ${newsCards()}
    `;
  },

  // ---------- Practice ----------
  practice() {
    const st = child();
    const vids = S.videos.filter(v => v.student_id === st.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const kids = kidsLook();
    const state = tasksOf(st);
    const choose = `<label class="btn ghost ${kids && !state.open ? 'choose' : 'grow'}" style="margin:0">${t('practice.choose')}<input type="file" accept="video/*" class="hidden" data-pick></label>`;
    const record = (attrs, inner) => (canRecord() ? `<button ${attrs} data-act="record">${inner}</button>` : `<label ${attrs}>${inner}<input type="file" accept="video/*" capture="user" class="hidden" data-pick></label>`);
    return `
      ${childSwitcher()}
      ${kids ? '' : `<div class="hello"><div class="muted small">${t('practice.whose', { name: esc(st.name) })}</div><h1 class="serif big">${t('practice.title')}</h1></div>`}
      ${taskPath(state, monthOf(today()), S.settings.tasks_prize)}
      ${state.open ? `<h3 class="section">${t('task.other')}</h3><div class="row">${record('class="btn ghost grow" style="margin:0"', t('practice.record'))}${choose}</div>` // so nobody records a free dance and waits for the next task
        : kids ? kidsStage(record) + choose : `<div class="card stack">
        <p>${t('practice.intro')}</p>
        <div class="row">
          ${record('class="btn grow" style="margin:0"', t('practice.record'))}
          ${choose}
        </div>
      </div>`}
      ${learnList(st)}
      <h3 class="section">${t('practice.sent')}</h3>
      ${vids.length ? vids.map(v => `
        <div class="card video-item">
          <button class="play" data-play="${v.id}" aria-label="${t('practice.play')}">${iconPlay()}</button>
          <div class="grow">
            <div class="row spread"><b>${fmtDate(v.created_at, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
              ${v.status === 'reviewed' ? starsHtml(v.stars) : `<span class="pill warn">${t('practice.waiting')}</span>`}</div>
            ${v.note ? `<div class="muted small">${esc(v.note)}</div>` : ''}
            ${v.feedback ? `<div class="fb">“${esc(v.feedback)}”</div>` : ''}
          </div>
        </div>`).join('') : `<div class="empty">${t('practice.empty')}</div>`}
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
        <button class="ghost small" data-month="-1" aria-label="${t('progress.prev')}">‹</button>
        <h2 class="serif mid">${fmtMonth(S.month)}</h2>
        <button class="ghost small" data-month="1" ${isNow ? 'disabled' : ''} aria-label="${t('progress.next')}">›</button>
      </div>
      <div class="card medal-card">
        ${badgeMedal(ms.badge, 92)}
        <h2 class="serif mid">${ms.badge ? badgeName(ms.badge) : t('progress.keepGoing')}</h2>
        <div class="muted">${t('progress.points', { n: ms.points })} · ${t(ms.videos === 1 ? 'count.video1' : 'count.videoN', { n: ms.videos })} · ${t(ms.classes === 1 ? 'count.class1' : 'count.classN', { n: ms.classes })}</div>
        ${isNow ? `<div class="bar"><i style="width:${pct}%"></i></div>
        <div class="small muted">${nb ? t('progress.of', { n: ms.videos, need: nb.need, badge: badgeName(nb) }) : t('progress.topBadge')}</div>` : ''}
        <div class="ladder">
          ${[['silver', S.settings.badge_silver], ['gold', S.settings.badge_gold], ['platinum', S.settings.badge_platinum]].map(([k, n]) => `
            <div class="${ms.videos >= n ? 'got' : ''}">${badgeMedal({ key: k }, 26)}<span>${t('badge.' + k)}</span><small>${t('count.videoN', { n })}</small></div>`).join('')}
        </div>
        ${ms.badge ? `<button class="wide" style="margin-top:14px" data-act="share-badge">${t('share.badge')}</button>` : ''}
      </div>
      ${isNow ? locksOf(st) : ''}
      <h3 class="section">${t('progress.attendance')}</h3>
      <div class="card">${calendar(st, b)}
        <div class="row small muted" style="margin-top:10px;gap:14px"><span><i class="dot p"></i>${t('cal.attended')}</span><span><i class="dot m"></i>${t('cal.missed')}</span><span><i class="dot f"></i>${t('cal.coming')}</span></div>
      </div>
      <h3 class="section">${t('progress.topDancers', { batch: esc(b?.name || t('progress.theBatch')) })}</h3>
      <div class="card" id="board"><div class="muted small">${t('loading')}</div></div>
      <p class="small faint" style="margin-top:10px">${t('progress.rule', { a: S.settings.points_attendance, v: S.settings.points_video, s: S.settings.points_star })}${tasksOf(st).any && S.settings.points_tasks ? ' ' + t('task.points', { n: S.settings.tasks_goal, p: S.settings.points_tasks }) : ''}</p>
    `;
  },

  // ---------- Me ----------
  me() {
    const p = S.session.profile || {};
    const wa = waLink(S.settings.coach_whatsapp, t('me.waHi'));
    const thisMonth = monthOf(today());
    return `
      <div class="hello"><div class="muted small">${esc(S.session.user.email)}</div><h1 class="serif big">${esc(p.full_name || t('me.account'))}</h1></div>
      <h3 class="section">${t(S.students.some(st => Number(st.age) >= 18) ? 'me.dancers' : 'me.children')}</h3>
      ${S.students.map(st => {
        const b = batchOf(st);
        const fee = S.fees.find(f => f.student_id === st.id && f.month === thisMonth);
        return `<div class="card row">
          <div class="avatar">${esc(initials(st.name))}</div>
          <div class="grow"><b>${esc(st.name)}</b>${st.age ? `<span class="muted"> · ${t('me.age', { n: st.age })}</span>` : ''}
            <div class="muted small">${b ? `${esc(b.name)} · ${fmtDays(b.days)} · ${fmtTime(b.start_time)}` : t('me.noBatch')}</div></div>
          ${fee ? `<span class="pill ${PILL[feeState(fee)]}">${['due', 'overdue'].includes(feeState(fee)) ? t('fee.dueAmount', { amount: money(fee.amount) }) : feeLabel(fee)}</span>` : ''}
        </div>`;
      }).join('')}
      <h3 class="section" id="fees">${t('me.fees')}</h3>
      ${feeDueCard()}
      <div class="card">${S.fees.length ? `<table class="mini fees-t"><tbody>${[...S.fees].sort((a, b) => b.month.localeCompare(a.month)).slice(0, 24).map(f => `
        <tr><td>${fmtMonth(f.month)}<div class="small faint">${esc((S.students.find(st => st.id === f.student_id)?.name || '').split(' ')[0])}</div></td><td>${money(f.amount)}</td>
        <td class="r"><span class="pill ${PILL[feeState(f)]}">${feeLabel(f)}</span>${f.status === 'paid' && f.receipt_no ? `<div><button class="link small" data-receipt="${f.id}">${t('fee.receipt')}</button></div>` : ''}</td></tr>`).join('')}</tbody></table>
        ${S.fees.some(f => feeState(f) === 'claimed') ? `<div class="small muted" style="margin-top:8px">${t('fee.claimedNote')}</div>` : ''}` : `<div class="muted">${t('me.noFees')}</div>`}</div>
      <h3 class="section">${t('me.privacy')}</h3>
      <div class="card stack">
        <div class="small muted">${p.consent_at ? t('me.agreed', { date: fmtDate(p.consent_at.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('me.privacyInfo')}</div>
        <label class="tick"><input type="checkbox" data-media ${p.media_ok ? 'checked' : ''}> <span>${t('me.mediaOk')}</span></label>
      </div>
      ${S.ringOff ? `<div class="card ring-off"><div>${t('push.off')}</div><button class="small" data-act="ring-fix">${t('push.fix')}</button></div>` : ''}
      ${remindersSupported() ? `<h3 class="section">${t('me.reminders')}</h3>
      <div class="card"><label class="tick"><input type="checkbox" data-remind ${remindersOn() ? 'checked' : ''}> <span>${t('me.remind', { n: S.settings.checkin_open_min ?? 30 })}</span></label></div>` : ''}
      <div class="stack" style="margin-top:20px">
        <a class="btn ghost wide" href="${esc('https://wa.me/?text=' + encodeURIComponent(t(S.students.every(st => Number(st.age) >= 18) ? 'me.inviteTextSelf' : 'me.inviteText', { program: CONFIG.programName, brand: CONFIG.brandName, url: new URL('../enroll/?src=friend', location.href).href })))}" target="_blank" rel="noopener">${t('me.invite')}</a>
        ${wa ? `<a class="btn ghost wide" href="${esc(wa)}" target="_blank" rel="noopener">${t('me.message')}</a>` : ''}
        <button class="ghost wide" data-act="look">${t(kidsLook() ? 'kid.lookClassic' : 'kid.lookKids')}</button>
        <button class="ghost wide" data-act="signout">${t('signOut')}</button>
        <div class="lang-row">${langSwitch('ghost wide')}</div>
      </div>
      <p class="small faint" style="text-align:center;margin-top:24px">${t('me.by', { program: esc(CONFIG.programName), brand: esc(CONFIG.brandName) })}${isDemo ? t('me.demo') : ''}</p>
      <p class="small center" style="margin-top:8px"><a class="faint" href="../privacy/" target="_blank" rel="noopener">${t('privacy')}</a> · <button class="link small faint" data-act="delete-account">${t('del.link')}</button></p>
    `;
  },
};

function calendar(st, b) {
  const days = daysInMonth(S.month);
  const first = new Date(S.month + '-01T00:00:00Z').getUTCDay();
  const td = today();
  const present = new Set(S.attendance.filter(a => a.student_id === st.id && a.status === 'present').map(a => a.date));
  let cells = [0, 1, 2, 3, 4, 5, 6].map(d => `<div class="cal-h">${dayName(d, true)}</div>`).join('') + '<div></div>'.repeat(first);
  for (let d = 1; d <= days; d++) {
    const date = `${S.month}-${String(d).padStart(2, '0')}`;
    const cls = present.has(date) ? 'p' : b && runsOn(b, date) && date >= (st.joined_on || '') ? (date < td ? 'm' : 'f') : '';
    cells += `<div class="cal-d ${cls} ${date === td ? 'today' : ''}">${d}</div>`;
  }
  return `<div class="cal">${cells}</div>`;
}

async function loadLeaderboard() {
  const st = child();
  const el = $('#board');
  if (!el || !st?.batch_id) { if (el) el.innerHTML = `<div class="muted">${t('lb.noBatch')}</div>`; return; }
  try {
    const rows = (await s.leaderboard(st.batch_id, S.month)).slice(0, 10);
    const mine = new Set(S.students.map(x => x.id));
    el.innerHTML = rows.length ? rows.map((r, i) => `
      <div class="lb ${mine.has(r.student_id) ? 'me' : ''}"><span class="rank">${i + 1}</span><span class="grow">${esc(r.first_name)}</span><b>${r.points}</b><span class="muted small">${t('lb.pts')}</span></div>`).join('')
      : `<div class="muted">${t('lb.none')}</div>`;
  } catch (err) { el.innerHTML = `<div class="muted small">${t('lb.fail', { err: esc(err.message) })}</div>`; }
}

// ---------- actions ----------

let bound = false;
function bind() {
  if (bound) return; // listeners are added once per page
  bound = true;
  root.addEventListener('click', async e => {
    const tg = e.target;
    const tab = tg.closest('[data-tab]')?.dataset.tab;
    if (tab) { S.tab = tab; render(); window.scrollTo(0, 0); return; }
    const ch = tg.closest('[data-child]')?.dataset.child;
    if (ch) { S.childId = ch; localStorage.setItem('dawnce-child', ch); render(); return; }
    const m = tg.closest('[data-month]')?.dataset.month;
    if (m) {
      const [y, mo] = S.month.split('-').map(Number);
      const d = new Date(Date.UTC(y, mo - 1 + Number(m), 1));
      const next = d.toISOString().slice(0, 7);
      if (next <= monthOf(today())) { S.month = next; render(); }
      return;
    }
    const play = tg.closest('[data-play]')?.dataset.play;
    if (play) return playVideo(play);
    const lesson = tg.closest('[data-lesson]')?.dataset.lesson;
    if (lesson) return playLesson(lesson);
    const task = tg.closest('[data-task]')?.dataset.task;
    if (task) return openTask(task);
    const locked = tg.closest('[data-locked]');
    if (locked) return sayLocked(locked);
    const act = tg.closest('[data-act]')?.dataset.act;
    if (act === 'task') return openTask(tasksOf(child()).open?.task.id);
    if (act === 'play') return playToday();
    if (act === 'look') { try { localStorage.setItem(LOOK, kidsLook() ? 'classic' : 'kids'); } catch { /* storage blocked */ } S.tab = 'today'; render(); window.scrollTo(0, 0); return; }
    if (act === 'checkin') return checkIn(tg.closest('button'));
    if (act === 'pay') return payFees();
    const rc = tg.closest('[data-receipt]')?.dataset.receipt;
    if (rc) return showReceipt(rc);
    if (act === 'record') { const f = await openRecorder({ title: t('practice.whose', { name: child().name }) }); if (f) sendVideo(f); return; }
    if (act === 'signout') return signOut();
    if (act === 'delete-account') return deleteAccountFlow();
    if (act === 'share-badge') {
      const st = child();
      const ms = monthStats(st.id, S.month, S.attendance, S.videos, S.settings);
      if (!ms.badge) return;
      const btn = tg.closest('button'); btn.disabled = true;
      try {
        const { shareBadge } = await import('../lib/badgecard.js?v=202612292247');
        if (await shareBadge({ name: st.name.trim().split(/\s+/)[0], badgeKey: ms.badge.key, month: S.month, videos: ms.videos }) === 'saved') toast(t('share.saved'));
      } catch (err) { toast(err.message); }
      btn.disabled = false;
      return;
    }
    if (act === 'ring-fix') return openRingSettings(); // checkRing() looks again when the parent comes back
    if (act === 'join-call') return joinCall(tg.closest('[data-meeting]').dataset.meeting);
    if (act === 'refresh') {
      const btn = tg.closest('button');
      btn.disabled = true;
      try {
        await loadData();
        render();
        if (!S.students.length) toast(t('wait.notYet'));
      } catch (err) {
        btn.disabled = false;
        if (signedOut(err)) signInAgain(err); else toast(err.message);
      }
    }
  });
  // Back in the app (phone unlocked, tab shown): fetch new feedback and re-check the class state.
  let lastLoad = Date.now();
  // Say so when the phone is offline, instead of letting taps fail one by one.
  const offBar = Object.assign(document.createElement('div'), { className: 'offline-bar', textContent: t('net.offline') });
  document.body.append(offBar);
  const showNet = () => { offBar.hidden = navigator.onLine; };
  addEventListener('offline', showNet);
  addEventListener('online', () => { showNet(); sendDays(); });
  showNet();
  s.onMeetings(() => refreshCalls());
  setInterval(() => { if (!document.hidden) refreshCalls(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshCalls(); checkRing(); } });
  document.addEventListener('visibilitychange', async () => {
    // Coming back from the camera or gallery: do not re-render, or the picked file is lost.
    // In a video call: no reload, its pictures need the mobile data more.
    if (S.out || document.hidden || $('.modal-back') || $('.rec') || $('.call') || $('.lockit') || Date.now() - S.picking < 600000 || Date.now() - lastLoad < 20000) return;
    lastLoad = Date.now();
    try { await loadData(); render(); } catch (err) { if (signedOut(err)) signInAgain(); /* else offline: keep what is shown */ }
  });
  setInterval(() => { if (!document.hidden && !$('.modal-back') && !$('.call') && !$('.lockit') && S.tab === 'today') render(); }, 60000);
  root.addEventListener('click', e => { if (e.target.closest('label')?.querySelector('[data-pick]')) S.picking = Date.now(); }, true);
  // Android app: the back button closes a sheet, then goes to Today, then puts
  // the app in the background (not closed), so opening it again is instant.
  window.Capacitor?.Plugins?.App?.addListener('backButton', () => {
    const call = document.querySelector('.call');
    if (call) return call.back();
    const rec = document.querySelector('.rec');
    if (rec) return rec.close();
    const game = document.querySelector('.lockit');
    if (game) return game.close();
    const open = document.querySelector('.celebrate, .modal-back');
    if (open) return open.click();
    if (S.tab !== 'today') { S.tab = 'today'; render(); window.scrollTo(0, 0); return; }
    const app = window.Capacitor.Plugins.App;
    (app.minimizeApp ? app.minimizeApp() : app.exitApp());
  });
  root.addEventListener('change', async e => {
    if (e.target.matches('[data-remind]')) { setReminders(e.target.checked); setPushRemind(s, e.target.checked); remind(); toast(t(e.target.checked ? 'toast.remindOn' : 'toast.remindOff')); return; }
    if (e.target.matches('[data-media]')) {
      const box = e.target, on = box.checked;
      box.disabled = true; // a second tap waits until this one is saved
      try { S.session.profile = { ...S.session.profile, ...(await s.update('profiles', S.session.user.id, { media_ok: on })) }; toast(t(on ? 'toast.mediaOn' : 'toast.mediaOff')); }
      catch (err) { box.checked = !on; toast(t('toast.saveFail', { err: err.message })); }
      box.disabled = false;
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
  const state = classState(b);
  // The screen can be a minute old: say what is true now, and show it.
  if (state !== 'open') { render(); return toast(state === 'before' ? t('today.opens', { n: checkinOpenMin() }) : t('toast.checkClosed', { name: st.name })); }
  btn.disabled = true;
  try {
    const row = await s.insert('attendance', {
      student_id: st.id, batch_id: b.id, date: today(), status: 'present', method: 'self', checked_in_at: new Date().toISOString(),
    });
    S.attendance.push(row);
    render();
    const n = streak(st.id, b, S.attendance);
    (await import('../lib/dancer.js?v=202612292247')).celebrate({ title: t('cel.in'), sub: n > 1 ? t('cel.row', { name: st.name, n }) : t('cel.great', { name: st.name }) });
  } catch (err) {
    btn.disabled = false;
    if (/duplicate|unique/i.test(err.message)) toast(t('toast.already'));
    // The database keeps its own clock: the class just ended, or the coach changed the batch.
    else if (/row-level security/i.test(err.message)) toast(t('toast.checkClosed', { name: st.name }));
    else if (signedOut(err)) signInAgain(err);
    else toast(t('toast.checkFail', { err: err.message }));
  }
}

// `step`: the monthly task this video is for (lib/tasks.js), if any.
async function sendVideo(file, step = null, st = child()) {
  if (S.videos.filter(v => v.student_id === st.id && today(new Date(v.created_at)) === today()).length >= 10) return toast(t('err.videoLimit')); // the database says no as well
  if (!/^video\//.test(file.type || 'video/')) return toast(t('toast.pickVideo'));
  const secs = await durationOf(file);
  if (secs > 180) return toast(t('toast.tooLong', { n: Math.round(secs / 60) }));
  if (file.size > CONFIG.maxVideoMB * 1048576 && (navigator.deviceMemory || 8) < 4) return toast(t('toast.tooBig', { n: Math.round(file.size / 1048576) }));
  const url = URL.createObjectURL(file);
  const m = modal(`
    <h2>${step ? `${t('task.n', { n: step.n })}: ${esc(step.task.title)}` : t('send.title')}</h2>
    <video src="${url}#t=0.1" controls playsinline preload="auto" class="preview"></video>
    <form id="vform" class="stack" style="margin-top:14px">
      <div><label for="v-note">${t('send.what', { name: esc(st.name) })}</label><input id="v-note" name="note" maxlength="140" placeholder="${t('send.placeholder')}"></div>
      <div class="row"><button type="button" class="ghost grow" data-close>${t('cancel')}</button><button type="submit" class="grow">${t('send')}</button></div>
    </form>`, { onClose: () => URL.revokeObjectURL(url) });
  let sentPath = ''; // the file is already in storage: "Send" again only saves the row, without a second upload
  m.el.querySelector('#vform').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true; btn.textContent = t('send.preparing');
    try {
      if (!sentPath) {
        // Large gallery videos are made smaller first (about 7 MB a minute), so uploads are quick on mobile data.
        file = await shrink(file, p => { btn.textContent = t('send.preparingPct', { n: Math.round(p * 100) }); });
        if (file.size > CONFIG.maxVideoMB * 1048576) throw new Error(t('send.tooBig', { n: Math.round(file.size / 1048576) }));
        const mb = (file.size / 1048576).toFixed(1);
        btn.textContent = t('send.sending', { mb });
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
        const path = `${st.id}/${today()}-${uid()}.${ext}`;
        await s.upload(file, path, p => { btn.textContent = p < 1 ? t('send.sendingPct', { mb, n: Math.round(p * 100) }) : t('send.saving'); });
        sentPath = path;
      }
      btn.textContent = t('send.saving');
      const before = monthStats(st.id, monthOf(today()), S.attendance, S.videos, S.settings).badge;
      const row = await s.insert('videos', { student_id: st.id, storage_path: sentPath, size_bytes: file.size, note: formData(e.target).note, status: 'submitted', ...(step ? { task_id: step.task.id } : {}) });
      S.videos.push(row);
      if (step) S.tasks = await s.list('tasks', {}, { order: 'pos', asc: true }).catch(() => S.tasks); // the next one is open now
      const after = monthStats(st.id, monthOf(today()), S.attendance, S.videos, S.settings).badge;
      m.close();
      render();
      const { celebrate } = await import('../lib/dancer.js?v=202612292247');
      const now = step && taskState(st, S);
      if (row.task_full && step) celebrate({ title: t('task.lockOpen'), sub: S.settings.tasks_prize ? t('task.prizeWon', { prize: S.settings.tasks_prize }) : t('cel.soon'), ms: 3800 });
      else if (step) celebrate({ title: t('task.sent', { n: step.n }), sub: now.open ? t('task.nextOpen', { n: now.open.n }) : t('task.soon'), ms: 2800 });
      else if (after && after.key !== before?.key) celebrate({ title: t('cel.badge', { badge: badgeName(after) }), sub: t('cel.unlocked', { name: st.name, badge: badgeName(after) }), ms: 3400 });
      else celebrate({ title: t('cel.sent'), sub: t('cel.soon'), ms: 2200 });
    } catch (err) {
      btn.disabled = false; btn.textContent = t('send');
      toast(t('toast.sendFail', { err: signedOut(err) ? t('err.signInAgain') : err.message }));
    }
  };
}

// ---------- monthly tasks (lib/tasks.js) ----------
// The other look's Today: the open task, in one line.
function taskStrip(st) {
  const { open, goal, steps } = tasksOf(st);
  return open ? `<button class="tnow card" data-task="${esc(open.task.id)}"><span class="tnow-n">${open.n}</span><span class="grow"><b>${esc(open.task.title)}</b><small>${t('task.of', { n: open.n, total: Math.max(goal, steps.length) })}</small></span><span aria-hidden="true">›</span></button>` : '';
}

function sayLocked(el) {
  const { open } = tasksOf(child()), n = Number(el.dataset.locked);
  el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  toast(open ? t('task.first', { n, open: open.n }) : t('task.notReady', { n }));
}

// One task: the coach's clip, then "record" or "choose a video". A task already done shows the coach's answer.
async function openTask(id) {
  const st = child(), state = tasksOf(st), step = state.steps.find(x => x.task.id === id);
  if (!step || document.querySelector('.modal-back')) return;
  const { task, video } = step, pick = capture => `<input type="file" accept="video/*" ${capture ? 'capture="user"' : ''} class="hidden" data-task-pick>`;
  const m = modal(`<div class="tsheet">
    <div class="muted small">${t('task.of', { n: step.n, total: Math.max(state.goal, state.steps.length) })}</div><h2>${esc(task.title)}</h2>
    ${task.storage_path ? `<div class="tclip" aria-busy="true">${t('loading')}</div>` : task.link ? `<a class="btn wide" href="${esc(task.link)}" target="_blank" rel="noopener">▶ ${t('learn.open')}</a>` : isDemo ? `<div class="sample-clip"><canvas></canvas><span>${t('play.sample')}</span></div>` : ''}
    ${task.note ? `<p class="pre">${esc(task.note)}</p>` : ''}
    ${video ? `<div class="card"><div class="row spread"><b>${t('task.sentNote')}</b>${video.status === 'reviewed' ? starsHtml(video.stars) : `<span class="pill warn">${t('practice.waiting')}</span>`}</div>${video.feedback ? `<div class="fb">“${esc(video.feedback)}”</div>` : ''}</div>`
      : `<div class="stack">${canRecord() ? `<button class="wide" data-task-record>${t('practice.record')}</button>` : `<label class="btn wide" style="margin:0">${t('practice.record')}${pick(true)}</label>`}
        <label class="btn ghost wide" style="margin:0">${t('practice.choose')}${pick(false)}</label></div>`}
    <button class="ghost wide" data-close>${t('close')}</button></div>`);
  m.el.addEventListener('change', e => { const f = e.target.matches('[data-task-pick]') && e.target.files[0]; if (f) { m.close(); sendVideo(f, step, st); } });
  m.el.querySelector('[data-task-record]')?.addEventListener('click', async () => {
    m.close();
    const f = await openRecorder({ title: `${t('task.n', { n: step.n })}: ${task.title}` });
    if (f) sendVideo(f, step, st);
  });
  const c = m.el.querySelector('.sample-clip canvas');
  if (c) import('../lib/dancer.js?v=202612292247').then(d => d.mountDancer(c, { height: 0.86, base: 0.95 })).catch(() => {});
  if (!task.storage_path) return;
  const url = await s.mediaUrl(task.storage_path, 'lessons').catch(err => (err.message === t('err.offline') ? null : ''));
  const box = m.el.querySelector('.tclip');
  if (!box?.isConnected) return;
  box.outerHTML = url ? `<video src="${esc(url)}" controls autoplay playsinline class="preview"></video>` : `<div class="empty">${t(url === null ? 'err.offline' : 'learn.gone')}</div>`;
}

// "Learn": the coach's lesson clips for this child's batch (and for every batch).
function learnList(st) {
  const list = (S.lessons || []).filter(l => !l.batch_id || l.batch_id === st.batch_id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (!list.length) return '';
  return `<h3 class="section">${t('learn.title')}</h3>
    ${list.slice(0, 12).map(l => `<div class="card video-item">
      ${l.storage_path ? `<button class="play" data-lesson="${l.id}" aria-label="${t('practice.play')}">${iconPlay()}</button>`
        : `<a class="play" href="${esc(l.link)}" target="_blank" rel="noopener" aria-label="${t('learn.open')}">${iconPlay()}</a>`}
      <div class="grow"><b>${esc(l.title)}</b>
        <div class="muted small">${fmtDate(l.created_at, { day: 'numeric', month: 'short' })}${hostOf(l.link) ? ' · ' + esc(hostOf(l.link)) : ''}</div>
        ${l.note ? `<div class="small" style="margin-top:4px">${esc(l.note)}</div>` : ''}</div>
    </div>`).join('')}`;
}

// "youtube.com" for a lesson link; '' when there is none or it does not parse.
function hostOf(link) {
  try { return link ? new URL(link).host.replace(/^www\./, '').replace(/^m\./, '') : ''; } catch { return ''; }
}

// The link to a clip, '' when its file is gone, or null when the phone is offline.
// One at a time: a double tap while the link loads must not open two players.
let clipBusy = false;
async function clipUrl(path, bucket) {
  if (clipBusy) return undefined;
  clipBusy = true;
  try { return await s.mediaUrl(path, bucket); } catch (err) { return err.message === t('err.offline') ? null : ''; } finally { clipBusy = false; }
}

async function playLesson(id) {
  const l = S.lessons?.find(x => x.id === id);
  const url = l && await clipUrl(l.storage_path, 'lessons');
  if (url === undefined) return;
  if (url === null) return toast(t('err.offline'));
  modal(`<h2>${esc(l.title)}</h2>
    ${url ? `<video src="${esc(url)}" controls autoplay playsinline class="preview"></video>` : `<div class="empty">${t('learn.gone')}</div>`}
    ${l.note ? `<p class="muted" style="margin-top:10px">${esc(l.note)}</p>` : ''}
    <button class="ghost wide" data-close style="margin-top:14px">${t('close')}</button>`);
}

async function playVideo(id) {
  const v = S.videos.find(x => x.id === id);
  const url = v && await clipUrl(v.storage_path);
  if (url === undefined) return;
  if (url === null) return toast(t('err.offline'));
  modal(`
    <h2>${fmtWhen(v.created_at)}</h2>
    ${url ? `<video src="${esc(url)}" controls autoplay playsinline class="preview"></video>`
      : isDemo ? `<div class="sample-clip"><canvas></canvas><span>${t('play.sample')}</span></div>`
      : `<div class="empty">${t('play.cleared')}</div>`}
    ${v.feedback ? `<div class="card" style="margin-top:12px"><div class="row spread"><span class="muted small">${t('play.coach')}</span>${starsHtml(v.stars)}</div><p class="quote serif">“${esc(v.feedback)}”</p></div>` : ''}
    <button class="ghost wide" data-close style="margin-top:14px">${t('close')}</button>`);
  const c = document.querySelector('.modal .sample-clip canvas');
  if (c) import('../lib/dancer.js?v=202612292247').then(m => m.mountDancer(c, { height: 0.86, base: 0.95 })).catch(() => {});
}

// Google Play: a parent can delete their account from inside the app.
function deleteAccountFlow() {
  const m = modal(`<form class="stack" id="del-form">
      <h2>${t('del.title')}</h2>
      <p class="muted">${t('del.body')}</p>
      <div><label for="del-word">${t('del.confirm')}</label><input id="del-word" name="word" autocomplete="off" autocapitalize="characters"></div>
      <div class="row"><button type="button" class="ghost grow" data-close>${t('cancel')}</button><button type="submit" class="grow danger" disabled>${t('del.go')}</button></div>
    </form>`);
  const f = m.el.querySelector('#del-form');
  const go = f.querySelector('[type=submit]');
  let busy = false; // typing while it deletes must not turn the button back on
  f.word.addEventListener('input', () => { go.disabled = busy || f.word.value.trim().toUpperCase() !== 'DELETE'; });
  f.onsubmit = async e => {
    e.preventDefault();
    if (busy || go.disabled) return;
    busy = go.disabled = true;
    try {
      await s.deleteAccount();
      await stopPush(s).catch(() => {}); // after, so a failed delete keeps the calls ringing (the server dropped the tokens)
      localStorage.removeItem('dawnce-child');
      m.close();
      S.closed = true;
      root.onclick = null;
      root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center"><h2>${t('del.done')}</h2><button data-act="again">${t('auth.signIn')}</button></div></div>`;
      root.querySelector('[data-act=again]').onclick = () => location.reload();
    } catch (err) { busy = go.disabled = false; toast(err.message); }
  };
}

async function signOut() {
  await stopPush(s);
  await s.signOut();
  dropSaved();
  localStorage.removeItem('dawnce-child');
  location.reload();
}

// ---------- bits ----------

// The class link the coach typed, safe to open: "meet.google.com/abc" gets https://,
// and anything that is not a web address is dropped.
function webUrl(u) {
  u = String(u || '').trim();
  if (/^https?:\/\//i.test(u)) return u;
  return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(u) ? 'https://' + u : '';
}

function untilText(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? t('hoursMinutes', { h, m }) : t('minutes', { n: m });
}
function starsHtml(n) {
  n = Number(n || 0);
  return `<span class="stars" role="img" aria-label="${t('stars', { n })}">${'★'.repeat(n)}<i>${'★'.repeat(3 - n)}</i></span>`;
}
const badgeName = badge => t('badge.' + badge.key);
function badgeMedal(badge, size) {
  // Brand colours only: silver = cream face, gold = ink face, platinum = the red dot. No badge yet = a faint ring.
  const look = { silver: ['#151214', '#FFEBCF', '#151214'], gold: ['#151214', '#151214', '#FFEBCF'], platinum: ['#151214', '#E62B17', '#FFEBCF'] };
  const [ring, face, mark] = badge ? look[badge.key] : ['rgba(21,18,20,.3)', 'none', 'rgba(21,18,20,.3)'];
  return `<svg class="medal" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="21" fill="none" stroke="${ring}" stroke-width="3"/>
    <circle cx="24" cy="24" r="15" fill="${face}" stroke="${ring}" stroke-width="1.5"/>
    <path d="M20 16v16h10" fill="none" stroke="${mark}" stroke-width="3"/></svg>`;
}
function iconSun() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'; }
function iconCam() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/></svg>'; }
function iconStar() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>'; }
function iconUser() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>'; }
function iconPlay() { return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>'; }

// Last line on purpose: the saved page is drawn at once, so everything above must exist by now.
init();
