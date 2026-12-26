// Calls that ring with the app closed (Android app only).
//
// The phone registers with Firebase and saves its token for the signed-in
// parent (store.savePushToken). When the coach starts a call, the server
// pushes to that token; the app's native code rings (CallRing.java) and, on
// Join, opens the app and hands over the meeting id (DawnceCall.takeJoin).
//
// startPush({ store, lang, remind, onJoin, onPush, onSaved })
//   remind             the parent's "Remind me" switch: the server sends class
//                      and call reminders to this phone (supabase/remind.sql)
//   onJoin(meetingId)  Join was tapped on the ring
//   onPush(data)       a push arrived while the app is open
//   onSaved()          the token is saved: the server now sends the reminders
//   onOpen('fees')     a fee notification was tapped
// pushReady()          this phone's token is saved (reminders come by push)
// setPushRemind(store, on) the parent flipped the "Remind me" switch
// stopPush(store)      sign-out: this phone stops ringing for this person
// ringStatus()         { notifications, fullScreen } or null in a browser
// openRingSettings()
// canShareNative(), shareNative(title, text)  Android share sheet
// canShareImageNative(), shareImageNative(base64, name, text)  share a picture
// openUpiNative(url)   opens a UPI app from the Android app (null in a browser)

const plugins = () => window.Capacitor?.Plugins || {};
const native = () => !!window.Capacitor?.isNativePlatform?.();
const KEY = 'dawnce-push-token';

export const pushSupported = () => native() && !!plugins().PushNotifications;

export const pushReady = () => native() && !!localStorage.getItem(KEY);

let started = false;
let saved = null;     // { token, lang } once saved this session
let wantRemind = true; // the switch as it is now (it can change before the token arrives)
export async function startPush({ store, lang, remind = true, onJoin, onPush, onSaved, onOpen }) {
  if (!native() || started) return;
  started = true;
  wantRemind = remind;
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
    // A fee notification was tapped (APK 0.11+).
    const open = async () => {
      try {
        const { open: what } = await call.takeOpen();
        if (what) onOpen?.(what);
      } catch { /* older app build */ }
    };
    call.addListener('open', open);
    open();
    // An event sent while the app was in the background can be lost: ask again when it comes to the front.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { take(); open(); } });
  }
  const push = plugins().PushNotifications;
  if (!push) return;
  try {
    push.addListener('registration', async ({ value }) => {
      try {
        let sent;
        do { sent = wantRemind; await store.savePushToken(value, lang, sent); } while (sent !== wantRemind); // the switch was flipped during the save
        localStorage.setItem(KEY, value);
        saved = { token: value, lang };
        onSaved?.();
      } catch { /* offline: saved next time the app opens */ }
    });
    push.addListener('pushNotificationReceived', n => onPush?.(n?.data || {}));
    let perm = await push.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await push.requestPermissions();
    if (perm.receive !== 'granted') return;
    await push.register();
  } catch { /* no Google Play services on this phone: the live card still works */ }
}

export async function setPushRemind(store, on) {
  wantRemind = on;
  if (!saved) return; // not registered yet: the save on registration uses the new value
  try { await store.savePushToken(saved.token, saved.lang, on); } catch { /* saved again next start */ }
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

/** In the Android app: the share sheet (the WebView has no navigator.share). -> false when not available. */
export const canShareNative = () => native() && !!plugins().DawnceCall?.shareText;
export const shareNative = (title, text) => plugins().DawnceCall.shareText({ title, text });

/** In the Android app: shares a PNG (base64, no data: prefix) with a text, through WhatsApp, Instagram… */
export const canShareImageNative = () => native() && !!plugins().DawnceCall?.shareImage;
export const shareImageNative = (base64, name, text) => plugins().DawnceCall.shareImage({ base64, name, text });

/** In the Android app: opens a upi:// link in GPay, PhonePe… without leaving the
 *  page (following the link from the WebView breaks the app's bridge).
 *  -> true opened, false no UPI app, null not the app (or an older app): follow the link. */
export async function openUpiNative(url) {
  const open = native() && plugins().DawnceCall?.openUpi;
  if (!open) return null;
  try { return !!(await plugins().DawnceCall.openUpi({ url })).opened; } catch { return null; }
}
