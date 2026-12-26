// Error reports from real phones (table client_errors, supabase/errors.sql).
// Loaded by ui.js, so the app, the portal, the trial form and the delete page all
// report uncaught errors. At most 5 different errors per page load, sent with the
// public key only (no sign-in, no names): the page, the error, the browser, the
// site version. Nothing is sent in demo mode or when the error is only "offline".
import { CONFIG } from '../config.js?v=202612262135';
import { isDemo } from './store.js?v=202612262135';

const MAX = 5;
const seen = new Set();
// Noise that says nothing about our code: no internet, browser quirks,
// errors from other sites' scripts (browsers hide those as "Script error.").
const IGNORE = /failed to fetch|networkerror|load failed|network request failed|the internet connection|resizeobserver loop|^script error\.?$|aborterror|the operation was aborted/i;

let build = '';
import('../build.js?v=202612262135').then(m => { build = m.BUILD || ''; }).catch(() => {}); // made by deploy-pages.sh

function send(message, stack) {
  try {
    message = String(message || '').trim();
    if (!message || !CONFIG.supabaseUrl || isDemo || IGNORE.test(message) || !navigator.onLine) return;
    const key = message.slice(0, 120);
    if (seen.has(key) || seen.size >= MAX) return;
    seen.add(key);
    fetch(`${CONFIG.supabaseUrl}/rest/v1/client_errors`, {
      method: 'POST',
      keepalive: true,
      headers: {
        apikey: CONFIG.supabaseAnonKey,
        Authorization: `Bearer ${CONFIG.supabaseAnonKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        page: (location.pathname + location.hash.split(/[?&=]/)[0]).slice(0, 200), // no tokens from a sign-in link
        message: message.slice(0, 500),
        stack: String(stack || '').slice(0, 2000) || null,
        ua: navigator.userAgent.slice(0, 300),
        build: build.slice(0, 40) || null,
      }),
    }).catch(() => {});
  } catch { /* reporting must never break the page */ }
}

addEventListener('error', e => {
  // A failed <img> or <script> load also fires 'error' but has no message: skip it.
  if (e.message) send(e.message, e.error?.stack || `${e.filename || ''}:${e.lineno || ''}:${e.colno || ''}`);
});
addEventListener('unhandledrejection', e => {
  const r = e.reason;
  send(r?.message || (typeof r === 'string' ? r : ''), r?.stack);
});

// For code that catches an error but still wants the team to know.
export const reportError = (err, where = '') => send((where ? where + ': ' : '') + (err?.message || err), err?.stack);
