// Supabase store: the live backend. Tables, security rules and the video
// bucket are defined in ../../supabase/schema.sql.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { DEFAULT_SETTINGS } from './util.js?v=202612191910';

const BUCKET = 'practice-videos';

export function createSupabaseStore(cfg) {
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  // Plain words for the errors parents actually meet.
  const nice = msg => {
    if (/failed to fetch|network|load failed|fetch failed/i.test(msg) || !navigator.onLine) return 'No internet connection. Check your data or Wi-Fi and try again.';
    if (/invalid login credentials/i.test(msg)) return 'Email or password is wrong. Try again.';
    if (/user already registered/i.test(msg)) return 'This email already has an account. Sign in instead.';
    return msg;
  };
  const check = ({ data, error }) => {
    if (error) throw new Error(nice(error.message || String(error)));
    return data;
  };

  async function profileFor(user) {
    if (!user) return null;
    const rows = check(await sb.from('profiles').select('*').eq('id', user.id));
    return { user: { id: user.id, email: user.email }, profile: rows[0] || null };
  }

  return {
    demo: false,
    async session() {
      const { data } = await sb.auth.getSession();
      return profileFor(data.session?.user);
    },
    async signIn(email, password) {
      const data = check(await sb.auth.signInWithPassword({ email: email.trim(), password }));
      return profileFor(data.user);
    },
    async signUp({ email, password, full_name, phone }) {
      const data = check(await sb.auth.signUp({
        email: email.trim(), password,
        options: { data: { full_name, phone } },
      }));
      if (!data.session) return { confirm: true };
      return profileFor(data.user);
    },
    async signOut() { await sb.auth.signOut(); },
    async resetPassword(email) {
      check(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.href.split('#')[0] }));
    },
    async list(table, match = {}, { order = 'created_at', asc = false } = {}) {
      let q = sb.from(table).select('*');
      for (const [k, v] of Object.entries(match)) q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v);
      if (order) q = q.order(order, { ascending: asc });
      return check(await q.limit(5000));
    },
    async insert(table, row) {
      return check(await sb.from(table).insert(row).select().single());
    },
    async update(table, id, patch) {
      return check(await sb.from(table).update(patch).eq('id', id).select().single());
    },
    async remove(table, id) {
      check(await sb.from(table).delete().eq('id', id));
    },
    async addLead(row) {
      // Visitors may insert a lead but not read leads back, so no .select().
      check(await sb.from('leads').insert({ status: 'new', ...row }));
    },
    async upload(file, path) {
      check(await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'video/mp4', upsert: false }));
      return path;
    },
    async mediaUrl(path) {
      if (!path) return '';
      const data = check(await sb.storage.from(BUCKET).createSignedUrl(path, 60 * 60));
      return data.signedUrl;
    },
    async leaderboard(batchId, month) {
      return check(await sb.rpc('leaderboard', { p_batch: batchId, p_month: month }));
    },
    async storageUsage() {
      const rows = check(await sb.rpc('storage_usage'));
      return rows?.[0] || { files: 0, bytes: 0 };
    },
    async getSettings() {
      const rows = check(await sb.from('settings').select('*').eq('id', 1));
      return { ...DEFAULT_SETTINGS, ...(rows[0] || {}) };
    },
    async saveSettings(patch) {
      check(await sb.from('settings').upsert({ id: 1, ...patch }));
    },
  };
}
