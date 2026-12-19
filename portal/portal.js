// Dawnce coach portal. Pages are chosen by the URL hash (#dashboard, #students …).
import { store, isDemo } from '../lib/store.js?v=202612192108';
import { authScreen, demoBar, toast, modal, $, formData } from '../lib/ui.js?v=202612192108';
import { DEMO_COACH } from '../lib/demo.js?v=202612192108';
import { CONFIG } from '../config.js?v=202612192108';
import {
  esc, today, monthOf, addDays, daysInMonth, runsOn, classState, isHomeDay, setCheckinOpen, fmtDate, fmtMonth, fmtTime, fmtWhen, fmtDays, DAY_NAMES,
  monthStats, streak, leaderboard, money, waLink, initials, firstName, BADGES,
} from '../lib/util.js?v=202612192108';

const root = $('#root');
const D = {}; // all data
const UI = { attDate: today(), attBatch: '', regMonth: monthOf(today()), vidFilter: 'submitted', q: '', stBatch: '', stStatus: 'active', feeMonth: monthOf(today()), rewMonth: monthOf(today()), leadFilter: 'open' };
let s;

const PAGES = [
  ['dashboard', 'Dashboard'], ['attendance', 'Attendance'], ['videos', 'Videos'], ['students', 'Students'],
  ['families', 'Families'], ['batches', 'Batches'], ['leads', 'Leads'], ['fees', 'Fees'],
  ['rewards', 'Rewards'], ['announcements', 'Announcements'], ['settings', 'Settings'],
];

init();

async function init() {
  s = await store();
  const sess = await s.session();
  if (!sess) return authScreen(root, s, { audience: 'coach', demoEmail: DEMO_COACH, onDone: () => location.reload() });
  if (sess.profile?.role !== 'coach') {
    root.innerHTML = `<div class="auth"><div class="auth-box stack" style="text-align:center">
      <h2>This portal is for coaches</h2><p class="muted">You are signed in as ${esc(sess.user.email)}. Parents use the Dawnce app.</p>
      ${isDemo ? '<button id="as-coach">Switch to the coach demo</button>' : ''}
      <a class="btn ${isDemo ? 'ghost' : ''}" href="../app/">Open the Dawnce app</a><button class="ghost" id="so">Sign out</button></div></div>`;
    $('#so').onclick = async () => { await s.signOut(); location.reload(); };
    $('#as-coach')?.addEventListener('click', async () => { await s.signIn(DEMO_COACH); location.reload(); });
    return;
  }
  D.session = sess;
  await loadAll();
  window.addEventListener('hashchange', render);
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('input', e => { if (e.target.dataset.ui === 'q') onChange(e); });
  render();
  // Keep today's check-ins fresh while the dashboard or attendance page is open.
  setInterval(async () => {
    if (document.hidden || !['dashboard', 'attendance'].includes(page()) || $('.modal-back')) return;
    D.attendance = await s.list('attendance', {}, { order: 'date' });
    render();
  }, 30000);
}

async function loadAll() {
  [D.profiles, D.students, D.batches, D.attendance, D.videos, D.fees, D.leads, D.announcements, D.settings] = await Promise.all([
    s.list('profiles', {}, { order: 'full_name', asc: true }),
    s.list('students', {}, { order: 'name', asc: true }),
    s.list('batches', {}, { order: 'start_time', asc: true }),
    s.list('attendance', {}, { order: 'date' }),
    s.list('videos'),
    s.list('fees', {}, { order: 'month' }),
    s.list('leads'),
    s.list('announcements'),
    s.getSettings(),
  ]);
  setCheckinOpen(D.settings.checkin_open_min);
  if (!UI.attBatch) UI.attBatch = D.batches.find(b => runsOn(b, today()))?.id || D.batches[0]?.id || '';
}

const page = () => (location.hash.slice(1) || 'dashboard').split('?')[0];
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
    fees: D.fees.filter(f => f.month === m && f.status === 'due').length,
  };
}

function render() {
  const p = PAGES.some(([k]) => k === page()) ? page() : 'dashboard';
  const c = counts();
  const badge = { videos: c.videos, leads: c.leads, families: c.families, fees: c.fees };
  root.innerHTML = `
    ${demoBar(async () => { await s.reset(); location.reload(); })}
    <div class="shell" id="shell">
      <aside class="side">
        <div class="brand"><img src="../assets/browser-icon.svg" alt=""><div><b>${esc(CONFIG.programName)}</b><small>Coach portal</small></div></div>
        ${PAGES.map(([k, label]) => `<a class="nav ${p === k ? 'on' : ''}" href="#${k}">${label}${badge[k] ? `<span class="count">${badge[k]}</span>` : ''}</a>`).join('')}
        <div class="foot"><div>${esc(D.session.profile.full_name || D.session.user.email)}</div>
          <button class="link" data-act="signout" style="padding-left:0">Sign out</button> · <a href="../app/" class="muted">Parent app</a></div>
      </aside>
      <div>
        <div class="topbar"><button class="ghost small" data-act="menu" aria-label="Menu">☰</button><b>${esc(PAGES.find(x => x[0] === p)[1])}</b></div>
        <main class="main">${pages[p]()}</main>
      </div>
    </div>`;
  if (p === 'settings') showUsage();
}

// ================= pages =================

const pages = {
  dashboard() {
    const t = today();
    const m = monthOf(t);
    const c = counts();
    const todays = D.batches.filter(b => b.active !== false && runsOn(b, t));
    const expected = todays.flatMap(b => active().filter(st => st.batch_id === b.id));
    const presentToday = D.attendance.filter(a => a.date === t && a.status === 'present');
    const dueSum = D.fees.filter(f => f.month === m && f.status === 'due').reduce((n, f) => n + Number(f.amount || 0), 0);

    // attendance rate for the last 14 class days
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const date = addDays(t, -i);
      const exp = active().filter(st => runsOn(batchById(st.batch_id), date) && (st.joined_on || '') <= date).length;
      const got = D.attendance.filter(a => a.date === date && a.status === 'present').length;
      days.push({ date, exp, pct: exp ? Math.round((got / exp) * 100) : 0 });
    }
    const feed = [
      ...D.attendance.filter(a => a.method === 'self').map(a => ({ at: a.checked_in_at || a.created_at, html: `<b>${esc(studentById(a.student_id)?.name || '?')}</b> checked in` })),
      ...D.videos.map(v => ({ at: v.created_at, html: `<b>${esc(studentById(v.student_id)?.name || '?')}</b> sent a practice video` })),
      ...D.leads.map(l => ({ at: l.created_at, html: `New lead: <b>${esc(l.name)}</b>${l.child_name ? ` for ${esc(l.child_name)}` : ''}` })),
    ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);

    return `
      <div class="page-head"><div><div class="muted">${fmtDate(t, { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>Good ${greeting()}, ${esc(firstName(D.session.profile.full_name) || 'Coach')}</h1></div></div>
      <div class="kpis">
        <a class="kpi" href="#students"><span>Active students</span><b>${active().length}</b><span>${D.batches.filter(b => b.active !== false).length} batches</span></a>
        <a class="kpi" href="#attendance"><span>Checked in today</span><b>${presentToday.length}<small class="muted" style="font-size:20px">/${expected.length}</small></b><span>${todays.length ? todays.map(b => esc(b.name)).join(', ') : 'No class today'}</span></a>
        <a class="kpi" href="#videos"><span>Videos to review</span><b>${c.videos}</b><span>practice clips waiting</span></a>
        <a class="kpi" href="#leads"><span>New leads</span><b>${c.leads}</b><span>${D.leads.filter(l => l.status === 'trial').length} on trial</span></a>
        <a class="kpi" href="#fees"><span>Fees due · ${fmtDate(m + '-01', { month: 'short' })}</span><b>${c.fees}</b><span>${money(dueSum)}</span></a>
      </div>
      <div class="cols">
        <div class="stack">
          ${todays.length ? todays.map(b => {
            const kids = active().filter(st => st.batch_id === b.id);
            const st8 = classState(b);
            return `<div class="card">
              <div class="row spread"><h3 style="margin:0">${esc(b.name)} · ${fmtTime(b.start_time)}</h3>
                <span class="pill ${st8 === 'open' ? 'solid' : ''}">${isHomeDay(b) ? (st8 === 'before' ? 'Home workout today' : '● Home workout') : st8 === 'open' ? '● Live now' : st8 === 'before' ? 'Later today' : 'Finished'}</span></div>
              <div class="checklist" style="margin-top:8px">${kids.map(st => attRow(st, b, t)).join('') || '<div class="muted">No students in this batch.</div>'}</div>
              <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
                ${b.meet_url && !isHomeDay(b) ? `<a class="btn ghost small" href="${esc(b.meet_url)}" target="_blank" rel="noopener">Open class link</a>` : ''}
                <a class="btn ghost small" href="${esc('https://wa.me/?text=' + encodeURIComponent(isHomeDay(b)
                  ? `Good morning! Today is a home workout day for ${b.name}. ${b.home_note ? b.home_note.replace(/[.!?]*$/, '.') : ''} When you finish, tap "We did it" in the ${CONFIG.programName} app.`.replace(/\s+/g, ' ')
                  : `Good morning! ${b.name} starts at ${fmtTime(b.start_time)}. Open the ${CONFIG.programName} app and tap "I'm here" to check in.`))}" target="_blank" rel="noopener" title="Opens WhatsApp: pick the batch group">Send reminder on WhatsApp</a>
              </div>
            </div>`;
          }).join('') : `<div class="card"><h3>No class today</h3><div class="muted">Next classes: ${D.batches.map(b => `${esc(b.name)} (${fmtDays(b.days)})`).join(', ') || 'add a batch first'}.</div></div>`}
          <div class="card"><h3>Attendance, last 14 days</h3>
            <div class="bars">${days.map(d => `<div class="${d.exp ? '' : 'zero'}" style="height:${d.exp ? Math.max(3, d.pct) : 2}%" title="${fmtDate(d.date)}: ${d.exp ? d.pct + '%' : 'no class'}"></div>`).join('')}</div>
            <div class="bars-x">${days.map(d => `<span>${Number(d.date.slice(8))}</span>`).join('')}</div>
          </div>
        </div>
        <div class="stack">
          <div class="card"><h3>Top this month</h3>${leaderboard(active(), m, D.attendance, D.videos, D.settings).slice(0, 5).map((r, i) => `
            <div class="row" style="padding:6px 0"><span class="muted" style="width:18px">${i + 1}</span><span class="grow">${esc(r.student.name)}</span>${r.badge ? `<span class="badge-dot" style="background:${r.badge.color}" title="${r.badge.label}"></span>` : ''}<b>${r.points}</b></div>`).join('') || '<div class="muted">No students yet.</div>'}
            <a href="#rewards" class="small muted">All rewards ›</a></div>
          <div class="card feed"><h3>Latest</h3>${feed.map(f => `<div class="item"><span class="grow">${f.html}</span><span class="faint small">${fmtWhen(f.at)}</span></div>`).join('') || '<div class="muted">Nothing yet.</div>'}</div>
        </div>
      </div>`;
  },

  attendance() {
    const b = batchById(UI.attBatch);
    const kids = active().filter(st => st.batch_id === UI.attBatch);
    const days = daysInMonth(UI.regMonth);
    const t = today();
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
      ${!b ? '<div class="card empty">Add a batch first.</div>' : `
      <div class="card">
        <div class="row spread"><h3 style="margin:0">${fmtDate(UI.attDate, { weekday: 'long', day: 'numeric', month: 'long' })}${runsOn(b, UI.attDate) ? '' : ' <span class="pill warn">No class on this day</span>'}</h3>
          <button class="ghost small" data-act="all-present">Mark all present</button></div>
        <div class="checklist" style="margin-top:8px">${kids.map(st => attRow(st, b, UI.attDate)).join('') || '<div class="muted">No active students in this batch.</div>'}</div>
      </div>
      <div class="page-head" style="margin-top:28px"><h2 class="serif" style="font-size:30px">Register</h2>
        <div class="tools"><input type="month" data-ui="regMonth" value="${UI.regMonth}" max="${monthOf(t)}"></div></div>
      <div class="table-wrap"><table class="register"><thead>${head}</thead><tbody>${body || `<tr><td class="name muted">No students</td></tr>`}</tbody></table></div>
      <p class="small faint">Tap a box to mark or unmark. Grey columns are days without this batch's class.</p>`}`;
  },

  videos() {
    const list = D.videos.filter(v => UI.vidFilter === 'all' || v.status === UI.vidFilter)
      .sort((a, b) => (UI.vidFilter === 'submitted' ? 1 : -1) * a.created_at.localeCompare(b.created_at));
    const chips = ['Great energy!', 'Sharper locks', 'Watch the timing', 'Bend the knees more', 'Bigger points', 'Smile and enjoy it', 'Super progress!'];
    return `
      <div class="page-head"><h1>Practice videos</h1>
        <div class="tools">${[['submitted', 'To review'], ['reviewed', 'Reviewed'], ['all', 'All']].map(([k, l]) => `<button class="small ${UI.vidFilter === k ? '' : 'ghost'}" data-vf="${k}">${l}</button>`).join('')}</div></div>
      ${list.length ? `<div class="vgrid">${list.map(v => {
        const st = studentById(v.student_id);
        return `<div class="card vcard stack" data-vid="${v.id}">
          <div class="row spread"><div class="who"><div class="avatar">${esc(initials(st?.name))}</div><div><b>${esc(st?.name || 'Unknown')}</b><small>${fmtWhen(v.created_at)} · ${esc(batchById(st?.batch_id)?.name || '')}</small></div></div>
            <span class="pill ${v.status === 'reviewed' ? 'ok' : 'warn'}">${v.status === 'reviewed' ? 'Reviewed' : 'New'}</span></div>
          ${v.note ? `<div class="muted small">“${esc(v.note)}”</div>` : ''}
          ${D.profiles.find(p => p.id === st?.parent_id)?.media_ok ? '<div class="small" style="color:var(--ok)">Parent allows sharing this clip in posts</div>' : '<div class="small faint">Private: not for posts</div>'}
          <div class="ph" id="ph-${v.id}">${v.storage_path ? `<button class="small" data-load="${v.id}">▶ Play</button>` : isDemo ? `<button class="small" data-sample="${v.id}">▶ Play sample</button>` : '<span class="small">File cleared after review</span>'}</div>
          <div class="starpick">${[1, 2, 3].map(n => `<button data-star="${n}" class="${(v.stars || 0) >= n ? 'on' : ''}" aria-label="${n} stars">★</button>`).join('')}</div>
          <textarea placeholder="Feedback for ${esc(firstName(st?.name))}" data-fb>${esc(v.feedback || '')}</textarea>
          <div class="chips">${chips.map(c => `<button data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
          <button data-act="save-review">${v.status === 'reviewed' ? 'Update review' : 'Send review'}</button>
        </div>`;
      }).join('')}</div>` : `<div class="card empty">${UI.vidFilter === 'submitted' ? 'All caught up. No videos waiting.' : 'No videos yet.'}</div>`}`;
  },

  students() {
    const m = monthOf(today());
    const q = UI.q.toLowerCase();
    const list = D.students.filter(st => (!UI.stBatch || st.batch_id === UI.stBatch) && (!UI.stStatus || st.status === UI.stStatus)
      && (!q || st.name.toLowerCase().includes(q) || (parentById(st.parent_id)?.full_name || '').toLowerCase().includes(q)));
    return `
      <div class="page-head"><h1>Students</h1>
        <div class="tools">
          <input type="search" placeholder="Search" data-ui="q" value="${esc(UI.q)}">
          <select data-ui="stBatch"><option value="">All batches</option>${D.batches.map(b => `<option value="${b.id}" ${b.id === UI.stBatch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
          <select data-ui="stStatus">${[['active', 'Active'], ['paused', 'Paused'], ['left', 'Left'], ['', 'Everyone']].map(([v, l]) => `<option value="${v}" ${v === UI.stStatus ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button class="small" data-act="add-student">+ Add student</button>
        </div></div>
      <div class="table-wrap"><table class="t">
        <thead><tr><th>Student</th><th>Batch</th><th>Parent</th><th>This month</th><th>Streak</th><th>Fee</th><th></th></tr></thead>
        <tbody>${list.map(st => {
          const p = parentById(st.parent_id);
          const b = batchById(st.batch_id);
          const ms = monthStats(st.id, m, D.attendance, D.videos, D.settings);
          const fee = D.fees.find(f => f.student_id === st.id && f.month === m);
          return `<tr>
            <td><div class="who"><div class="avatar">${esc(initials(st.name))}</div><div><b>${esc(st.name)}</b><small>${st.age ? st.age + ' yrs · ' : ''}since ${fmtDate(st.joined_on, { month: 'short', year: 'numeric' })}</small></div></div></td>
            <td>${b ? esc(b.name) : '<span class="pill warn">None</span>'}${st.status !== 'active' ? ` <span class="pill">${esc(st.status)}</span>` : ''}</td>
            <td>${p ? `${esc(p.full_name)}<div class="small"><a class="muted" href="${esc(waLink(p.phone))}" target="_blank" rel="noopener">${esc(p.phone || p.email)}</a></div>` : '<span class="pill warn">No account yet</span>'}</td>
            <td>${ms.classes} classes · ${ms.videos} videos${ms.badge ? ` <span class="badge-dot" style="background:${ms.badge.color}" title="${ms.badge.label}"></span>` : ''}</td>
            <td>${streak(st.id, b, D.attendance)}</td>
            <td>${fee ? `<span class="pill ${fee.status === 'paid' ? 'ok' : 'warn'}">${fee.status}</span>` : '<span class="faint">-</span>'}</td>
            <td><div class="acts"><button class="ghost small" data-edit-student="${st.id}">Edit</button></div></td></tr>`;
        }).join('') || '<tr><td colspan="7" class="empty">No students match.</td></tr>'}</tbody></table></div>`;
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
          <div class="row spread"><span>${n} student${n === 1 ? '' : 's'}</span><button class="ghost small" data-edit-batch="${b.id}">Edit</button></div>
        </div>`;
      }).join('') || '<div class="card empty">No batches yet.</div>'}</div>`;
  },

  leads() {
    const STAT = [['new', 'New'], ['called', 'Called'], ['trial', 'Trial class'], ['joined', 'Joined'], ['lost', 'Not now']];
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
      <div class="table-wrap"><table class="t leads-t">
        <thead><tr><th>Parent</th><th>Child</th><th>Batch wanted</th><th>Source</th><th>Status</th><th>Notes</th><th></th></tr></thead>
        <tbody>${list.map(l => `<tr data-lead="${l.id}">
          <td><b>${esc(l.name)}</b> ${dupNote(l)}<div class="small">${l.phone ? `<a class="muted" href="${esc(waLink(l.phone, `Hi ${firstName(l.name)}, this is Coach Tamizh from ${CONFIG.programName}. Thanks for your interest!`))}" target="_blank" rel="noopener">WhatsApp ${esc(l.phone)}</a> · <a class="muted" href="tel:${esc(l.phone)}">Call</a>` : esc(l.email || '')}</div>
            <div class="small faint">${fmtWhen(l.created_at)}</div></td>
          <td>${esc(l.child_name || '')}${l.child_age ? `<div class="small muted">${l.child_age} yrs</div>` : ''}${l.age_group ? `<div class="small muted">${esc(l.age_group)}</div>` : ''}</td>
          <td>${esc(batchById(l.preferred_batch)?.name || l.preferred_batch || '')}</td>
          <td>${esc(l.source || '')}${l.message ? `<div class="small muted">“${esc(l.message)}”</div>` : ''}</td>
          <td><select data-lead-status>${STAT.map(([v, t]) => `<option value="${v}" ${l.status === v ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
          <td><input data-lead-notes value="${esc(l.notes || '')}" placeholder="Add a note"></td>
          <td><div class="acts">${l.status !== 'joined' ? `<button class="small" data-convert="${l.id}">Add as student</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No leads here.</td></tr>'}</tbody></table></div>`;
  },

  fees() {
    const m = UI.feeMonth;
    const rows = D.students.filter(st => st.status !== 'left').map(st => ({ st, fee: D.fees.find(f => f.student_id === st.id && f.month === m) }));
    const paid = rows.filter(r => r.fee?.status === 'paid');
    const due = rows.filter(r => r.fee?.status === 'due');
    const missing = rows.filter(r => !r.fee && r.st.status === 'active');
    return `
      <div class="page-head"><h1>Fees</h1><div class="tools"><input type="month" data-ui="feeMonth" value="${m}">
        ${missing.length ? `<button class="small" data-act="make-fees">Add ${fmtDate(m + '-01', { month: 'short' })} fees for ${missing.length} student${missing.length === 1 ? '' : 's'}</button>` : ''}</div></div>
      <div class="kpis">
        <div class="kpi"><span>Collected</span><b>${money(paid.reduce((n, r) => n + Number(r.fee.amount), 0))}</b><span>${paid.length} paid</span></div>
        <div class="kpi"><span>Due</span><b>${money(due.reduce((n, r) => n + Number(r.fee.amount), 0))}</b><span>${due.length} not paid</span></div>
      </div>
      <div class="table-wrap"><table class="t">
        <thead><tr><th>Student</th><th>Parent</th><th>Amount</th><th>Status</th><th>Paid on</th><th></th></tr></thead>
        <tbody>${rows.map(({ st, fee }) => {
          const p = parentById(st.parent_id);
          const remind = fee?.status === 'due' && p?.phone ? waLink(p.phone, `Hi ${firstName(p.full_name)}, a gentle reminder: ${st.name}'s ${CONFIG.programName} fee for ${fmtMonth(m)} (${money(fee.amount)}) is due. Thank you!`) : '';
          return `<tr><td><b>${esc(st.name)}</b></td><td>${esc(p?.full_name || '-')}</td>
            <td>${fee ? money(fee.amount) : '<span class="faint">-</span>'}</td>
            <td>${fee ? `<span class="pill ${fee.status === 'paid' ? 'ok' : 'warn'}">${fee.status === 'paid' ? 'Paid' : 'Due'}</span>` : '<span class="faint">Not added</span>'}</td>
            <td>${fee?.paid_on ? fmtDate(fee.paid_on) + (fee.method ? ` · ${esc(fee.method)}` : '') : ''}</td>
            <td><div class="acts">${remind ? `<a class="btn ghost small" href="${esc(remind)}" target="_blank" rel="noopener">Remind</a>` : ''}
              ${fee ? `<button class="small ${fee.status === 'paid' ? 'ghost' : ''}" data-fee="${fee.id}">${fee.status === 'paid' ? 'Edit' : 'Mark paid'}</button>` : `<button class="ghost small" data-newfee="${st.id}">Add fee</button>`}</div></td></tr>`;
        }).join('') || '<tr><td colspan="6" class="empty">No students.</td></tr>'}</tbody></table></div>`;
  },

  rewards() {
    const m = UI.rewMonth;
    const s8 = D.settings;
    return `
      <div class="page-head"><div><h1>Rewards</h1><div class="muted">Badges by practice videos in a month: Silver ${s8.badge_silver}, Gold ${s8.badge_gold}, Platinum ${s8.badge_platinum}. Change these in Settings.</div></div>
        <div class="tools"><input type="month" data-ui="rewMonth" value="${m}" max="${monthOf(today())}"></div></div>
      ${D.batches.map(b => {
        const rows = leaderboard(D.students.filter(st => st.batch_id === b.id), m, D.attendance, D.videos, s8);
        return `<div class="card" style="margin-bottom:14px"><h3>${esc(b.name)}</h3>
          <div class="scroll-x"><table class="t"><thead><tr><th>#</th><th>Student</th><th>Classes</th><th>Videos</th><th>Stars</th><th>Points</th><th>Badge</th></tr></thead><tbody>
          ${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.student.name)}</b></td><td>${r.classes}</td><td>${r.videos}</td><td>${r.stars}</td><td><b>${r.points}</b></td>
            <td>${r.badge ? `<span class="pill"><span class="badge-dot" style="background:${r.badge.color}"></span>${r.badge.label}</span>` : '<span class="faint">-</span>'}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No students.</td></tr>'}
          </tbody></table></div></div>`;
      }).join('')}`;
  },

  announcements() {
    return `
      <div class="page-head"><div><h1>Announcements</h1><div class="muted">Shown on the Today screen of the app.</div></div></div>
      <div class="cols">
        <div class="stack">${D.announcements.map(a => `<div class="card">
          <div class="row spread"><span class="muted small">${fmtWhen(a.created_at)} · ${a.batch_id ? esc(batchById(a.batch_id)?.name || '') : 'Everyone'}</span>
            <button class="danger small" data-del-ann="${a.id}">Delete</button></div>
          <h3 style="margin:6px 0">${esc(a.title)}</h3><p class="pre" style="white-space:pre-wrap;margin:0">${esc(a.body)}</p></div>`).join('') || '<div class="card empty">Nothing posted yet.</div>'}</div>
        <form class="card stack" id="ann-form"><h3>New announcement</h3>
          <div><label>Title</label><input name="title" required maxlength="80"></div>
          <div><label>Message</label><textarea name="body" required></textarea></div>
          <div><label>Who sees it</label><select name="batch_id"><option value="">Everyone</option>${D.batches.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
          <button type="submit">Post</button></form>
      </div>`;
  },

  settings() {
    const x = D.settings;
    const num = (name, label, hint = '') => `<div><label>${label}</label><input type="number" min="0" name="${name}" data-num value="${esc(x[name])}">${hint ? `<div class="small faint">${hint}</div>` : ''}</div>`;
    return `
      <div class="page-head"><h1>Settings</h1></div>
      <form class="card stack" id="settings-form" style="max-width:640px">
        <div><label>Coach WhatsApp number</label><input name="coach_whatsapp" type="tel" value="${esc(x.coach_whatsapp)}" placeholder="10-digit number">
          <div class="small faint">Parents see a "Message the coach" button with this number.</div></div>
        ${num('fee_monthly', 'Default monthly fee (₹)', 'Used when you add a month of fees.')}
        <h3 style="margin-top:20px">Badges (practice videos in a month)</h3>
        <div class="grid2">${num('badge_silver', 'Silver')}${num('badge_gold', 'Gold')}</div>
        ${num('badge_platinum', 'Platinum')}
        <h3 style="margin-top:20px">Points</h3>
        <div class="grid2">${num('points_attendance', 'Per class attended')}${num('points_video', 'Per practice video')}</div>
        ${num('points_star', 'Per star from coach')}
        <h3 style="margin-top:20px">Check-in</h3>
        ${num('checkin_open_min', 'Check-in opens this many minutes before class')}
        <h3 style="margin-top:20px">Video storage</h3>
        ${num('video_keep_days', 'Delete the file of a reviewed video after (days)')}
        <div class="muted small" style="margin-top:-6px">Stars and feedback are kept. <span id="usage">Checking space…</span></div>
        <button type="submit">Save settings</button>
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

function attRow(st, b, date) {
  const a = D.attendance.find(x => x.student_id === st.id && x.date === date && x.status === 'present');
  return `<div class="item"><button class="tick ${a ? 'on' : ''}" data-tick="${st.id}|${date}|${b.id}" aria-label="Present">✓</button>
    <span class="grow"><b>${esc(st.name)}</b></span>
    <span class="small muted">${a ? (a.method === 'self' ? 'Checked in ' + (a.checked_in_at ? new Date(a.checked_in_at).toLocaleTimeString('en-IN', { timeZone: CONFIG.timeZone, hour: 'numeric', minute: '2-digit' }) : '') : 'Marked by coach') : ''}</span></div>`;
}

// ================= actions =================

async function togglePresent(studentId, date, batchId) {
  const existing = D.attendance.find(a => a.student_id === studentId && a.date === date);
  try {
    if (existing) {
      await s.remove('attendance', existing.id);
      D.attendance = D.attendance.filter(a => a.id !== existing.id);
    } else {
      D.attendance.push(await s.insert('attendance', { student_id: studentId, batch_id: batchId, date, status: 'present', method: 'coach', checked_in_at: null }));
    }
  } catch (err) { toast('Could not save: ' + err.message); }
  render();
}

async function onClick(e) {
  const t = e.target;
  const d = sel => t.closest(`[${sel}]`)?.getAttribute(sel);
  const act = d('data-act');
  if (act === 'menu') return $('#shell').classList.toggle('open');
  if (t.closest('.nav')) $('#shell')?.classList.remove('open');
  if (act === 'signout') { await s.signOut(); return location.reload(); }
  if (act === 'demo-reset') { await s.reset(); return location.reload(); }

  const tick = d('data-tick');
  if (tick) { const [sid, date, bid] = tick.split('|'); return togglePresent(sid, date, bid); }
  const reg = d('data-reg');
  if (reg) { const [sid, date] = reg.split('|'); return togglePresent(sid, date, UI.attBatch); }
  if (act === 'all-present') {
    for (const st of active().filter(x => x.batch_id === UI.attBatch)) {
      if (!D.attendance.some(a => a.student_id === st.id && a.date === UI.attDate)) {
        D.attendance.push(await s.insert('attendance', { student_id: st.id, batch_id: UI.attBatch, date: UI.attDate, status: 'present', method: 'coach', checked_in_at: null }));
      }
    }
    return render();
  }

  const vf = d('data-vf');
  if (vf) { UI.vidFilter = vf; return render(); }
  const sample = d('data-sample');
  if (sample) {
    const box = $('#ph-' + sample);
    box.outerHTML = `<div class="sample-clip" id="sc-${sample}"><canvas></canvas><span>Sample clip · demo</span></div>`;
    const c = $('#sc-' + sample + ' canvas');
    if (c) (await import('../lib/dancer.js?v=202612192108')).mountDancer(c, { height: 0.86, base: 0.95 });
    return;
  }
  const load = d('data-load');
  if (load) {
    const v = D.videos.find(x => x.id === load);
    const url = await s.mediaUrl(v.storage_path);
    $('#ph-' + load).outerHTML = url ? `<video src="${esc(url)}" controls autoplay playsinline></video>` : '<div class="ph">Video file not found</div>';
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
    try {
      Object.assign(v, await s.update('videos', v.id, { stars, feedback: card.querySelector('[data-fb]').value.trim(), status: 'reviewed', reviewed_at: new Date().toISOString() }));
      toast('Review sent');
      render();
    } catch (err) { toast('Could not save: ' + err.message); }
    return;
  }

  if (act === 'add-student') return studentForm();
  const es = d('data-edit-student');
  if (es) return studentForm(studentById(es));
  const ac = d('data-add-child');
  if (ac) return studentForm({ parent_id: ac });
  const conv = d('data-convert');
  if (conv) {
    const l = D.leads.find(x => x.id === conv);
    const p = parents().find(pp => (l.email && pp.email === l.email.toLowerCase()) || (l.phone && pp.phone && pp.phone.replace(/\D/g, '').endsWith(l.phone.replace(/\D/g, '').slice(-10))));
    return studentForm({ name: l.child_name || '', age: l.child_age, batch_id: batchById(l.preferred_batch) ? l.preferred_batch : '', parent_id: p?.id || '' }, l);
  }
  if (act === 'add-batch') return batchForm();
  const eb = d('data-edit-batch');
  if (eb) return batchForm(batchById(eb));
  if (act === 'add-lead') return leadForm();
  if (act === 'make-fees') {
    const m = UI.feeMonth;
    for (const st of active()) {
      if (!D.fees.some(f => f.student_id === st.id && f.month === m)) {
        D.fees.push(await s.insert('fees', { student_id: st.id, month: m, amount: Number(D.settings.fee_monthly || 0), status: 'due', paid_on: null, method: '' }));
      }
    }
    toast('Fees added');
    return render();
  }
  const fee = d('data-fee');
  if (fee) { const f = D.fees.find(x => x.id === fee); return feeForm(f, f.status === 'due'); }
  const nf = d('data-newfee');
  if (nf) return feeForm({ student_id: nf, month: UI.feeMonth, amount: D.settings.fee_monthly, status: 'due' });
  const da = d('data-del-ann');
  if (da && confirm('Delete this announcement?')) {
    await s.remove('announcements', da);
    D.announcements = D.announcements.filter(a => a.id !== da);
    return render();
  }
}

async function onChange(e) {
  const t = e.target;
  const key = t.dataset.ui;
  if (key) {
    UI[key] = t.value;
    if (key === 'attDate' && t.value) UI.regMonth = monthOf(t.value);
    if (key === 'regMonth' && t.value) UI.attDate = t.value === monthOf(today()) ? today() : `${t.value}-01`;
    render();
    if (key === 'q') { const el = $('[data-ui=q]'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    return;
  }
  const leadRow = t.closest('[data-lead]');
  if (leadRow && (t.matches('[data-lead-status]') || t.matches('[data-lead-notes]'))) {
    const l = D.leads.find(x => x.id === leadRow.dataset.lead);
    const patch = t.matches('[data-lead-status]') ? { status: t.value } : { notes: t.value };
    try { Object.assign(l, await s.update('leads', l.id, patch)); toast('Saved'); } catch (err) { toast('Could not save: ' + err.message); }
    if (patch.status) render();
  }
}

// Forms submitted inside the page (not in a modal).
root.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'ann-form') {
    const f = formData(e.target);
    D.announcements.unshift(await s.insert('announcements', { title: f.title, body: f.body, batch_id: f.batch_id || null }));
    toast('Posted');
    render();
  }
  if (e.target.id === 'settings-form') {
    const f = formData(e.target);
    await s.saveSettings(f);
    D.settings = await s.getSettings();
    setCheckinOpen(D.settings.checkin_open_min);
    toast('Settings saved');
    render();
  }
});

// ================= modal forms =================

function studentForm(st = {}, fromLead = null) {
  const editing = Boolean(st.id);
  const m = modal(`
    <h2>${editing ? 'Edit student' : 'Add student'}</h2>
    <form class="stack" id="sf">
      <div class="grid2"><div><label>Child's name</label><input name="name" required value="${esc(st.name || '')}"></div>
        <div><label>Age</label><input name="age" type="number" min="3" max="80" data-num value="${esc(st.age ?? '')}"></div></div>
      <div><label>Batch</label><select name="batch_id"><option value="">No batch yet</option>${D.batches.map(b => `<option value="${b.id}" ${b.id === st.batch_id ? 'selected' : ''}>${esc(b.name)} · ${fmtTime(b.start_time)}</option>`).join('')}</select></div>
      <div><label>Parent account</label><select name="parent_id"><option value="">Not signed up yet</option>${parents().map(p => `<option value="${p.id}" ${p.id === st.parent_id ? 'selected' : ''}>${esc(p.full_name || p.email)} · ${esc(p.phone || p.email)}</option>`).join('')}</select>
        <div class="small faint">The parent creates an account in the app first. Then pick it here to link the child.</div></div>
      <div class="grid2"><div><label>Status</label><select name="status">${['active', 'paused', 'left'].map(v => `<option ${v === (st.status || 'active') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>Joined on</label><input type="date" name="joined_on" value="${esc(st.joined_on || today())}"></div></div>
      <div><label>Notes</label><textarea name="notes">${esc(st.notes || '')}</textarea></div>
      <div class="row">${editing ? '<button type="button" class="danger" data-del>Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  const form = m.el.querySelector('#sf');
  form.onsubmit = async e => {
    e.preventDefault();
    const f = formData(form);
    if (!f.name) return toast('Enter a name.');
    const row = { ...f, batch_id: f.batch_id || null, parent_id: f.parent_id || null };
    try {
      if (editing) Object.assign(st, await s.update('students', st.id, row));
      else D.students.push(await s.insert('students', row));
      if (fromLead) Object.assign(fromLead, await s.update('leads', fromLead.id, { status: 'joined' }));
      D.students.sort((a, b) => a.name.localeCompare(b.name));
      m.close(); toast('Saved'); render();
    } catch (err) { toast('Could not save: ' + err.message); }
  };
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!confirm(`Delete ${st.name} and all their attendance, videos and fees? To keep the history, set the status to "left" instead.`)) return;
    try {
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
    try {
      if (editing) Object.assign(b, await s.update('batches', b.id, f));
      else D.batches.push(await s.insert('batches', f));
      D.batches.sort((x, y) => x.start_time.localeCompare(y.start_time));
      m.close(); toast('Saved'); render();
    } catch (err) { toast('Could not save: ' + err.message); }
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
      <div><label>Notes</label><textarea name="notes"></textarea></div>
      <div class="row"><span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  m.el.querySelector('#lf').onsubmit = async e => {
    e.preventDefault();
    const f = formData(e.target);
    if (!f.name) return toast('Enter a name.');
    try { D.leads.unshift(await s.insert('leads', { ...f, status: 'new', email: '', message: '' })); m.close(); render(); } catch (err) { toast('Could not save: ' + err.message); }
  };
}

function feeForm(fee, markPaid = false) {
  const paid = markPaid || fee.status === 'paid';
  const st = studentById(fee.student_id);
  const m = modal(`
    <h2>${esc(st?.name || '')} · ${fmtMonth(fee.month)}</h2>
    <form class="stack" id="ff">
      <div class="grid2"><div><label>Amount (₹)</label><input name="amount" type="number" data-num min="0" value="${esc(fee.amount ?? '')}"></div>
        <div><label>Status</label><select name="status"><option value="paid" ${paid ? 'selected' : ''}>Paid</option><option value="due" ${paid ? '' : 'selected'}>Due</option></select></div></div>
      <div class="grid2"><div><label>Paid on</label><input type="date" name="paid_on" value="${esc(fee.paid_on || today())}"></div>
        <div><label>Method</label><select name="method">${['UPI', 'Cash', 'Bank transfer', 'Card', ''].map(x => `<option value="${x}" ${x === (fee.method || 'UPI') ? 'selected' : ''}>${x || 'Other'}</option>`).join('')}</select></div></div>
      <div class="row">${fee.id ? '<button type="button" class="danger" data-del>Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Save</button></div>
    </form>`);
  const form = m.el.querySelector('#ff');
  form.onsubmit = async e => {
    e.preventDefault();
    const f = formData(form);
    const row = { amount: f.amount || 0, status: f.status, paid_on: f.status === 'paid' ? f.paid_on : null, method: f.status === 'paid' ? f.method : '' };
    try {
      if (fee.id) Object.assign(fee, await s.update('fees', fee.id, row));
      else D.fees.push(await s.insert('fees', { student_id: fee.student_id, month: fee.month, ...row }));
      m.close(); toast('Saved'); render();
    } catch (err) { toast('Could not save: ' + err.message); }
  };
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    await s.remove('fees', fee.id); D.fees = D.fees.filter(x => x.id !== fee.id); m.close(); render();
  });
}
