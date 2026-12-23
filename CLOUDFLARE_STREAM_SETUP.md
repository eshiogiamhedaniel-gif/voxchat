# VoxChat public video and live streaming setup

## Live broadcast provider

VoxChat uses **Cloudflare Stream WebRTC** for creator broadcasts and viewer playback. It uses browser-native WHIP/WHEP WebRTC, so creators can go live from a phone browser and viewers can watch from the app without each viewer connecting directly to the creator's phone. Cloudflare operates the media delivery network.

Cloudflare's current documentation says Stream WebRTC supports sub-second broadcasts to large audiences. WebRTC live inputs are not currently recorded and do not provide Cloudflare live viewer-count analytics; VoxChat tracks current signed-in viewers in Firestore. See:
- https://developers.cloudflare.com/stream/webrtc/
- https://developers.cloudflare.com/stream/examples/browser-based-webrtc/
- https://developers.cloudflare.com/stream/pricing/

## One-time administrator setup

1. Create or sign in to a Cloudflare account and enable a **Cloudflare Stream** subscription.
2. Create a Cloudflare API token with **Stream Write** permission for the correct account.
3. Copy the Cloudflare account ID from the account dashboard.
4. In the Firebase project terminal, set the secrets (the values are entered interactively and are not committed to Git):
   ```bash
   firebase functions:secrets:set CLOUDFLARE_STREAM_API_TOKEN
   firebase functions:secrets:set CLOUDFLARE_ACCOUNT_ID
   ```
5. Deploy the new callable functions and security rules:
   ```bash
   firebase deploy --only functions:createVideoLiveRoom,functions:endVideoLiveRoom,firestore:rules,storage
   ```
   Or deploy all functions and both rulesets:
   ```bash
   firebase deploy --only functions,firestore:rules,storage
   ```
6. Confirm that the app is served over HTTPS and that the Firebase Functions region `europe-west1` is enabled for the project.
7. Test with two signed-in accounts on separate devices: one starts a live broadcast; the other joins, watches, sends chat messages, and leaves; the creator ends the broadcast.

## Cost and billing notes

- Cloudflare Stream WebRTC delivery is currently billed at **$1 per 1,000 delivered minutes**. Delivery is usage-based; a live broadcast with no viewers does not incur delivery minutes.
- WebRTC live input creation requires an active Stream subscription. Check Cloudflare's live pricing before opening public broadcasting.
- Firebase Cloud Functions deployment requires the Firebase project to be on the Blaze (pay-as-you-go) plan. Firestore and Storage usage may also incur charges.
- Set usage alerts and review Cloudflare/Firebase billing before inviting a large audience.

## Current live-mode limitations

- Cloudflare Stream WebRTC broadcasts are not recorded, and live recordings/HLS playback are not supported for this WebRTC mode at present. VoxChat currently provides live playback and chat, not automatic live replay.
- VoxChat's viewer count is the number of signed-in viewers currently connected to the room, not Cloudflare's independent analytics count.
- Live chat is stored in Firestore. Apply moderation, reporting, rate limits, and retention policies before a broad public launch.
