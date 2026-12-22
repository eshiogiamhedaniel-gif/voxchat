# VoxChat live transcription (ElevenLabs Scribe)

This is a separate Cloudflare Worker for issuing short-lived ElevenLabs Scribe tokens. It does not configure or deploy the deferred Cloudflare TURN relay.

## Configure

1. Open the ElevenLabs dashboard and create/copy an API key with Speech to Text access. Keep it private; do not send it in chat or commit it.
2. Install Wrangler if needed, then run `npx wrangler login` to connect your Cloudflare account.
3. From this folder run `npx wrangler secret put ELEVENLABS_API_KEY` and paste the key only into Wrangler's secure prompt.
4. Run `npx wrangler secret put FIREBASE_WEB_API_KEY` and enter VoxChat's Firebase Web API key from the Firebase project settings.
5. Run `npx wrangler deploy`. Copy the Worker URL, for example `https://voxchat-scribe-token.<your-subdomain>.workers.dev`.

The Worker accepts only requests from the VoxChat GitHub Pages origin, checks the signed-in user's Firebase ID token through Firebase Authentication, and requests a single-use realtime Scribe token. The ElevenLabs API key never reaches the browser. Scribe tokens expire after 15 minutes and are consumed on use.

## Connect the browser

Set `SCRIBE_TOKEN_URL` in `call.html` to the deployed URL plus `/scribe-token`. Do not put the ElevenLabs API key in any HTML or JavaScript file.

## Notes

- The client streams 16 kHz mono PCM audio to Scribe over a WebSocket and displays partial and committed text.
- Each caller runs their own transcription stream; VoxChat labels each stream with that caller's account name/number.
- Scribe usage is metered by ElevenLabs. Check your account's Speech to Text pricing and quota before extended call testing.
