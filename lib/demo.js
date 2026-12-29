// Demo store: keeps everything in this browser (localStorage, videos in
// IndexedDB) with made-up sample data, so the screens work without a server.
// The demo accounts need no password: use the "Try as" buttons on the sign-in screen.
import { today, addDays, runsOn, uid, DEFAULT_SETTINGS, monthOf, leaderboard, firstName } from './util.js?v=202612292247';
import { t } from './i18n.js?v=202612292247';

const KEY = 'dawnce-demo-v1';
const SESSION_KEY = 'dawnce-demo-session';
export const DEMO_COACH = 'coach@demo.dawnce';
export const DEMO_PARENT = 'parent@demo.dawnce';

function seed() {
  const t = today();
  const now = new Date().toISOString();
  const coach = { id: 'u-coach', email: DEMO_COACH, role: 'coach', full_name: 'Tamizh (Coach)', phone: '', created_at: now };
  const parents = [
    { id: 'u-parent', email: DEMO_PARENT, role: 'parent', full_name: 'Priya Raman', phone: '9800000001', consent_at: now, media_ok: true, created_at: now },
    { id: 'u-p2', email: 'arun@demo.dawnce', role: 'parent', full_name: 'Arun Kumar', phone: '9800000002', created_at: now },
    { id: 'u-p3', email: 'meena@demo.dawnce', role: 'parent', full_name: 'Meena Selvam', phone: '9800000003', created_at: now },
    { id: 'u-p4', email: 'new.parent@demo.dawnce', role: 'parent', full_name: 'Karthik S', phone: '9800000004', created_at: now },
  ];
  const batches = [
    { id: 'b-kids', name: 'Dawnce Kids', level: 'Ages 5-8', mode: 'online', days: [1, 2, 3, 4, 5], home_days: [2, 4], home_note: '10-minute warm-up, then Monday\'s routine twice', start_time: '06:00', duration_min: 30, meet_url: 'https://meet.google.com/', active: true, created_at: now },
    { id: 'b-weekend', name: 'Weekend Studio', level: 'Ages 9-14', mode: 'offline', location: 'Studio', days: [0, 6], start_time: '07:00', duration_min: 60, meet_url: '', active: true, created_at: now },
  ];
  const students = [
    ['s1', 'Aadhya', 7, 'u-parent', 'b-kids'], ['s2', 'Vihaan', 6, 'u-parent', 'b-kids'],
    ['s3', 'Ishaan', 8, 'u-p2', 'b-kids'], ['s4', 'Diya', 5, 'u-p2', 'b-kids'],
    ['s5', 'Kavin', 10, 'u-p3', 'b-weekend'], ['s6', 'Nila', 12, 'u-p3', 'b-weekend'],
  ].map(([id, name, age, parent_id, batch_id], i) => ({
    id, name, age, parent_id, batch_id, status: 'active', joined_on: addDays(t, -40 - i * 3), notes: '', created_at: now,
  }));

  // About six weeks of attendance with a steady pattern per child.
  const attendance = [];
  const rate = { s1: 0.95, s2: 0.7, s3: 0.85, s4: 0.55, s5: 0.9, s6: 0.75 };
  for (const st of students) {
    const b = batches.find(x => x.id === st.batch_id);
    for (let i = 1; i <= 42; i++) {
      const date = addDays(t, -i);
      if (!runsOn(b, date)) continue;
      let h = 2166136261;
      for (const c of st.id + date) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
      const hash = (h >>> 0) / 4294967296;
      if (hash < rate[st.id]) {
        attendance.push({ id: uid(), student_id: st.id, batch_id: b.id, date, status: 'present', method: hash < 0.4 ? 'coach' : 'self', checked_in_at: date + 'T00:25:00.000Z', created_at: now });
      }
    }
  }

  const videos = [];
  const counts = { s1: 9, s2: 3, s3: 6, s4: 1, s5: 5, s6: 2 };
  const notes = ['Toe tap and point drill', 'Wrist rolls, slow then fast', 'Lock and pause practice', 'Full routine, first try', 'Skeeter rabbit steps'];
  for (const st of students) {
    for (let i = 0; i < counts[st.id]; i++) {
      const day = addDays(t, -(i * 2 + 1));
      const reviewed = i > 0;
      videos.push({
        id: uid(), student_id: st.id, storage_path: '', note: notes[i % notes.length],
        status: reviewed ? 'reviewed' : 'submitted', stars: reviewed ? 1 + ((i + st.age) % 3) : null,
        feedback: reviewed ? ['Great energy! Keep the lock sharper.', 'Nice timing on the pause.', 'Good. Bend the knees a little more.'][i % 3] : '',
        reviewed_at: reviewed ? day + 'T10:00:00.000Z' : null, created_at: day + 'T01:00:00.000Z',
      });
    }
  }

  const month = monthOf(t);
  // This month's 8 tasks for the kids' batch; a few are done.
  const tasks = ['Say hello with a lock', 'Wrist rolls, slow', 'Point and pause', 'Toe tap, 8 counts', 'Lock and clap', 'Skeeter rabbit', 'Your own 4 counts', 'The full routine']
    .map((title, i) => ({ id: 'task-' + (i + 1), month, pos: i + 1, title, note: 'Watch the clip twice, then try it slowly. Send your best one.', batch_id: 'b-kids', storage_path: null, link: null, created_at: now }));
  for (const [id, n] of [['s1', 3], ['s2', 1], ['s3', 5]]) {
    videos.filter(v => v.student_id === id && monthOf(today(new Date(v.created_at))) === month).reverse().slice(0, n).forEach((v, i) => { v.task_id = tasks[i].id; });
  }

  const fees = students.map((st, i) => ({
    id: uid(), student_id: st.id, month, amount: st.batch_id === 'b-kids' ? 2500 : 3000,
    status: i % 3 === 2 ? 'due' : 'paid', paid_on: i % 3 === 2 ? null : addDays(t, -i), method: i % 3 === 2 ? '' : 'UPI', created_at: now,
  }));

  const leads = [
    { name: 'Lakshmi Narayanan', phone: '9800000011', email: '', child_name: 'Tara', child_age: 6, preferred_batch: 'b-kids', status: 'new', source: 'Instagram', message: 'Is the class in Tamil or English?' },
    { name: 'Rahul Menon', phone: '9800000012', email: 'rahul@example.com', child_name: 'Aarav', child_age: 8, preferred_batch: 'b-kids', status: 'called', source: 'Website', message: '' },
    { name: 'Sangeetha R', phone: '9800000013', email: '', child_name: 'Mithra', child_age: 11, preferred_batch: 'b-weekend', status: 'trial', source: 'Friend', message: 'Can she join the weekend batch?' },
    { name: 'Vignesh P', phone: '9800000014', email: '', child_name: 'Yazhini', child_age: 5, preferred_batch: 'b-kids', status: 'new', source: 'Website', message: '' },
  ].map((l, i) => ({ id: uid(), notes: '', created_at: new Date(Date.now() - (i * 26 + 3) * 3600e3).toISOString(), ...l }));

  const announcements = [
    { id: uid(), title: 'Welcome to Dawnce!', body: 'Keep the camera on during class. Wear comfortable clothes and keep a water bottle near you.', batch_id: null, created_at: addDays(t, -3) + 'T03:00:00.000Z' },
  ];

  return {
    profiles: [coach, ...parents], batches, students, attendance, videos, tasks, fees, leads, announcements, meetings: [], meeting_invites: [], dance_days: [], recording_consents: [],
    settings: [{ ...DEFAULT_SETTINGS, fee_monthly: 2500 }],
    v: SEED_VERSION,
  };
}
// Raise this when the sample data changes, so devices that saved older sample data get the new one.
const SEED_VERSION = 4;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const db = JSON.parse(raw); if (db.v === SEED_VERSION) return db; }
  } catch { /* fall through to a fresh seed */ }
  const db = seed();
  localStorage.setItem(KEY, JSON.stringify(db));
  return db;
}

// Videos are too big for localStorage: keep them in IndexedDB.
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('dawnce-demo-media', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbPut(key, blob) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(blob, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((res, rej) => {
    const r = db.transaction('files').objectStore('files').get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export function createDemoStore() {
  let db = load();
  const save = () => localStorage.setItem(KEY, JSON.stringify(db));
  const table = name => (db[name] ||= []);
  const matches = (row, match) => Object.entries(match).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v));
  const sessionFor = email => {
    const p = table('profiles').find(x => x.email === email.toLowerCase().trim());
    return p ? { user: { id: p.id, email: p.email }, profile: p } : null;
  };

  return {
    demo: true,
    async session() {
      const email = localStorage.getItem(SESSION_KEY);
      return email ? sessionFor(email) : null;
    },
    async signIn(email) {
      const s = sessionFor(email);
      if (!s) throw new Error(t('err.noDemo'));
      localStorage.setItem(SESSION_KEY, s.user.email);
      return s;
    },
    async signUp({ email, full_name, phone, consent, media_ok }) {
      email = email.toLowerCase().trim();
      if (table('profiles').some(p => p.email === email)) throw new Error(t('err.demoExists'));
      const now = new Date().toISOString();
      table('profiles').push({ id: uid(), email, role: 'parent', full_name, phone, consent_at: consent ? now : null, media_ok: !!media_ok, created_at: now });
      save();
      return this.signIn(email);
    },
    async signOut() { localStorage.removeItem(SESSION_KEY); },
    async resetPassword() { /* nothing to reset in demo mode */ },
    async list(name, match = {}, { order = 'created_at', asc = false, since = null } = {}) {
      const rows = table(name).filter(r => matches(r, match) && (!since || String(r[since[0]] ?? '') >= since[1])).map(r => ({ ...r }));
      if (order) rows.sort((a, b) => (String(a[order] ?? '') < String(b[order] ?? '') ? -1 : 1) * (asc ? 1 : -1));
      return rows;
    },
    async insert(name, row) {
      const full = { id: uid(), created_at: new Date().toISOString(), ...row };
      if (name === 'videos' && row.task_id) { // as the trigger videos_task in supabase/tasks.sql
        const m = monthOf(today()), mine = table('videos').filter(v => v.student_id === row.student_id && v.task_id && monthOf(today(new Date(v.created_at))) === m);
        full.task_full = new Set([...mine.map(v => v.task_id), row.task_id]).size >= (await this.getSettings()).tasks_goal;
      }
      table(name).push(full);
      save();
      return { ...full };
    },
    async insertMany(name, rows) {
      const out = [];
      for (const r of rows) out.push(await this.insert(name, r));
      return out;
    },
    async update(name, id, patch) {
      const row = table(name).find(r => r.id === id);
      if (!row) throw new Error('Not found');
      Object.assign(row, patch);
      save();
      return { ...row };
    },
    async remove(name, id) {
      db[name] = table(name).filter(r => r.id !== id);
      if (name === 'meetings') db.meeting_invites = table('meeting_invites').filter(r => r.meeting_id !== id);
      save();
    },
    async addLead(row) {
      await this.insert('leads', { status: 'new', notes: '', ...row });
    },
    async upload(file, path, onProgress) {
      await idbPut(path, file);
      onProgress?.(1);
      return path;
    },
    async mediaUrl(path) {
      if (!path) return '';
      const blob = await idbGet(path);
      return blob ? URL.createObjectURL(blob) : '';
    },
    async removeFile() {},
    async getSettings() {
      return { ...DEFAULT_SETTINGS, ...(table('settings')[0] || {}) };
    },
    async saveSettings(patch) {
      const s = table('settings');
      if (s[0]) Object.assign(s[0], patch); else s.push({ ...DEFAULT_SETTINGS, ...patch });
      save();
    },
    /** First names and points of one batch for a month (parents may not read other children). */
    async storageUsage() {
      const vids = table('videos').filter(v => v.storage_path);
      return { files: vids.length, bytes: vids.reduce((a, v) => a + (v.size_bytes || 0), 0) };
    },
    async leaderboard(batchId, month) {
      const s = await this.getSettings();
      const students = table('students').filter(st => st.batch_id === batchId);
      return leaderboard(students, month, table('attendance'), table('videos'), s)
        .map(r => ({ student_id: r.student.id, first_name: firstName(r.student.name), points: r.points, videos: r.videos, classes: r.classes }));
    },
    async meetingToken() { throw new Error(t('call.liveOnly')); },
    onMeetings() { return () => {}; },
    async savePushToken() {},
    async saveWebPush() {},
    async deleteAccount() { throw new Error('Demo accounts cannot be deleted. Use Reset demo.'); },
    async setTeamMember(email, role) {
      const p = table('profiles').find(x => (x.email || '').toLowerCase() === email.trim().toLowerCase());
      if (!p) throw new Error('No account with that email yet. Ask them to sign up in the Dawnce app first, with this email.');
      p.role = role; save(); return { id: p.id, name: p.full_name, role };
    },
    async deleteWebPush() {},
    async dropPushToken() {},
    async claimFeesPaid(ids, ref) {
      let n = 0;
      for (const f of db.fees) if (ids.includes(f.id) && f.status === 'due') { f.claimed_at = new Date().toISOString(); f.claim_ref = ref || ''; n++; }
      save();
      return n;
    },
    async makeMonthFees() { return 0; },
    async feeFor() { return 0; },
    async payment() { throw new Error('Online payment is not set up yet.'); },
    async paymentKeysStatus() { return { key_id: '', has_secret: false, has_webhook: false }; },
    async setPaymentKeys() {},
    functionsUrl: '',
    /** Demo only: wipe local data and start again from the sample data. */
    async reset() {
      localStorage.removeItem(KEY);
      db = load();
    },
  };
}
