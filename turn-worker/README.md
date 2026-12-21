# VoxChat TURN relay setup

The call page can use short-lived TURN credentials from a Cloudflare Worker. The Worker keeps the Cloudflare API token off the public GitHub Pages site.

## 1. Create Cloudflare TURN credentials

1. In the Cloudflare dashboard, open **Realtime / Calls** and create a TURN key.
2. Create an API token with the permission required to generate TURN credentials for that key.
3. Do not paste the token or key ID into this repository or into the browser app.

## 2. Deploy the Worker

1. Create a Cloudflare Worker and deploy `turn-worker/worker.js`.
2. Add the Worker environment variable `CF_TURN_KEY_ID` with the TURN key ID.
3. Add the Worker secret `CF_TURN_API_TOKEN` with the API token.
4. Keep the Worker URL private until configured in the app.

The Worker only accepts requests whose Origin is `https://eshiogiamhedaniel-gif.github.io`, returns no-store responses, and asks Cloudflare for credentials with a 24-hour lifetime.

## 3. Enable it in VoxChat

In `call.html`, set `TURN_CREDENTIALS_URL` to the deployed Worker URL, for example:

```js
const TURN_CREDENTIALS_URL='https://your-worker.your-subdomain.workers.dev';
```

Commit the change. The call page will fetch fresh TURN ICE servers before creating its WebRTC connection. If the Worker is not configured or unreachable, VoxChat falls back to its existing STUN-only connection.

## Important

The Worker is source code only until it is deployed and supplied with valid Cloudflare credentials. TURN will not be active in the live app until those setup steps and the URL configuration are completed. Never commit API tokens or TURN secrets.
