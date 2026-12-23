# VoxChat live transport architecture

## Stable UI contract

`page-videos.html` owns the live UI, Firebase Auth session, room title/status, viewer list, chat, and local camera permissions. It calls a provider adapter and does not construct WHIP/WHEP URLs or implement signaling itself.

Current adapter: `firestore-webrtc-provider.js`

- `createFirestoreLiveProvider({ db })`
- `startHost({ roomId, uid, stream, onViewerCount })`
- `joinViewer({ roomId, uid, stream })`
- Both sessions return `close()`.

Room documents and chat remain provider-neutral:
- `videoLives/{roomId}`: host, title, status, viewer count, timestamps.
- `videoLives/{roomId}/messages/{messageId}`: chat messages.
- Viewer-specific SDP/ICE data is isolated under `viewers/{viewerUid}`.

## Current free transport

The Firestore adapter uses direct WebRTC peer connections and public STUN only. The host sends a separate peer connection to each viewer. There is no TURN relay, SFU, Cloudflare Stream, or Cloud Function in the live path.

This is a small-room prototype, not a broadcast CDN. Expect roughly 1–3 viewers on a good mobile connection, with no guaranteed minimum. Host upload bandwidth grows with every viewer. Some mobile carrier NATs, corporate networks, and restrictive firewalls will prevent direct connections.

## Face Blur

`face-blur.js` runs MediaPipe Face Detector locally, draws a blurred patch over detected face boxes, and publishes the processed canvas using `HTMLCanvasElement.captureStream()`. The original audio tracks are attached to the canvas stream. The browser needs network access to download the MediaPipe WASM/model on first use.

## Later scale-up migration

Keep the page contract, room/chat schema, and blur processor unchanged. Add a second provider adapter that implements the same `startHost` / `joinViewer` / `close` contract using Cloud Functions plus Cloudflare Stream or an SFU. Switch the provider factory/configuration in one place; do not put provider-specific signaling in the page UI.

## Limits and analytics

- Viewer count is the count of current Firestore viewer documents. A force-closed browser may leave a stale document until it is cleaned up.
- Video view counts and sponsored impression/click counts are intentionally not incremented by untrusted clients. Those metrics are unavailable/limited until a trusted backend or anti-abuse design is added.
- Sponsored video delivery still uses the existing `getSponsoredCampaigns` callable so private campaign budget/payment fields are not exposed to every signed-in client. That existing ad-delivery callable remains a Functions/Blaze dependency; the live transport itself does not call Functions. Sponsored impression/click analytics and video view counts are disabled/limited in the client.
