# VoxChat TURN relay setup

VoxChat can use Cloudflare Realtime TURN to relay WebRTC audio/video when a direct STUN connection cannot work. The TURN key secret stays inside a Cloudflare Worker; the public GitHub Pages app receives only short-lived connection credentials.

## 1. Create a Cloudflare TURN key

1. Sign in to Cloudflare and open **Realtime > TURN Server**.
2. Create a TURN key and securely save both its **key ID** and **secret**. The secret is shown only when created.
3. If creating the key through the Cloudflare API instead, the account API token needs a Realtime permission such as **Realtime Admin**, **Realtime**, or **Calls Write**. This account API token is only for key creation; it is not the secret used by the Worker.

Official guide: https://developers.cloudflare.com/realtime/turn/generate-credentials/

## 2. Deploy the Worker

1. Install the Cloudflare Wrangler CLI, then from the repository root run `cd turn-worker` followed by `npx wrangler deploy`. The included `wrangler.toml` supplies the Worker name and entry point.
2. Add these Worker secrets:
   - `CF_TURN_KEY_ID`: the TURN key ID.
   - `CF_TURN_KEY_SECRET`: the TURN key secret (the secret returned when creating the TURN key).
   - `FIREBASE_WEB_API_KEY`: VoxChat's Firebase Web API key, available in the Firebase project configuration.
3. Set the three secrets with `npx wrangler secret put CF_TURN_KEY_ID`, `npx wrangler secret put CF_TURN_KEY_SECRET`, and `npx wrangler secret put FIREBASE_WEB_API_KEY` (paste each value only into the secure CLI prompt). Then run `npx wrangler deploy` and copy the Worker URL.

The Worker checks the request's Origin and verifies the Firebase ID token against Firebase Authentication before issuing credentials. CORS alone is not treated as authentication. TURN credentials are generated with a 24-hour lifetime and returned with no-store caching.

## 3. Connect the Worker to VoxChat

In `call.html`, replace the empty value below with the deployed Worker URL:

```js
const TURN_CREDENTIALS_URL='https://your-worker.your-subdomain.workers.dev/turn-credentials';
```

Commit the change. VoxChat will send the signed-in user's Firebase ID token to the Worker and add the returned ICE servers to the WebRTC connection. If the Worker is unavailable, the app falls back to STUN.

## 4. Test

Sign in to VoxChat on two devices and test a voice call and a video call, including across different mobile networks. For a strict relay test, use the browser's WebRTC diagnostics and confirm that a candidate of type `relay` is selected. Do not publish TURN key secrets or copy them into `call.html`.

## Important

The Worker source and Wrangler configuration are committed, but GitHub Pages does not deploy Cloudflare Workers. TURN will not be active until you deploy the Worker, add all three Worker secrets, and set `TURN_CREDENTIALS_URL` in `call.html`.
