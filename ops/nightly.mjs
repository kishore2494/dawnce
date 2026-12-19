// Nightly job for Dawnce, run by GitHub Actions (.github/workflows/nightly.yml in the hosting repo).
//  1. Keeps the free Supabase project awake (free projects pause after 7 days without use).
//  2. Deletes the FILE of reviewed practice videos older than settings.video_keep_days.
//     The video row, stars and feedback stay, so badges and points do not change.
//  3. Fails (GitHub then emails the repo owner) when video storage passes ALERT_GB.
// Needs repo secrets SUPABASE_URL and SUPABASE_SERVICE_KEY. Node 20+, no packages.
const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY;
const ALERT_GB = Number(process.env.ALERT_GB || 0.8); // free plan: 1 GB of files
const BUCKET = 'practice-videos';
if (!URL_ || !KEY) { console.log('SUPABASE_URL / SUPABASE_SERVICE_KEY not set: nothing to do.'); process.exit(0); }

const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
async function api(path, opts = {}) {
  const r = await fetch(URL_ + path, { ...opts, headers: { ...h, ...(opts.headers || {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path} -> ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const [settings] = await api('/rest/v1/settings?id=eq.1&select=video_keep_days');
const days = settings?.video_keep_days ?? 30;
console.log(`Project awake. Keeping reviewed video files for ${days} days.`);

if (days > 0) {
  const before = new Date(Date.now() - days * 864e5).toISOString();
  const old = await api(`/rest/v1/videos?select=id,storage_path&status=eq.reviewed&storage_path=not.is.null&reviewed_at=lt.${before}&limit=500`);
  if (old.length) {
    await api(`/storage/v1/object/${BUCKET}`, { method: 'DELETE', body: JSON.stringify({ prefixes: old.map(v => v.storage_path) }) });
    const ids = old.map(v => v.id).join(',');
    await api(`/rest/v1/videos?id=in.(${ids})`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ storage_path: null, file_deleted_at: new Date().toISOString() }) });
  }
  console.log(`Cleared ${old.length} old video files.`);
}

// Size of what is left: sum of video sizes recorded at upload.
const rows = await api('/rest/v1/videos?select=size_bytes&storage_path=not.is.null');
const gb = rows.reduce((a, v) => a + (Number(v.size_bytes) || 0), 0) / 1024 ** 3;
console.log(`Video files now: ${rows.length}, ${gb.toFixed(2)} GB (alert at ${ALERT_GB} GB).`);
if (gb > ALERT_GB) {
  console.error(`Video storage is ${gb.toFixed(2)} GB. Lower video_keep_days in Settings or move to the Supabase Pro plan.`);
  process.exit(1);
}
