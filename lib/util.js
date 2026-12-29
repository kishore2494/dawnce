// Shared helpers: dates in India time, HTML escaping, rewards and streaks.
import { CONFIG } from '../config.js?v=202612292247';
import { t, lang, locale } from './i18n.js?v=202612292247';

const TZ = CONFIG.timeZone;
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Short day name (0 = Sunday) in the page language; 'initial' gives the one-letter form for calendars. */
export const dayName = (d, initial = false) => (lang() === 'en' ? (initial ? DAY_NAMES[d][0] : DAY_NAMES[d]) : t((initial ? 'dayInitial.' : 'day.') + d));

/** Class days in short form: "Mon–Fri", "Sat, Sun", "Every day". Weeks start on Monday. */
export function fmtDays(days = []) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const set = order.filter(d => days.includes(d));
  if (set.length === 7) return t('days.every');
  const idx = set.map(d => order.indexOf(d));
  const run = idx.length >= 3 && idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return run ? `${dayName(set[0])}–${dayName(set[set.length - 1])}` : set.map(d => dayName(d)).join(', ');
}

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// One formatter for the whole page: building a new Intl.DateTimeFormat on every
// today() call was slow on a 2 GB phone (it runs once per video on each draw).
const PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});
function parts(d = new Date()) {
  return Object.fromEntries(PARTS.formatToParts(d).map(x => [x.type, x.value]));
}

/** Today in India time as YYYY-MM-DD. */
export function today(d = new Date()) {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}`;
}
/** Minutes since midnight, India time. */
export function nowMinutes(d = new Date()) {
  const p = parts(d);
  return Number(p.hour) * 60 + Number(p.minute);
}
export const monthOf = date => date.slice(0, 7);
export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay();
export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function fmtDate(date, opts = { day: 'numeric', month: 'short' }) {
  if (!date) return '';
  return new Date(date.length === 10 ? date + 'T00:00:00Z' : date).toLocaleDateString(locale(), { timeZone: date.length === 10 ? 'UTC' : TZ, ...opts });
}
export function fmtMonth(month) {
  return fmtDate(month + '-01', { month: 'long', year: 'numeric' });
}
export function fmtTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
export function fmtWhen(iso) {
  if (!iso) return '';
  // Tamil: the date in Tamil, the time kept as "6:00 AM".
  if (lang() === 'ta') { const p = parts(new Date(iso)); return `${fmtDate(iso)}, ${fmtTime(p.hour + ':' + p.minute)}`; }
  return new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
export const toMinutes = hhmm => { const [h, m] = (hhmm || '0:0').split(':').map(Number); return h * 60 + m; };
export const money = n => '₹' + Number(n || 0).toLocaleString('en-IN');
export const firstName = name => String(name || '').trim().split(/\s+/)[0];
export function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}
export function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
/**
 * Clean up a WhatsApp number typed by a parent. Indian mobiles (with or without 0, 91 or +91)
 * become "+91 98765 43210". A number typed with another + country code is kept as "+<digits>".
 * Returns null when it cannot be a real mobile number.
 */
export function cleanPhone(phone) {
  const raw = String(phone || '').trim();
  let d = raw.replace(/\D/g, '');
  if (raw.startsWith('+') && !d.startsWith('91')) return d.length >= 8 && d.length <= 15 ? '+' + d : null;
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : null;
}

/** Digits only, with India code added to a bare 10-digit number. */
export function waNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  return d.length === 10 ? '91' + d : d;
}
export function waLink(phone, text = '') {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}${text ? '?text=' + encodeURIComponent(text) : ''}` : '';
}

// ---------- classes and check-in ----------

// Minutes before class when check-in opens. The coach sets it in Settings
// (meeting 01: children report in at 5:30 for the 6:00 class).
const CHECKIN = { openMin: 30 };
export function setCheckinOpen(min) { if (Number.isFinite(+min) && +min >= 0) CHECKIN.openMin = +min; }
export function checkinOpenMin() { return CHECKIN.openMin; }

/** True when the batch's class on this date is a home workout ("roll call"), not a live class. */
export function isHomeDay(batch, date = today()) {
  return runsOn(batch, date) && (batch?.home_days || []).includes(weekday(date));
}

export function runsOn(batch, date) {
  return (batch?.days || []).includes(weekday(date));
}
/** State of a batch right now: 'none' (no class today), 'before', 'open', 'after'.
 *  On a home-workout day check-in stays open until midnight: the child may do it later. */
export function classState(batch, d = new Date()) {
  const date = today(d);
  if (!batch || !runsOn(batch, date)) return 'none';
  const now = nowMinutes(d);
  const start = toMinutes(batch.start_time);
  if (now < start - CHECKIN.openMin) return 'before';
  if (isHomeDay(batch, date)) return 'open';
  if (now <= start + Number(batch.duration_min || 30)) return 'open';
  return 'after';
}
/** Next date (from today) the batch runs, or null. */
export function nextClassDate(batch, from = today()) {
  if (!batch?.days?.length) return null;
  for (let i = 0; i < 8; i++) {
    const date = addDays(from, i);
    if (runsOn(batch, date)) {
      if (i === 0 && classState(batch) === 'after') continue;
      return date;
    }
  }
  return null;
}

// ---------- rewards ----------

export const DEFAULT_SETTINGS = {
  id: 1,
  coach_whatsapp: '',
  checkin_open_min: 30,
  badge_silver: 4,
  badge_gold: 8,
  badge_platinum: 12,
  points_attendance: 10,
  points_video: 15,
  points_star: 5,
  fee_monthly: 0,
  video_keep_days: 30,
  tasks_goal: 8,
  points_tasks: 50,
  tasks_prize: '',
};

export const BADGES = [
  // Brand colours (guideline v4): platinum is the red dot, gold an ink dot, silver a cream dot (ink ring in CSS).
  { key: 'platinum', label: 'Platinum', color: '#E62B17' },
  { key: 'gold', label: 'Gold', color: '#151214' },
  { key: 'silver', label: 'Silver', color: '#FFEBCF' },
];

/** Badge for a number of practice videos in one month. */
export function badgeFor(videoCount, s = DEFAULT_SETTINGS) {
  if (videoCount >= s.badge_platinum) return BADGES[0];
  if (videoCount >= s.badge_gold) return BADGES[1];
  if (videoCount >= s.badge_silver) return BADGES[2];
  return null;
}
/** Next badge and how many more videos it needs, or null at the top. */
export function nextBadge(videoCount, s = DEFAULT_SETTINGS) {
  const steps = [['silver', s.badge_silver], ['gold', s.badge_gold], ['platinum', s.badge_platinum]];
  for (const [key, need] of steps) {
    if (videoCount < need) return { ...BADGES.find(b => b.key === key), need, left: need - videoCount };
  }
  return null;
}

/** Attendance, videos, points and badge of one student in one month. */
export function monthStats(studentId, month, attendance, videos, s = DEFAULT_SETTINGS) {
  const att = attendance.filter(a => a.student_id === studentId && a.status === 'present' && monthOf(a.date) === month);
  const vids = videos.filter(v => v.student_id === studentId && monthOf(today(new Date(v.created_at))) === month);
  const stars = vids.reduce((n, v) => n + Number(v.stars || 0), 0);
  const full = vids.some(v => v.task_full); // every monthly task done (supabase/tasks.sql counts the same way)
  const points = att.length * s.points_attendance + vids.length * s.points_video + stars * s.points_star + (full ? Number(s.points_tasks) || 0 : 0);
  return { classes: att.length, videos: vids.length, stars, points, badge: badgeFor(vids.length, s) };
}

/** Classes attended in a row, counting back over the batch's class days. */
export function streak(studentId, batch, attendance, from = today()) {
  if (!batch?.days?.length) return 0;
  const present = new Set(attendance.filter(a => a.student_id === studentId && a.status === 'present').map(a => a.date));
  let n = 0;
  let date = from;
  // Today does not break the streak while the class has not finished.
  if (runsOn(batch, date) && !present.has(date) && classState(batch) !== 'after') date = addDays(date, -1);
  for (let i = 0; i < 400; i++, date = addDays(date, -1)) {
    if (!runsOn(batch, date)) continue;
    if (present.has(date)) n++;
    else break;
  }
  return n;
}

/** Leaderboard for a month: students sorted by points. */
export function leaderboard(students, month, attendance, videos, s = DEFAULT_SETTINGS) {
  return students
    .filter(st => st.status !== 'left')
    .map(st => ({ student: st, ...monthStats(st.id, month, attendance, videos, s) }))
    .sort((a, b) => b.points - a.points || a.student.name.localeCompare(b.student.name));
}
