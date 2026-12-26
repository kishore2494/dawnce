// Notifications on the coach's laptop or phone browser (web push).
//
// The browser subscribes with the studio's VAPID public key (config.js) and
// the subscription is saved for the signed-in coach (store.saveWebPush). The
// Edge Function coach-push then sends: new trial request, "I've paid",
// online payment, new practice video. sw.js shows them.
//
// webPushSupported()          this browser can get notifications
// webPushState() -> 'on' | 'off' | 'blocked' | 'unsupported'
// enableWebPush(store)        asks permission, subscribes, saves -> state
// disableWebPush(store)       unsubscribes and forgets this browser
// startWebPush(store, fn)     keeps this browser's subscription saved; fn(data) when a
//                             notification arrives while the portal is open
import { CONFIG } from '../config.js?v=202612262119';

const SW = 'sw.js'; // next to the portal page, so its scope is the portal
export const webPushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!CONFIG.vapidPublicKey;

const reg = () => navigator.serviceWorker.register(SW);
const b64 = s => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };

export async function webPushState() {
  if (!webPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const r = await navigator.serviceWorker.getRegistration(SW);
  const sub = r && await r.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enableWebPush(store) {
  if (!webPushSupported()) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off';
  const r = await reg();
  await navigator.serviceWorker.ready;
  let sub = await r.pushManager.getSubscription();
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CONFIG.vapidPublicKey) });
  const j = sub.toJSON();
  await store.saveWebPush(j.endpoint, j.keys.p256dh, j.keys.auth, deviceName());
  return 'on';
}

export async function disableWebPush(store) {
  if (!webPushSupported()) return;
  const r = await navigator.serviceWorker.getRegistration(SW);
  const sub = r && await r.pushManager.getSubscription();
  if (!sub) return;
  await store.deleteWebPush(sub.endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** Keeps the saved subscription current (the browser can renew it), and listens for pushes. */
export async function startWebPush(store, onPush) {
  if (!webPushSupported()) return;
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'coach-push') onPush?.(e.data);
    // sw.js: a notification was tapped. Only a page of this site (a #page change, no reload).
    if (e.data?.type === 'open' && e.data.url) { const u = new URL(e.data.url, location.href); if (u.origin === location.origin) location.href = u.href; }
  });
  if (Notification.permission !== 'granted') return;
  try {
    const r = await reg();
    const sub = await r.pushManager.getSubscription();
    if (sub) { const j = sub.toJSON(); await store.saveWebPush(j.endpoint, j.keys.p256dh, j.keys.auth, deviceName()); }
  } catch { /* offline: next time */ }
}

function deviceName() {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Linux';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${br} on ${os}`;
}
