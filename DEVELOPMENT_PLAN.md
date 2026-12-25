# VoxChat Development Plan

Last updated: 25 December 2026

## Product identity

**VoxChat = chat + money + work + Page earning.**

VoxChat is not intended to be a WhatsApp copy. It should connect everyday communication with safe money tools, local services/work, and ways for Page owners and creators to earn.

Build one feature at a time. After each feature, check the affected page on mobile and make sure existing chat, Pages, sign-in and wallet flows still work before starting the next feature.

## Important development rules

- Work on the `voxchat-stabilization` development branch first.
- Do not merge to `main` or change the live website unless the owner explicitly approves.
- Do not build several features together.
- Keep existing Firebase authentication and the current Firebase project. Do not create a second user system.
- Do not put secret keys or passwords in source files.
- Test money features with clearly labelled fake/test money until a real, secure payment provider and server-side ledger are approved.
- Never treat a button or a screen mock-up as a completed feature. A feature is complete only after its data rules, error handling and real device tests pass.
- Preserve existing chat, Pages, calls and wallet behaviour.

## Stage 0 — Finish the current foundation before new features

This stage blocks all new feature coding.

1. **Wallet entry inside Pages**
   - Add/verify a Wallet tile under Page tools in `page.html`.
   - It must open the one wallet page, not a duplicate wallet.
2. **Send money shortcut inside a chat**
   - Add a Send Money entry/button in `chats.html`.
   - It should open the existing wallet/send flow with the current chat contact filled in where safely possible.
   - Do not create a second balance system.
3. **Wallet compatibility**
   - Keep one canonical wallet page named `wallet.html` and verify its test balance, Buy Data, Buy Airtime, Test Fund and history.
   - The development branch currently does not contain `wallet.html`; it has no Wallet tile in `page.html`, and no Send Money control in `chats.html`. The wallet file exists on `main`, but it must be reviewed and brought into the development branch carefully before these links can be tested together.
   - The existing Firestore rules do not yet provide a complete secure server-side wallet transfer/ledger flow. A visible Send Money button alone is not proof that transfers are safe or working.
4. Test sign-in, opening Pages, opening chats, opening the wallet, and returning to chat on Android before moving on.

**Files for Stage 0:** `page.html`, `chats.html`, `wallet.html` and, only if required for secure wallet transfers, the relevant Firestore rules/backend. Do not change unrelated files.

## Previously selected features — planned sequence

After Stage 0 is complete, continue one at a time in this order:

| Order | Feature | Difficulty | Main files likely involved |
|---|---|---|---|
| 1 | Money inside chat / Wallet — send money in a conversation and buy airtime/data for a friend | Hard (money safety and ledger) | `chats.html`, `wallet.html`, Firestore rules, secure backend/payment integration if required |
| 2 | Earn money from Page / creator earnings | Hard | `page.html`, `creator-earnings.html`, `wallet.html`, Firestore rules and secure payout/ledger backend |
| 3 | Shop inside Page | Medium–Hard | `page.html`, `page-manage.html`, likely a dedicated Page shop page, Firestore rules, wallet/checkout flow |
| 4 | Scheduled message + reminder | Medium–Hard | `chats.html`, Firestore rules, scheduled-send backend/worker |
| 5 | Data saver mode | Medium | `chats.html`, `nav.js`, media upload/display helpers |
| 6 | AI summary for group chat | Medium | `chats.html`, `ai.html`, secure AI request integration |
| 7 | Screen sharing for calls | Hard | `call.html`, Firestore call signalling/rules; mobile-browser compatibility testing |

## Newly selected features — exact requested build order

Do these only after Stage 0 and the previously selected feature sequence above. Work on just one at a time.

| New build order | Feature | Difficulty | Main files likely involved | What it should do |
|---|---|---|---|---|
| 1 | **10. Scam Shield** | Medium | `chats.html`; a small new scam-check helper may be added; possibly `ai.html` only if a secure AI check is chosen | Warn before a user opens a suspicious link or sends money after a scam-like message. Detect common fake bank/payment links and pressure tactics. Show a warning, not an automatic accusation. Do not upload private chats to an AI service without clear consent. |
| 2 | **9. Ajo / group savings inside group chat** | Hard | `chats.html`, likely a new `ajo.html`, Firestore rules, secure wallet ledger/backend | Let a group agree on contribution amount and schedule, record who paid, show the collection order, and record each payout. Use a trusted transaction ledger; never rely on users editing balances in the browser. |
| 3 | **16. Anonymous questions for a Page** | Medium | `page.html`, `page-manage.html`, likely a new Page questions page, Firestore rules | Let followers send a question without displaying their name to the Page audience. Protect identity in database access and moderation tools; anonymous to the Page audience does not mean untraceable to the platform for abuse prevention. |
| 4 | **14. Voice room / radio Page** | Hard | `page.html`, likely a new `page-radio.html`, call/audio signalling code, Firestore rules, wallet/gift ledger | Page owner speaks live; followers listen without video to reduce data use and can send gifts. Needs reliable audio distribution, room permissions, listener limits and secure gift accounting. |
| 5 | **13. Find work / services near you** | Hard | likely a new `work.html`, `chats.html`, `wallet.html`, Firestore rules and location/search logic | Help people discover nearby plumbers, tailors, riders, lesson teachers and other service providers; allow chat and safe payment flow. Location permission must be optional, with manual area search as an alternative. |
| 6 | **15. Offline nearby chat** | Very Hard | likely a separate native Android app/module; possibly a shared chat protocol, not just `chats.html` | Send messages nearby over Bluetooth or Wi-Fi without internet. A normal mobile website/PWA cannot reliably access all Bluetooth/Wi-Fi Direct features, especially on Android browsers. This likely needs native Android development and device-to-device testing. |

## Not selected — do not build now

- **11. Split bill**
- **12. Emergency SOS**

Do not add these to the implementation queue unless the owner selects them later.


## Additional selected features — Batch 2 (exact requested build order)

These are added to the plan; none of the earlier selected features are removed or reordered. **Do not start this batch until Stage 0 is finished and tested** (Wallet button inside Pages and Send Money button inside chat). Also finish the earlier selected feature queues above before starting this batch. Build one feature at a time in the exact order below.

| Batch order | Feature | Difficulty | Main files likely involved | What it should do |
|---|---|---|---|---|
| 1 | **29. Voice status** | Medium | status.html or the existing status page, chats.html/status viewer if shared, Firebase Storage rules | Let a user record and post a voice status up to 30 seconds. Followers can listen to it. Add playback, expiry and upload-size checks; test microphone permission on Android. |
| 2 | **28. Daily points / streak** | Hard | likely new rewards.html, nav.js or home entry point, chats.html and status/post activity hooks, Firestore rules, secure reward/ledger service, wallet.html for redemption | Give points for approved daily activities and show a streak. Let users redeem eligible points for data/airtime only after secure checks and a real provider flow exist. Prevent repeat claims, fake activity and changing points from the browser. |
| 3 | **25. Games inside chat — quiz first, then Ludo and Whot** | Medium for quiz; Hard for Ludo/Whot | chats.html, likely new chat-games.html or game modules, Firestore rules; wallet.html only for a safe winner gift | Start with a simple quiz between chat members. Add turn-based Ludo and Whot later as separate game steps. A winner may receive a small Wallet gift only through a secure ledger. No paid entry or chance-based cash prize in the first version. |
| 4 | **32. Challenge for Page** | Medium–Hard | page.html, page-manage.html, likely new page-challenges.html, video upload/storage rules, Firestore rules, wallet.html/secure gift ledger | A Page owner creates a challenge; followers submit video replies; the Page owner or stated judging method chooses a winner, who can receive a money gift through the secure Wallet ledger. Publish clear rules, deadline, moderation and consent before launch. |
| 5 | **26. Listen to music together** | Hard | chats.html, likely new listen-together.html, real-time room signalling/state, Firestore rules | Friends or a group listen in sync while chatting. Use music that users are licensed to play or a properly licensed music provider. Do not upload or stream copyrighted tracks without permission. |
| 6 | **27. Watch video together** | Very Hard | page.html, likely new watch-together.html, video player/synchronisation code, real-time room signalling/state, Firestore rules | Friends watch an eligible Page video together and react live. Use videos VoxChat or the Page owner has permission to show; do not rebroadcast copyrighted videos without rights. Synchronised playback and mobile data use need careful testing. |

## Not selected — additional exclusions

- **30. Make new friends near you** — do not build now.
- **31. Secret diary** — do not build now.

Keep the earlier exclusions **11. Split bill** and **12. Emergency SOS** unchanged. Do not add any of these four excluded features to the implementation queue unless the owner selects them later.

## Difficulty guide

- **Easier / Medium:** Scam Shield basic local checks; anonymous Page questions; data saver; group AI summary; a simple 30-second voice status; a basic quiz game.
- **Medium–Hard:** Shop in Page; scheduled messages; local work/service directory; screen sharing (because browser/device support differs); Page challenges.
- **Hard:** Wallet transfers, creator earnings/payouts, Ajo savings, live voice rooms and gifts; daily points that convert to airtime/data; full Ludo/Whot games; music together.
- **Very Hard:** Offline nearby chat, because reliable Bluetooth/Wi-Fi peer-to-peer support generally requires a native Android app; watch-together video synchronisation and rights-safe playback.

Difficulty is an estimate, not a promise. Payment, privacy, location and real-time communication features need extra security and device testing.

## Implementation progress (25 December 2026)

### Stage 0 — code changes committed; Android verification still pending
- `page.html`: Wallet tile added under Page tools (commit `353670e13a259daf577709501008fce453e3c99c`).
- `chats.html`: Send Money shortcut added; opens `wallet.html` with the current chat contact number prefilled (commit `367da6aa3433f48686b5aa9aa2aa30c4bf9dad29`).
- `wallet.html`: added a clearly labelled local test wallet with test fund, sample data/airtime plan selection, test-only deductions and local history (commit `17eb52582f97935223838e0d98898e63b5ca7796`). It does not move money between users or deliver airtime/data.
- **Still required:** sign in on Android and verify Pages → Wallet, chat → Send Money → Wallet, test balance/fund/history, and return navigation. Stage 0 is not marked complete until those device checks pass.

### Voice status — first implementation committed; device test pending
- `status.html`: added microphone recording with a 30-second automatic stop, a 5 MB audio limit, preview before posting, Firebase Storage upload using the existing status-media path, and audio playback in the status feed.
- Existing status Firestore ownership rules and Storage audio MIME allowance are reused; no new collection or paid backend was added.
- **Still required:** test microphone permission, recording, upload, follower playback, and 24-hour expiry on Android. This is not marked complete until those checks pass.
- Commit: `5f2802b1abf3b641e1d7429a3a58f07d7f17b51c`.

## Completion checklist for every feature

- Works on Android mobile, not only on a desktop.
- Shows clear loading, success and error messages.
- Uses the existing signed-in VoxChat account.
- Firestore rules protect users from changing another person's records or money.
- No real payment is claimed when the app is still in test mode.
- Existing chats, Pages, wallet and calls still open and work.
- Changes are committed to `voxchat-stabilization` and tested before any release decision.
