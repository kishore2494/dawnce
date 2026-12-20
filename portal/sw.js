// Coach portal service worker: shows the coach's notifications (new trial
// request, "I've paid", online payment, new practice video) even when the
// portal tab is closed. Sent by the Edge Function coach-push.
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
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find(c => c.url.startsWith(self.registration.scope));
    if (tab) { await tab.focus(); return tab.navigate ? tab.navigate(url).catch(() => tab.postMessage({ type: 'open', url })) : tab.postMessage({ type: 'open', url }); }
    return self.clients.openWindow(url);
  })());
});
