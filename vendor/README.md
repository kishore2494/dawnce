# Third-party code, served from our own site

Copied from esm.sh on 2026-12-21 so the app does not depend on esm.sh being up: before this, every app start fetched supabase-js from esm.sh (about 7 files), and an esm.sh outage would have stopped the app and the portal from starting.

| File | Library | Licence | Source |
|---|---|---|---|
| `supabase-js-2.49.1.js` | @supabase/supabase-js 2.49.1 (bundled with auth-js, postgrest-js, realtime-js, storage-js, functions-js) | MIT | `https://esm.sh/@supabase/supabase-js@2.49.1/es2020/supabase-js.bundle.mjs`, with its one import of `/node/buffer.mjs` pointed at `./node-buffer.js` |
| `node-buffer.js` | Buffer polyfill used by supabase-js (from esm.sh's unenv node shims) | MIT | `https://esm.sh/node/buffer.mjs` |
| `livekit-client-2.26.3.js` | livekit-client 2.26.3, video calls (loaded only when a call opens) | Apache-2.0 | `https://esm.sh/livekit-client@2.26.3/es2020/livekit-client.bundle.mjs` |

To update one: download the new version the same way, give the file the new version number in its name, and change the import in `web/lib/supa.js` or `web/lib/call.js`. Never edit these files by hand.
