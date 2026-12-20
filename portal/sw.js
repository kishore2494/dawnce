// Coach portal service worker: shows the coach's notifications (new trial
// request, "I've paid", online payment, new practice video) even when the
// portal tab is closed. Sent by the Edge Function coach-push.
// No fetch handler, on purpose: this worker never caches the portal's files, so a
// deploy (module URLs stamped ?v=…) reaches the coach at the next page load.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Dawnce', body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'Dawnce', {
      body: d.body || '', tag: d.tag, renotify: !!d.tag,
      icon: '../assets/icon-192.png', badge: '../assets/icon-192.png',
      data: { url: d.url || './' }, timestamp: d.sent_at || Date.now(),
    });
    // An open portal tab fetches the news at once.
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'coach-push', tag: d.tag });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  // Only the #page part of the sent link is used, on this portal's own address: the link names
  // the hosted site, and the portal may be open at another address (a test copy, a new domain).
  const scope = self.registration.scope;
  let hash = '';
  try { hash = new URL(e.notification.data?.url || '', scope).hash; } catch { /* no link: just open the portal */ }
  e.waitUntil((async () => {
    const tabs = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(scope));
    const tab = tabs.find(c => c.focused) || tabs.find(c => c.visibilityState === 'visible') || tabs[0];
    if (!tab) return self.clients.openWindow(scope + hash);
    await tab.focus().catch(() => {});
    if (!hash || tab.url.endsWith(hash)) return;
    // Same page, other #page: the portal switches pages without a reload, so an open form stays.
    const url = tab.url.split('#')[0] + hash;
    return tab.navigate ? tab.navigate(url).catch(() => tab.postMessage({ type: 'open', url })) : tab.postMessage({ type: 'open', url });
  })());
});
