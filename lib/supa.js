// Supabase store: the live backend. Tables, security rules and the video
// bucket are defined in ../../supabase/schema.sql.
// Served from our own site (web/vendor/README.md), not from esm.sh at every start.
import { createClient } from '../vendor/supabase-js-2.49.1.js?v=202612292247';
import { DEFAULT_SETTINGS } from './util.js?v=202612292247';
import { t } from './i18n.js?v=202612292247';

const BUCKET = 'practice-videos';
// The plain-English errors raised by meeting_token() in meetings.sql, in the parent's language.
const CALL_ERRORS = [
  [/has not started this call yet/i, 'call.notStarted'],
  [/this call has ended/i, 'call.ended'],
  [/does not exist any more/i, 'call.gone'],
  [/not set up yet/i, 'call.notSetUp'],
  [/please sign in again/i, 'err.signInAgain'],
  [/enough for today: 10 videos/i, 'err.videoLimit'],
  [/task is not open yet/i, 'task.notOpen'],
  [/task is over/i, 'task.over'],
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
    // Supabase's built-in mailer sends only 2 emails an hour for the whole studio.
    if (/email rate limit|over_email_send_rate_limit/i.test(msg)) return t('err.emailLimit');
    if (/too many requests|rate limit|\b50[234]\b|service unavailable|bad gateway|gateway time-?out/i.test(msg)) return t('err.busy');
    for (const [re, key] of CALL_ERRORS) if (re.test(msg)) return t(key);
    return msg;
  };
  const check = ({ data, error }) => {
    if (error) throw new Error(nice(error.message || String(error)));
    return data;
  };

  // "Forgot password?" mails a link back to this page. Opening it signs the
  // person in from the link (PASSWORD_RECOVERY) without a password they know,
  // so ui.js asks for a new one straight away. (Until 2026-12-21 nothing did.)
  sb.auth.onAuthStateChange(event => {
    if (event !== 'PASSWORD_RECOVERY') return;
    const setPassword = async pw => check(await sb.auth.updateUser({ password: pw }));
    setTimeout(() => dispatchEvent(new CustomEvent('dawnce:recovery', { detail: { setPassword } })), 0);
  });

  async function profileFor(user) {
    if (!user) return null;
    const rows = check(await sb.from('profiles').select('*').eq('id', user.id));
    return { user: { id: user.id, email: user.email }, profile: rows[0] || null };
  }

  return {
    demo: false,
    async session() {
      const { data, error } = await sb.auth.getSession();
      // No internet while the hourly sign-in renewal is due: still signed in, just offline.
      if (error && !data.session && (error.name === 'AuthRetryableFetchError' || !navigator.onLine)) throw new Error(nice(error.message || ''));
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
    // scope 'local': signing out on the laptop must not also sign the parent's phone out
    // (the default signs out every device), and it still works offline.
    async signOut() { await sb.auth.signOut({ scope: 'local' }); },
    async resetPassword(email) {
      check(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.href.split('#')[0] }));
    },
    // Supabase answers at most 1000 rows per request (the project's max_rows), so
    // bigger tables come in pages of 1000. Before 2026-12-21 this asked for 5000
    // in one go and silently got the newest 1000: the portal would have lost
    // attendance older than about two weeks of a full studio.
    // since: ['date', '2026-01-01'] keeps only rows from that value on.
    async list(table, match = {}, { order = 'created_at', asc = false, since = null } = {}) {
      const PAGE = 1000, out = [];
      for (let from = 0; ; from += PAGE) {
        let q = sb.from(table).select('*');
        for (const [k, v] of Object.entries(match)) q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v);
        if (since) q = q.gte(since[0], since[1]);
        // id as the tie-breaker keeps rows with the same date or time in the same
        // order on every page, so none is skipped or repeated between pages.
        if (order) q = q.order(order, { ascending: asc }).order('id', { ascending: true });
        const rows = check(await q.range(from, from + PAGE - 1));
        out.push(...rows);
        if (rows.length < PAGE || out.length >= 50000) return out;
      }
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
    async answerRecording(meetingId, ok) {
      return check(await sb.rpc('answer_recording', { p_meeting: meetingId, p_ok: ok }));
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
        .subscribe(status => { if (status === 'SUBSCRIBED') cb({}); }); // also after a lost connection: fetch what was missed
      return () => { sb.removeChannel(ch); };
    },
  };
}
