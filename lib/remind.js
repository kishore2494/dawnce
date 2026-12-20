// Class reminders on the phone, from the Android app (Capacitor Local
// Notifications plugin, APK 0.7 or later). The phone schedules them itself.
// In a browser, or an older APK, this does nothing.
//
// From APK 0.10, once the phone's push token is saved, the server sends the
// reminders instead (supabase/remind.sql), so a changed class time is always
// right. Then { server: true } just clears the phone's own reminders.
//
// One reminder per class day for the next 14 days, at the moment check-in
// opens (for example 5:30 for a 6:00 class). Rescheduled every time the app
// loads, so changes to batches or settings are picked up.
import { today, addDays, runsOn, isHomeDay, toMinutes, fmtTime } from './util.js?v=202612201642';
import { t } from './i18n.js?v=202612201642';

const KEY = 'dawnce-reminders';            // 'off' when the parent turned them off
const BASE_ID = 7100;                      // our notification ids: 7100 to 7199
const plugin = () => window.Capacitor?.Plugins?.LocalNotifications;

export const remindersSupported = () => !!plugin();
export const remindersOn = () => localStorage.getItem(KEY) !== 'off';

/** Schedule (or clear) reminders for these batches. Safe to call often. */
export async function scheduleReminders(batches, { openMin = 30, programName = 'Dawnce', timeZone = 'Asia/Kolkata', server = false } = {}) {
  const LN = plugin();
  if (!LN) return;
  try {
    const pending = await LN.getPending();
    const ours = (pending?.notifications || []).filter(n => n.id >= BASE_ID && n.id < BASE_ID + 100);
    if (ours.length) await LN.cancel({ notifications: ours.map(n => ({ id: n.id })) });
    if (server || !remindersOn() || !batches.length) return;
    let perm = await LN.checkPermissions();
    if (perm.display === 'prompt' || perm.display === 'prompt-with-rationale') perm = await LN.requestPermissions();
    if (perm.display !== 'granted') return;

    const offset = tzOffsetMinutes(timeZone);
    const now = Date.now();
    const list = [];
    for (let i = 0; i < 14 && list.length < 90; i++) {
      const date = addDays(today(), i);
      for (const b of batches) {
        if (!runsOn(b, date)) continue;
        const atMin = toMinutes(b.start_time) - openMin;
        // The date and time are in the class time zone (IST); turn them into a real moment.
        const at = new Date(Date.parse(date + 'T00:00:00Z') + (atMin - offset) * 60000);
        if (at.getTime() <= now + 60000) continue;
        const home = isHomeDay(b, date);
        list.push({
          id: BASE_ID + list.length,
          title: home ? t('rem.homeTitle', { program: programName }) : t('rem.title', { program: programName, time: fmtTime(b.start_time) }),
          body: home ? (b.home_note || t('rem.homeBody')) : t('rem.body', { batch: b.name }),
          schedule: { at, allowWhileIdle: true },
        });
      }
    }
    if (list.length) await LN.schedule({ notifications: list });
  } catch { /* reminders are a nice-to-have: never break the app for them */ }
}

export function setReminders(on) { localStorage.setItem(KEY, on ? 'on' : 'off'); }

// Minutes the time zone is ahead of UTC right now (India: 330).
function tzOffsetMinutes(timeZone) {
  const d = new Date();
  const local = new Date(d.toLocaleString('en-US', { timeZone }));
  const utc = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
  return Math.round((local - utc) / 60000);
}

const CALL_ID = 7200;                      // video call reminders: 7200 to 7299

/** One reminder 5 minutes before each scheduled video call. Safe to call often. */
export async function scheduleCallReminders(meetings, { timeZone = 'Asia/Kolkata', server = false } = {}) {
  const LN = plugin();
  if (!LN) return;
  try {
    const pending = await LN.getPending();
    const ours = (pending?.notifications || []).filter(n => n.id >= CALL_ID && n.id < CALL_ID + 100);
    if (ours.length) await LN.cancel({ notifications: ours.map(n => ({ id: n.id })) });
    const soon = Date.now() + 60000;
    const list = meetings
      .filter(m => m.status === 'scheduled' && Date.parse(m.starts_at) - 5 * 60000 > soon)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .slice(0, 100)
      .map((m, i) => {
        const time = new Date(m.starts_at).toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
        return { id: CALL_ID + i, title: t('rem.callTitle', { time }), body: m.title, schedule: { at: new Date(Date.parse(m.starts_at) - 5 * 60000), allowWhileIdle: true } };
      });
    if (server || !remindersOn() || !list.length) return;
    let perm = await LN.checkPermissions();
    if (perm.display === 'prompt' || perm.display === 'prompt-with-rationale') perm = await LN.requestPermissions();
    if (perm.display === 'granted') await LN.schedule({ notifications: list });
  } catch { /* reminders are a nice-to-have: never break the app for them */ }
}
