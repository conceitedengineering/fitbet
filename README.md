# Fitbet

A prediction market for friends where you stake exercise reps instead of money. Ask a yes or no question, put push-ups (or pull-ups, burpees, dips, squats, sit-ups) on a side, and when the market resolves, everyone on the losing side pays their reps on video. The person they owe watches the video, or watches live, and approves it.

There's no currency anywhere: no money, no tokens, no payments.

It runs on Cloudflare's free plan, and it's a progressive web app, so it installs to the home screen on iPhone, Android and desktop.

## How it's built

| Part | What it uses | Free plan limits that matter |
| --- | --- | --- |
| Web app | React, Tailwind and shadcn/ui with a frosted-glass theme (light and dark), built with Vite; PWA via `vite-plugin-pwa` | Static files are served free |
| API | One Cloudflare Worker (`worker/src`) | 100,000 requests a day, 10 ms CPU per request |
| Data | Cloudflare D1 (SQLite) | 5 GB storage, 5 million rows read and 100,000 rows written a day |
| Proof videos | Stored in D1 too, split into 1.9 MB chunks | Clips are capped at 30 MB; in-app recording runs at about 6 MB a minute |
| Live video | WebRTC between the two phones; a SQLite-backed Durable Object passes the setup messages | Durable Objects with SQLite storage are on the free plan |
| Sign-in | Username and passcode, hashed with PBKDF2; sessions in an HttpOnly cookie | |
| Camera rep counting | MediaPipe Pose Landmarker (lite) running in the browser, push-ups and pull-ups only | Runs on the phone; the runtime is served by Fitbet and the 5 MB model comes from Google's model storage, cached after first use |

Nothing here needs a card on file. If videos outgrow D1 later, Cloudflare R2 would be the next step, but R2 asks for billing details even on its free tier.

## Deploying to Cloudflare

You need Node 22.13 or newer and a Cloudflare account.

```sh
npm install
npx wrangler login                 # opens the browser once
npx wrangler whoami                # check you're on the right account
npx wrangler d1 create fitbet      # prints a database_id
```

Paste the `database_id` into `wrangler.jsonc` (it replaces the row of zeros), then:

```sh
npm run db:migrate:remote          # creates the tables in D1
npm run deploy                     # builds the web app and deploys the Worker
```

Wrangler prints the address, `https://fitbet.<your-subdomain>.workers.dev`. Later deploys are just `npm run deploy`, plus `npm run db:migrate:remote` when a new file appears in `worker/migrations`.

## Running it locally

```sh
npm install
npm run db:migrate:local
npm run dev                        # builds the app and runs the Worker at http://localhost:8787
```

For live-reloading UI work, run `npx wrangler dev` in one terminal and `npm run dev:web` in another (Vite on 5173 forwards `/api` to the Worker).

Phones only open the camera on `https`, so test recording on the deployed site, or put a tunnel in front of your local Worker.

```sh
npm test                           # settling logic and API tests (node:test)
```

The API tests run against an in-memory SQLite stand-in for D1 (`test/d1-shim.js`), so they need no Cloudflare runtime.

## How a market works

1. Someone asks a question that resolves yes or no and sets when betting closes.
2. People stake reps on a side. A stake is one exercise and 1 to 500 reps. You can add to your side, but not switch sides.
3. The odds come from effort on each side. Exercises are weighted into push-up equivalents (a pull-up counts as 3, a burpee or dip as 2, a squat or sit-up as half), so a market can mix exercises. The barbell shows it: blue plates for yes on the left, red for no on the right.
4. The person who made the market calls the result: yes, no, or called off.
5. Settling: every loser owes exactly the reps they staked, in the exercise they staked, split between the winners in proportion to each winner's effort and rounded so the total never changes. If one side is empty, or the market is called off, nobody owes anything.

The logic is in `shared/core.js`, used by both the Worker and the web app, and tested in `test/core.test.js`.

## Paying up

- **Record**: record in the browser (mp4 on Safari, webm elsewhere) at a size that keeps files small. Recording stops itself at three minutes. For push-ups and pull-ups the camera counts reps for you (below); for everything else, tap the big counter after each rep.
- **Upload**: send a clip you already filmed, up to 30 MB.
- **Live**: the person you owe opens the debt and watches your camera in real time, with your rep count on their screen. It's recorded too and sent when you finish.

Only the person owed can approve, and they can ask for a redo with a note. Only the two people involved can see a debt or its videos.

### Camera rep counting

For push-ups and pull-ups, Fitbet tracks your arms with an on-device pose model while you record or go live, and counts reps as you do them. The count is saved with the video, and the person approving sees "The camera counted N of M reps" above it.

- **Push-up:** a rep counts when your elbows bend past 100° and you come back up past 150°.
- **Pull-up:** a rep counts when your chin gets above your hands with elbows bent, and the next needs you to hang with straight arms first.
- The rules are in `shared/repcount.js` and tested in `test/repcount.test.js`.

It's an aid, not a referee: the count is worked out on the phone that recorded it, so the person owed still watches the video and decides. Uploaded clips aren't counted. If the model can't load, recording falls back to tapping.

## Project layout

```
shared/core.js           Exercises, odds, projected returns, settling (pure functions)
worker/src/index.js      Worker entry: /api/* goes to the API, everything else to the web app
worker/src/api.js        The HTTP API
worker/src/auth.js       Passcode hashing and session tokens
worker/src/live.js       Durable Object for live sessions
worker/src/relay.js      Which live messages each side may send
worker/migrations/       D1 schema
web/src/                 React app: screens/, components/ui/ (shadcn), lib/
web/public/              Icons and fonts (Barlow, SIL Open Font License)
wrangler.jsonc           Cloudflare config
tools/make-icons.py      Redraws the app icons (needs Pillow)
```

## API

JSON over HTTP. Sign-in sets an HttpOnly cookie; native apps can send the returned `token` as `Authorization: Bearer <token>` instead.

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/api/signup` | `{ handle, name?, passcode }` | Passcode at least 6 characters |
| POST | `/api/login` | `{ handle, passcode }` | 8 wrong tries lock that username for 15 minutes |
| POST | `/api/logout` | | |
| GET | `/api/me` | | Current person or `null` |
| GET | `/api/exercises` | | Exercise list with weights |
| GET | `/api/markets?status=open\|settled` | | Markets with pools and odds |
| POST | `/api/markets` | `{ question, details?, closesAt }` | `question` must end with `?` |
| GET | `/api/markets/:id` | | Market, bets and, once settled, who owes whom |
| POST | `/api/markets/:id/bets` | `{ side, exercise, reps }` | |
| POST | `/api/markets/:id/resolve` | `{ outcome: yes\|no\|void }` | Creator only; creates the debts |
| GET | `/api/ledger` | | Your debts both ways, with totals per exercise |
| GET | `/api/obligations/:id` | | One debt with its videos |
| POST | `/api/obligations/:id/proofs` | raw video | Headers: `Content-Type: video/*`, `X-Proof-Kind: recorded\|upload\|live`, optional `X-Reps-Counted` (tapped), `X-CV-Reps` (camera count, push-ups and pull-ups only), `X-Note` (URI-encoded) |
| GET | `/api/proofs/:id/video` | | The video, with Range support |
| POST | `/api/proofs/:id/review` | `{ decision: approve\|reject, note }` | Person owed only; rejecting needs a note |
| GET (WebSocket) | `/api/obligations/:id/live` | | Live session: receives `hello`, `peer`, `signal`, `proof`, `review`; sends `{ type: offer\|answer\|ice\|reps\|bye, payload }` |

Errors come back as `{ "error": "message" }` with a 4xx status.

## Not built yet

- **Groups.** Everyone with an account sees every market. Friend groups or invite links would be next.
- **Passcode reset.** There's no email, so a forgotten passcode means a new account.
- **Live video on strict networks.** Live sessions use public STUN servers, which work on most home and mobile networks. Some networks need a TURN relay, which isn't set up.
- **Notifications.** Nobody is told when a market resolves or a video arrives, except during a live session. Web push would fit.
- **Camera counting for other exercises.** Only push-ups and pull-ups are counted on camera; the rest are tapped.
- **Native apps.** Not started; the API above is meant to serve them.
