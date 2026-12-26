// Keeps the app's own files on the phone, so it opens at once and also without internet.
// Versioned files (?v=…), fonts and vendor files never change: always from the phone.
// The page itself: shown from the phone, a new version is fetched behind it for the next start.
// Only this site's files are kept. Family data and videos (Supabase) never pass through here.
const CACHE = 'dawnce-app-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const fixed = u => u.searchParams.has('v') || /\/(vendor|fonts)\//.test(u.pathname);

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return;
  const page = e.request.mode === 'navigate';
  if (page && !/\/app\/(index\.html)?$/.test(u.pathname)) return;
  // One saved copy of the page, whatever ?demo= or #tab it was opened with. A sign-in link is only in the #.
  const key = page ? new Request(new URL('./', self.registration.scope).href) : e.request;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(key);
    if (hit && !page && fixed(u)) return hit;
    const fresh = fetch(page ? key.url : e.request, page ? { cache: 'no-cache' } : undefined).then(async r => {
      if (r.ok && r.type === 'basic') { await c.put(key, r.clone()); if (page) await tidy(c, r.clone()); }
      return r;
    });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  })());
});

// After a new page arrives: fetch its files now, and drop files of older versions.
async function tidy(c, res) {
  const html = await res.text();
  const v = html.match(/app\.js\?v=(\d+)/)?.[1];
  if (!v) return;
  const urls = [...html.matchAll(/(?:src|href)="([^"]+\?v=\d+)"/g)].map(m => new URL(m[1], self.registration.scope).href);
  const got = await Promise.all(urls.map(async x => { if (await c.match(x)) return true; try { await c.add(x); return true; } catch { return false; } }));
  if (!got.every(Boolean)) return; // keep the old files until the new set is complete
  for (const k of await c.keys()) { const kv = new URL(k.url).searchParams.get('v'); if (kv && kv !== v) await c.delete(k); }
}
