// Calls that ring with the app closed (Android app only).
//
// The phone registers with Firebase and saves its token for the signed-in
// parent (store.savePushToken). When the coach starts a call, the server
// pushes to that token; the app's native code rings (CallRing.java) and, on
// Join, opens the app and hands over the meeting id (DawnceCall.takeJoin).
//
// startPush({ store, lang, onJoin, onPush })
//   onJoin(meetingId)  Join was tapped on the ring
//   onPush(data)       a call push arrived while the app is open
// stopPush(store)      sign-out: this phone stops ringing for this person
// ringStatus()         { notifications, fullScreen } or null in a browser
// openRingSettings()

const plugins = () => window.Capacitor?.Plugins || {};
const native = () => !!window.Capacitor?.isNativePlatform?.();
const KEY = 'dawnce-push-token';

export const pushSupported = () => native() && !!plugins().PushNotifications;

let started = false;
export async function startPush({ store, lang, onJoin, onPush }) {
  if (!native() || started) return;
  started = true;
  const call = plugins().DawnceCall;
  if (call) {
    const take = async () => {
      try {
        const { meeting } = await call.takeJoin();
        if (meeting) onJoin(meeting);
      } catch { /* old app build */ }
    };
    call.addListener('join', take);
    take();
  }
  const push = plugins().PushNotifications;
  if (!push) return;
  try {
    push.addListener('registration', async ({ value }) => {
      try {
        await store.savePushToken(value, lang);
        localStorage.setItem(KEY, value);
      } catch { /* offline: saved next time the app opens */ }
    });
    push.addListener('pushNotificationReceived', n => onPush?.(n?.data || {}));
    let perm = await push.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await push.requestPermissions();
    if (perm.receive !== 'granted') return;
    await push.register();
  } catch { /* no Google Play services on this phone: the live card still works */ }
}

export async function stopPush(store) {
  const token = localStorage.getItem(KEY);
  if (!token) return;
  localStorage.removeItem(KEY);
  try { await store.dropPushToken(token); } catch { /* signed out already */ }
}

export async function ringStatus() {
  const call = plugins().DawnceCall;
  if (!native() || !call?.ringStatus) return null;
  try { return await call.ringStatus(); } catch { return null; }
}

export const openRingSettings = () => plugins().DawnceCall?.openRingSettings?.();
