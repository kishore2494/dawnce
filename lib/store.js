// One data API for every page. It uses Supabase when config.js has a URL,
// and the in-browser demo store when it does not.
//
// API (all async):
//   session()                          -> { user: {id, email}, profile } | null
//   signIn(email, password)            -> session
//   signUp({email, password, full_name, phone}) -> session | { confirm: true }
//   signOut(), resetPassword(email)
//   list(table, match = {}, {order, asc, since}) -> rows (all of them, paged past Supabase's 1000-row cap; since: [column, from value])
//   insert(table, row) -> row          update(table, id, patch) -> row
//   remove(table, id)
//   addLead(row)                       public form, no login
//   upload(file, path) -> path         mediaUrl(path) -> playable URL
//   getSettings('app'?) -> settings          saveSettings(patch)
//   leaderboard(batchId, 'YYYY-MM')    -> [{student_id, first_name, points, videos, classes}]
//   insertMany(table, rows) -> rows
//   meetingToken(meetingId)            -> {url, token, room, name, coach}  (LiveKit pass; the coach's call also goes live)
//   upload(file, path, onProgress, bucket) / mediaUrl(path, bucket) / removeFile(path, bucket)  bucket: 'practice-videos' (default) or 'lessons'
//   setTeamMember(email, 'trainer'|'admin'|'parent', batchIds)  head coach only (supabase/roles.sql)
//   deleteAccount()   the signed-in parent deletes their account (login, profile, children's videos)
//   saveWebPush(endpoint, p256dh, auth, device) / deleteWebPush(endpoint)  the coach's browser gets notifications (coach only)
//   savePushToken(token, 'en'|'ta', remind) this phone rings for the signed-in parent's calls (Android app);
//                                      remind: the server also sends class and call reminders to it
//   dropPushToken(token)               stop ringing on this phone (sign-out)
//   claimFeesPaid(ids, ref) -> n        parent says these fees were paid by UPI (coach confirms)
//   makeMonthFees('YYYY-MM') -> n       coach: make the month's fees for active children
//   feeFor(studentId) -> amount         the child's fee: own, else batch, else default
//   payment({action, ...})              Edge Function "pay": 'order' or 'verify' (Razorpay)
//   paymentKeysStatus() / setPaymentKeys(keyId, secret, webhookSecret)   coach: Razorpay keys
//   onMeetings(cb) -> unsubscribe      cb({eventType, new, old}) on any change to meetings (sync, not async)
import { CONFIG } from '../config.js?v=202612262130';

// With a live backend, the demo can still be opened with ?demo=1 (for showing the app
// to new parents or the team) and left with the "Exit" button or ?demo=0.
const DEMO_KEY = 'dawnce-demo-on';
try {
  const q = new URLSearchParams(location.search).get('demo');
  if (q === '1') localStorage.setItem(DEMO_KEY, '1');
  if (q === '0') localStorage.removeItem(DEMO_KEY);
} catch { /* storage blocked: stay live */ }
export const hasBackend = !!CONFIG.supabaseUrl;
export const isDemo = !hasBackend || (() => { try { return localStorage.getItem(DEMO_KEY) === '1'; } catch { return false; } })();
export function setDemo(on) {
  if (on) localStorage.setItem(DEMO_KEY, '1'); else localStorage.removeItem(DEMO_KEY);
  location.href = location.pathname;
}
let impl;

export async function store() {
  if (!impl) {
    impl = isDemo
      ? (await import('./demo.js?v=202612262130')).createDemoStore()
      : (await import('./supa.js?v=202612262130')).createSupabaseStore(CONFIG);
  }
  return impl;
}
