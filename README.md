# Fitbet

A prediction market for friends where you stake exercise reps instead of money. Ask a yes or no question, put push-ups (or pull-ups, burpees, dips, squats, sit-ups) on a side, and when the market resolves, everyone on the losing side pays their reps on video. The person they owe watches the video, or watches live, and approves it.

There is no currency anywhere in the app: no money, no tokens, no payments.

It's a progressive web app, so it runs in any modern browser and installs to the home screen on iPhone, Android and desktop.

## Two ways to run it

- **Web demo (GitHub Pages).** The whole app runs in your browser: data is kept in local storage, videos in IndexedDB, and the five demo friends and markets load on first visit. Each browser tab can be signed in as a different person, so open two tabs to play both sides. Live video works between two tabs on the same device; across two phones it needs the server version. Pushing to `main` builds and deploys it with `.github/workflows/pages.yml`.
- **Server version.** Node and SQLite, shared between everyone who connects, with live video between different devices. This is what native apps would talk to.

## Run it locally

You need Node 22.13 or newer. There's one dependency (Express) and no build step. The database is SQLite through Node's built-in `node:sqlite`.

```sh
npm install
npm run seed     # five friends, five markets, one settled market with reps owed
npm start        # http://localhost:3000
```

Open http://localhost:3000, pick a person and you're in. Open a second browser (or a private window) as someone else to play the other side.

```sh
npm test               # settling logic, server API and in-browser API tests
npm run dev            # restarts the server when files change
npm run build:pages    # builds the web demo into dist/
npm run preview:pages  # builds it and serves it at http://localhost:4173/fitbet/
```

Settings, all optional:

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `FITBET_DB` | `data/fitbet.db` | SQLite file |
| `HTTPS_CERT`, `HTTPS_KEY` | unset | Serve over https with this certificate |

### Trying it on a phone

Browsers only open the camera on `https` or `localhost`, so a phone on your Wi-Fi needs https. The simplest local route is [mkcert](https://github.com/FiloSottile/mkcert):

```sh
mkcert -install
mkcert 192.168.1.20 localhost          # your computer's LAN address
HTTPS_CERT=192.168.1.20+1.pem HTTPS_KEY=192.168.1.20+1-key.pem npm start
```

Then open `https://192.168.1.20:3000` on the phone (the phone has to trust the mkcert root; mkcert's README covers that). From there, Share > Add to Home Screen on iPhone, or Install app in Chrome on Android.

## How a market works

1. Someone asks a question that resolves yes or no and sets when betting closes.
2. People stake reps on a side. A stake is one exercise and a number of reps (1 to 500). You can add to your side, but not switch sides.
3. The odds come from effort on each side. Exercises are weighted into push-up equivalents (a pull-up counts as 3, a burpee or dip as 2, a squat or sit-up as half), so a market can mix exercises. The barbell on each market shows this: blue plates for yes on the left, red plates for no on the right.
4. The person who made the market calls the result: yes, no, or called off.
5. Settling: every loser owes exactly the reps they staked, in the exercise they staked. Those reps are split between the winners in proportion to each winner's effort, rounded so the total never changes. If nobody was on the losing side, or nobody was on the winning side, nobody owes anything. A called-off market owes nothing.

The logic lives in `public/shared/core.js`, which the server and the browser both load, and it's covered by `test/core.test.js`.

## Paying up

Every debt is paid with video, three ways:

- **Record**: record in the browser with the phone's camera (MediaRecorder; mp4 on Safari, webm on Chrome and Firefox). A big tap target counts reps as you go, and you can switch between the front and back camera.
- **Upload a clip**: send a video you already filmed, up to 200 MB.
- **Do it live**: the person you owe opens the debt from their ledger and watches your camera in real time (WebRTC, peer to peer, signalled through the Fitbet server). Your rep count shows on their screen as you tap. The session is recorded too and sent when you finish, so they approve it the same way.

The person owed approves the video, or asks for a redo with a note. Only they can approve, and you can't approve your own reps. The ledger shows what you owe and what you're owed per exercise, and what's been paid.

## Project layout

```
public/shared/core.js       Exercises, odds, projected returns, settling (pure functions)
public/shared/seed-data.js  Demo people and markets
public/local-api.js         The same API running in the browser, for the web demo
src/app.js         HTTP API, video uploads, live session signalling
src/db.js          SQLite schema
src/server.js      Starts the server (http, or https with a certificate)
src/seed.js        Resets data/fitbet.db with demo people and markets
public/            The web app: index.html, app.js (screens), ui.js (barbell and helpers),
                   video.js (camera, recorder, live), api.js, styles.css, sw.js, manifest
tools/build-pages.mjs  Builds the web demo into dist/
tools/make-icons.py    Redraws the app icons (needs Pillow)
test/              node:test suites
```

## API

The web app talks to the server only through this JSON API, so a native iOS or Android client can use the same endpoints. Sign-in is a cookie (`fitbet_uid`) set by `POST /api/session`.

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| GET | `/api/me` | | Current person or `null` |
| GET | `/api/users` | | Everyone, for the sign-in screen |
| POST | `/api/session` | `{ handle, name? }` | Signs in, creating the person if new |
| POST | `/api/logout` | | |
| GET | `/api/exercises` | | Exercise list with weights |
| GET | `/api/markets?status=open\|settled` | | Markets with pools and odds |
| POST | `/api/markets` | `{ question, details?, closesAt }` | `question` must end with `?` |
| GET | `/api/markets/:id` | | Market, bets and, once settled, who owes whom |
| POST | `/api/markets/:id/bets` | `{ side, exercise, reps }` | |
| POST | `/api/markets/:id/resolve` | `{ outcome: yes\|no\|void }` | Creator only; creates the debts |
| GET | `/api/ledger` | | Your debts both ways, with totals per exercise |
| GET | `/api/obligations/:id` | | One debt with its videos |
| POST | `/api/obligations/:id/proofs` | raw video body | Headers: `Content-Type: video/*`, `X-Proof-Kind: recorded\|upload\|live`, optional `X-Reps-Counted`, `X-Note` (URI-encoded) |
| POST | `/api/proofs/:id/review` | `{ decision: approve\|reject, note }` | Person owed only; rejecting needs a note |
| GET | `/api/obligations/:id/live/events` | | Server-sent events for a live session: `hello`, `peer`, `signal`, `proof`, `review` |
| POST | `/api/obligations/:id/live/signal` | `{ type: offer\|answer\|ice\|reps\|bye, payload }` | Relayed to the other person |

Errors come back as `{ "error": "message" }` with a 4xx status.

## What's not built yet

- **Real accounts.** Sign-in is "pick a name", with no passwords, which is fine on your own machine and not fine anywhere public. Add proper auth before hosting it.
- **Groups.** Everyone sees every market. Friend groups or invite links would be the next step.
- **Live video across networks.** Live sessions use a public STUN server, which works on the same Wi-Fi and on most home networks. Some mobile and office networks need a TURN relay, which isn't set up.
- **Video storage.** Videos are saved to `data/uploads` on the server's disk. A hosted version would want object storage and a size and retention policy.
- **Notifications.** Nobody is told when a market resolves or a video arrives, except people already on the page during a live session. Web push would fit here.
- **Automatic rep counting.** Reps are counted by tapping. Pose detection in the browser could count them and help the reviewer.
- **Native apps.** Not started; the API above is meant to serve them.

Fonts are Barlow and Barlow Condensed (SIL Open Font License, `public/fonts/OFL.txt`), served from the app so it works offline.
