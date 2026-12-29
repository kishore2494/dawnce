// Monthly tasks: about 8 a month, one after the other. Sending a video for a task opens the next
// one; all of them open the month's lock (supabase/tasks.sql keeps the same rules on the server).
//
//   taskState(st, {tasks, videos, settings}, month)  -> {steps, goal, done, full, open, any}
//   openLocks(st, videos)                            -> ['2026-12', ...] months with every task done
//   taskPath(state, month), lockRow(state, months)   -> HTML for the Practice and Progress tabs
//
// Rewards only go up: a month that is not finished shows no lock, never a loss.
import { t } from './i18n.js?v=202612292247';
import { esc, today, monthOf, fmtMonth } from './util.js?v=202612292247';

const inOrder = (a, b) => a.pos - b.pos || a.created_at.localeCompare(b.created_at) || (a.id < b.id ? -1 : 1);
const monthOfVideo = v => monthOf(today(new Date(v.created_at)));

/** The tasks of a batch in a month (its own and those for every batch), in order. No batch: only those for every batch. */
export const tasksFor = (tasks, batchId, month) => (tasks || []).filter(x => x.month === month && (!x.batch_id || x.batch_id === batchId)).sort(inOrder);

/** Where one child is. A family gets only its open tasks from the server: the places after them are shown locked. */
export function taskState(st, { tasks, videos, settings }, month = monthOf(today())) {
  const list = tasksFor(tasks, st.batch_id, month);
  const mine = (videos || []).filter(v => v.student_id === st.id && v.task_id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const now = mine.filter(v => monthOfVideo(v) === month);
  const goal = Number(settings.tasks_goal) || 8;
  let locked = false;
  const steps = list.map((task, i) => {
    const video = mine.find(v => v.task_id === task.id); // the newest one
    const state = video ? 'done' : locked ? 'locked' : 'open';
    if (!video) locked = true;
    return { n: i + 1, task, video, state };
  });
  return { steps, goal, done: new Set(now.map(v => v.task_id)).size, full: now.some(v => v.task_full), open: steps.find(x => x.state === 'open'), any: steps.length > 0 };
}

export const openLocks = (st, videos) => [...new Set((videos || []).filter(v => v.student_id === st.id && v.task_full).map(monthOfVideo))].sort().reverse();

const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7.5"/></svg>';
/** The month's padlock. Its keyhole is the red dot once it is open. */
export const padlock = (open, text = '') => `<svg class="padlock ${open ? 'open' : ''}" viewBox="0 0 100 112" aria-hidden="true">
  <path class="shackle" d="M27 54V34a23 23 0 0 1 46 0v20"/><rect x="12" y="50" width="76" height="58" rx="15"/>
  ${open ? '<circle class="key" cx="50" cy="79" r="13"/>' : `<text x="50" y="88" text-anchor="middle">${text}</text>`}</svg>`;

const COLS = 4;
const at = i => { const r = Math.floor(i / COLS), c = i % COLS; return { r, c: r % 2 ? COLS - 1 - c : c }; }; // left to right, then back: one road

// The road between the places: two lines that cross, as in a kolam. Done parts are full, the rest is faint.
function road(n, done) {
  let on = '', off = '';
  for (let i = 0; i + 1 < n; i++) {
    const a = at(i), b = at(i + 1), x1 = a.c * 100 + 50, y1 = a.r * 100 + 50, x2 = b.c * 100 + 50, y2 = b.r * 100 + 50;
    for (const s of [30, -30]) {
      const d = a.r === b.r ? `M${x1} ${y1}Q${(x1 + x2) / 2} ${y1 + s} ${x2} ${y2}` : `M${x1} ${y1}Q${x1 + s} ${(y1 + y2) / 2} ${x2} ${y2}`;
      if (i < done) on += d; else off += d;
    }
  }
  const rows = Math.ceil(n / COLS);
  return `<svg class="road" viewBox="0 0 ${COLS * 100} ${rows * 100}" preserveAspectRatio="none" aria-hidden="true"><path class="off" d="${off}"/><path class="on" d="${on}"/></svg>`;
}

/** The month's tasks as a road of dots with the lock at its end. */
export function taskPath(state, month = monthOf(today()), prize = '') {
  if (!state.any) return '';
  const { steps, goal, done, full, open } = state;
  const n = Math.max(goal, steps.length);
  const cells = Array.from({ length: n }, (_, i) => {
    const x = steps[i], { r, c } = at(i), kind = x?.state || 'locked';
    const label = t(kind === 'done' ? 'task.aDone' : kind === 'open' ? 'task.aOpen' : 'task.aLocked', { n: i + 1, title: x && kind !== 'locked' ? x.task.title : '' });
    return `<button class="tstep ${kind}" style="grid-area:${r + 1}/${c + 1}" ${x && kind !== 'locked' ? `data-task="${esc(x.task.id)}"` : `data-locked="${i + 1}"`} aria-label="${esc(label)}">${kind === 'done' ? tick : i + 1}</button>`;
  }).join('');
  const road_ = road(n, steps.filter(x => x.state === 'done').length);
  return `<section class="tasks">
    <h3 class="section">${t('task.title', { month: esc(fmtMonth(month)) })}</h3>
    <div class="card tcard">
      <div class="tpath" style="--rows:${Math.ceil(n / COLS)}">${road_}${cells}</div>
      ${open ? `<button class="tnow" data-task="${esc(open.task.id)}"><span class="tnow-n">${open.n}</span><span class="grow"><b>${esc(open.task.title)}</b><small>${t('task.how')}</small></span><span aria-hidden="true">›</span></button>`
        : full ? '' : `<p class="tsoon">${t('task.soon')}</p>`}
      <div class="tlock">${padlock(full, `${Math.min(done, goal)}/${goal}`)}<div class="grow"><b>${full ? t('task.lockOpen') : t(goal - done === 1 ? 'task.left1' : 'task.leftN', { n: Math.max(1, goal - done) })}</b>${prize ? `<small>${t(full ? 'task.prizeWon' : 'task.prize', { prize: esc(prize) })}</small>` : ''}</div></div>
    </div></section>`;
}

/** Locker and Progress: every month whose lock is open, kept for ever. */
export function lockRow(state, months) {
  const now = monthOf(today()), list = months.filter(m => m !== now);
  if (!state.any && !months.length) return '';
  return `<h3 class="section">${t('task.locks')}</h3><div class="card tlocks">
    ${state.any || months.includes(now) ? `<div>${padlock(state.full, `${Math.min(state.done, state.goal)}/${state.goal}`)}<span>${esc(fmtMonth(now))}</span></div>` : ''}
    ${list.map(m => `<div>${padlock(true)}<span>${esc(fmtMonth(m))}</span></div>`).join('')}</div>`;
}
