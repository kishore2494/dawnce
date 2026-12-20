// Supabase store: the live backend. Tables, security rules and the video
// bucket are defined in ../../supabase/schema.sql.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { DEFAULT_SETTINGS } from './util.js?v=202612201650';
import { t } from './i18n.js?v=202612201650';

const BUCKET = 'practice-videos';
// The plain-English errors raised by meeting_token() in meetings.sql, in the parent's language.
const CALL_ERRORS = [
  [/has not started this call yet/i, 'call.notStarted'],
  [/this call has ended/i, 'call.ended'],
  [/does not exist any more/i, 'call.gone'],
  [/not set up yet/i, 'call.notSetUp'],
  [/please sign in again/i, 'err.signInAgain'],
];

export function createSupabaseStore(cfg) {
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  // Plain words for the errors parents actually meet.
  const nice = msg => {
    if (/failed to fetch|network|load failed|fetch failed/i.test(msg) || !navigator.onLine) return t('err.offline');
    if (/invalid login credentials/i.test(msg)) return t('err.login');
    if (/user already registered/i.test(msg)) return t('err.exists');
    for (const [re, key] of CALL_ERRORS) if (re.test(msg)) return t(key);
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
    async signUp({ email, password, full_name, phone, consent, media_ok }) {
      const data = check(await sb.auth.signUp({
        email: email.trim(), password,
        options: { data: { full_name, phone, consent: consent === true, media_ok: media_ok === true } },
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
    async insertMany(table, rows) {
      if (!rows.length) return [];
      return check(await sb.from(table).insert(rows).select());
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
    // Sends the file with XMLHttpRequest, which reports progress (fetch cannot),
    // so a parent on slow mobile data sees it moving. Same endpoint and rules
    // as sb.storage.upload.
    async upload(file, path, onProgress, bucket = BUCKET) {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error(t('err.signInAgain'));
      await new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('POST', `${cfg.supabaseUrl}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
        x.setRequestHeader('Authorization', 'Bearer ' + session.access_token);
        x.setRequestHeader('apikey', cfg.supabaseAnonKey);
        x.setRequestHeader('Content-Type', file.type || 'video/mp4');
        x.setRequestHeader('x-upsert', 'false');
        x.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
        x.onload = () => {
          if (x.status < 300) return resolve();
          let m = x.responseText; try { m = JSON.parse(m).message || m; } catch {}
          reject(new Error(nice(m || t('err.upload', { n: x.status }))));
        };
        x.onerror = () => reject(new Error(nice('Failed to fetch')));
        x.send(file);
      });
      return path;
    },
    async mediaUrl(path, bucket = BUCKET) {
      if (!path) return '';
      const data = check(await sb.storage.from(bucket).createSignedUrl(path, 60 * 60));
      return data.signedUrl;
    },
    async removeFile(path, bucket = BUCKET) {
      if (path) check(await sb.storage.from(bucket).remove([path]));
    },
    async leaderboard(batchId, month) {
      return check(await sb.rpc('leaderboard', { p_batch: batchId, p_month: month }));
    },
    async storageUsage() {
      const rows = check(await sb.rpc('storage_usage'));
      return rows?.[0] || { files: 0, bytes: 0 };
    },
    // 'app': the parent app's view (no private columns). The coach reads the table.
    async getSettings(scope) {
      const rows = check(scope === 'app' ? await sb.from('app_settings').select('*') : await sb.from('settings').select('*').eq('id', 1));
      return { ...DEFAULT_SETTINGS, ...(rows[0] || {}) };
    },
    async saveSettings(patch) {
      check(await sb.from('settings').upsert({ id: 1, ...patch }));
    },
    async meetingToken(id) {
      return check(await sb.rpc('meeting_token', { p_meeting: id }));
    },
    async setTeamMember(email, role, batches = []) {
      return check(await sb.rpc('set_team_member', { p_email: email, p_role: role, p_batches: batches }));
    },
    async saveWebPush(endpoint, p256dh, auth, device) {
      check(await sb.rpc('save_web_push', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_device: device }));
    },
    async deleteWebPush(endpoint) {
      check(await sb.rpc('delete_web_push', { p_endpoint: endpoint }));
    },
    async savePushToken(token, lang, remind = null) {
      check(await sb.rpc('save_push_token', { p_token: token, p_platform: 'android', p_lang: lang, p_remind: remind }));
    },
    async dropPushToken(token) {
      check(await sb.rpc('drop_push_token', { p_token: token }));
    },
    // Fees (supabase/fees.sql) and online payment (Edge Function "pay").
    async claimFeesPaid(ids, ref) {
      return check(await sb.rpc('claim_fees_paid', { p_fees: ids, p_ref: ref || '' }));
    },
    async makeMonthFees(month) {
      return check(await sb.rpc('make_month_fees', { p_month: month }));
    },
    async feeFor(studentId) {
      return check(await sb.rpc('fee_for', { p_student: studentId }));
    },
    async payment(body) {
      const { data, error } = await sb.functions.invoke('pay', { body });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* not JSON */ }
        throw new Error(nice(msg));
      }
      return data;
    },
    // Deletes the signed-in parent's account (supabase/functions/account), then signs out here.
    async deleteAccount() {
      const { data, error } = await sb.functions.invoke('account', { body: { action: 'delete' } });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch { /* not JSON */ }
        throw new Error(nice(msg));
      }
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
      return data;
    },
    async paymentKeysStatus() {
      return check(await sb.rpc('payment_keys_status'))?.[0] || { key_id: '', has_secret: false, has_webhook: false };
    },
    async setPaymentKeys(keyId, keySecret, webhookSecret) {
      check(await sb.rpc('set_payment_keys', { p_key_id: keyId, p_key_secret: keySecret ?? null, p_webhook_secret: webhookSecret ?? null }));
    },
    functionsUrl: cfg.supabaseUrl + '/functions/v1/',
    onMeetings(cb) {
      const ch = sb.channel('meetings-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'meetings' }, p => cb(p))
        .subscribe();
      return () => { sb.removeChannel(ch); };
    },
  };
}
