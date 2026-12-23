# VoxChat live transcription (ElevenLabs Scribe)

This Cloudflare Worker issues short-lived ElevenLabs Scribe tokens. It does not deploy the deferred Cloudflare TURN relay.

## One-time GitHub Actions setup (phone-friendly)

In the VoxChat GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with permission to edit Workers for the correct account.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID.

Do not paste either value into source files or chat. After both secrets are saved, the workflow deploys automatically on a change under `scribe-worker/`, or can be started from **Actions → Deploy VoxChat Scribe Worker → Run workflow**.

## Worker runtime secrets

After the Worker exists, add these as Cloudflare Worker secrets (not GitHub source files):

- `ELEVENLABS_API_KEY`: an ElevenLabs API key with Speech to Text access.
- `FIREBASE_WEB_API_KEY`: VoxChat's Firebase Web API key from Firebase project settings.

Use Cloudflare Dashboard → Workers & Pages → `voxchat-scribe` → Settings → Variables and Secrets → Add secret. Alternatively use Wrangler's secure prompts: `npx wrangler secret put ELEVENLABS_API_KEY` and `npx wrangler secret put FIREBASE_WEB_API_KEY`.

## Connection

The browser client in `call.html` calls `https://voxchat-scribe.<your-worker-subdomain>.workers.dev/scribe-token`. The current client URL is configured for the existing VoxChat Worker hostname. If the Cloudflare account's Workers subdomain differs, update `SCRIBE_TOKEN_URL` in `call.html` to the deployed Worker URL plus `/scribe-token`.

The Worker accepts requests only from the VoxChat GitHub Pages origin, verifies the signed-in user's Firebase ID token through Firebase Authentication, and requests a single-use realtime Scribe token. The ElevenLabs API key never reaches the browser.

## Notes

- The client streams 16 kHz mono PCM audio to Scribe over a WebSocket and displays partial and committed text.
- Each caller runs their own transcription stream; VoxChat labels each stream with that caller's account name/number.
- Scribe usage is metered by ElevenLabs. Check your Speech to Text pricing and quota before extended call testing.
