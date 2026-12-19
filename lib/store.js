// One data API for every page. It uses Supabase when config.js has a URL,
// and the in-browser demo store when it does not.
//
// API (all async):
//   session()                          -> { user: {id, email}, profile } | null
//   signIn(email, password)            -> session
//   signUp({email, password, full_name, phone}) -> session | { confirm: true }
//   signOut(), resetPassword(email)
//   list(table, match = {}, {order, asc}) -> rows
//   insert(table, row) -> row          update(table, id, patch) -> row
//   remove(table, id)
//   addLead(row)                       public form, no login
//   upload(file, path) -> path         mediaUrl(path) -> playable URL
//   getSettings() -> settings          saveSettings(patch)
//   leaderboard(batchId, 'YYYY-MM')    -> [{student_id, first_name, points, videos, classes}]
import { CONFIG } from '../config.js?v=202612191622';

export const isDemo = !CONFIG.supabaseUrl;
let impl;

export async function store() {
  if (!impl) {
    impl = isDemo
      ? (await import('./demo.js?v=202612191622')).createDemoStore()
      : (await import('./supa.js?v=202612191622')).createSupabaseStore(CONFIG);
  }
  return impl;
}
