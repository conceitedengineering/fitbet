// The Fitbet HTTP API. Runs in a Cloudflare Worker with a D1 database (env.DB)
// and a Durable Object namespace for live sessions (env.LIVE).
// Native apps can use the same endpoints; see the README.
import { EXERCISES, pools, settle, validateStake } from '../../shared/core.js';
import { supportsCv } from '../../shared/repcount.js';
import { hashPasscode, checkPasscode, newToken, sha256 } from './auth.js';

const COOKIE = 'fitbet_session';
const SESSION_DAYS = 90;
export const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
export const CHUNK_BYTES = 1_900_000; // under D1's 2 MB limit for one value
const LOGIN_WINDOW_MIN = 15;
const LOGIN_MAX_FAILURES = 8;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** Route table: [method, pattern, handler]. Patterns use :name for path parts. */
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`);
  routes.push({ method, re, keys, handler });
};

export async function handleApi(request, env, { now = () => new Date() } = {}) {
  const url = new URL(request.url);
  const match = routes.find((r) => r.method === request.method && r.re.test(url.pathname))
    || routes.find((r) => r.method === 'WS' && request.method === 'GET' && r.re.test(url.pathname));
  if (!match) return json({ error: 'Not found.' }, 404);
  const params = Object.fromEntries(match.keys.map((k, i) => [k, decodeURIComponent(url.pathname.match(match.re)[i + 1])]));
  const ctx = { request, env, url, params, db: env.DB, now, user: null };
  try {
    ctx.user = await currentUser(ctx);
    return await match.handler(ctx);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: 'Something broke on the server.' }, 500);
  }
}

// ---- helpers ---------------------------------------------------------------

const iso = (ctx) => ctx.now().toISOString();
const body = async (ctx) => {
  try {
    return await ctx.request.json();
  } catch {
    return {};
  }
};
const signedIn = (ctx) => ctx.user || fail(401, 'Sign in first.');
const id = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) fail(404, 'Not found.');
  return n;
};

function cookieValue(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  // Native clients can send the token as a bearer token instead of a cookie.
  const auth = request.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
}

async function currentUser(ctx) {
  const token = cookieValue(ctx.request);
  if (!token) return null;
  return ctx.db
    .prepare(
      `SELECT u.id, u.handle, u.name FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .bind(await sha256(token), iso(ctx))
    .first();
}

function sessionCookie(ctx, token, maxAge) {
  const secure = ctx.url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function startSession(ctx, user) {
  const token = newToken();
  const expires = new Date(ctx.now().getTime() + SESSION_DAYS * 86400000).toISOString();
  await ctx.db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), user.id, expires).run();
  return json({ user, token }, 200, { 'Set-Cookie': sessionCookie(ctx, token, SESSION_DAYS * 86400) });
}

function checkHandle(raw) {
  const handle = String(raw || '').trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{2,20}$/.test(handle)) fail(400, 'Usernames are 2 to 20 letters, numbers or underscores.');
  return handle;
}

// ---- accounts ----------------------------------------------------------------

route('GET', '/api/me', async (ctx) => json({ user: ctx.user }));

route('POST', '/api/signup', async (ctx) => {
  const b = await body(ctx);
  const handle = checkHandle(b.handle);
  const name = String(b.name || '').trim().slice(0, 40) || handle;
  const passcode = String(b.passcode || '');
  if (passcode.length < 6) fail(400, 'Use a passcode of at least 6 characters.');
  if (passcode.length > 128) fail(400, 'That passcode is too long.');
  const taken = await ctx.db.prepare('SELECT 1 FROM users WHERE handle = ?').bind(handle).first();
  if (taken) fail(409, `@${handle} is taken. Try another username, or sign in if it’s yours.`);
  const res = await ctx.db
    .prepare('INSERT INTO users (handle, name, pass_hash) VALUES (?, ?, ?)')
    .bind(handle, name, await hashPasscode(passcode))
    .run();
  return startSession(ctx, { id: res.meta.last_row_id, handle, name });
});

route('POST', '/api/login', async (ctx) => {
  const b = await body(ctx);
  const handle = String(b.handle || '').trim().toLowerCase().replace(/^@/, '');
  const since = new Date(ctx.now().getTime() - LOGIN_WINDOW_MIN * 60000).toISOString();
  const { n } = await ctx.db.prepare('SELECT count(*) AS n FROM login_failures WHERE handle = ? AND at > ?').bind(handle, since).first();
  if (n >= LOGIN_MAX_FAILURES) fail(429, `Too many wrong passcodes for @${handle}. Try again in ${LOGIN_WINDOW_MIN} minutes.`);
  const row = await ctx.db.prepare('SELECT id, handle, name, pass_hash FROM users WHERE handle = ?').bind(handle).first();
  const ok = row ? await checkPasscode(String(b.passcode || ''), row.pass_hash) : false;
  if (!ok) {
    await ctx.db.prepare('INSERT INTO login_failures (handle, at) VALUES (?, ?)').bind(handle, iso(ctx)).run();
    fail(401, 'That username and passcode don’t match.');
  }
  await ctx.db.prepare('DELETE FROM login_failures WHERE handle = ? OR at < ?').bind(handle, since).run();
  return startSession(ctx, { id: row.id, handle: row.handle, name: row.name });
});

route('POST', '/api/logout', async (ctx) => {
  const token = cookieValue(ctx.request);
  if (token) await ctx.db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(ctx, '', 0) });
});

route('GET', '/api/exercises', async () => json({ exercises: EXERCISES }));

// ---- markets -----------------------------------------------------------------

async function marketBets(ctx, marketId) {
  const { results } = await ctx.db
    .prepare(
      `SELECT b.id, b.user_id AS userId, u.name, u.handle, b.side, b.exercise, b.reps, b.created_at AS createdAt
       FROM bets b JOIN users u ON u.id = b.user_id WHERE b.market_id = ? ORDER BY b.id`
    )
    .bind(marketId)
    .all();
  return results;
}

function summarize(ctx, m, bets) {
  return {
    id: m.id,
    question: m.question,
    details: m.details,
    createdBy: m.created_by,
    creatorName: m.creator_name,
    closesAt: m.closes_at,
    status: m.status,
    outcome: m.outcome,
    resolvedAt: m.resolved_at,
    createdAt: m.created_at,
    bettingOpen: m.status === 'open' && new Date(m.closes_at) > ctx.now(),
    pools: pools(bets),
    betCount: bets.length,
  };
}

const MARKET_SELECT = 'SELECT m.*, u.name AS creator_name FROM markets m JOIN users u ON u.id = m.created_by';

async function loadMarket(ctx, marketId) {
  return (await ctx.db.prepare(`${MARKET_SELECT} WHERE m.id = ?`).bind(marketId).first()) || fail(404, 'No market with that id.');
}

route('GET', '/api/markets', async (ctx) => {
  signedIn(ctx);
  const filter = ctx.url.searchParams.get('status');
  const where =
    filter === 'open' ? "WHERE m.status = 'open' ORDER BY m.closes_at" : filter === 'settled' ? "WHERE m.status != 'open' ORDER BY m.resolved_at DESC" : "ORDER BY m.status = 'open' DESC, m.closes_at";
  const { results: markets } = await ctx.db.prepare(`${MARKET_SELECT} ${where} LIMIT 200`).all();
  if (!markets.length) return json({ markets: [] });
  // One query for every bet on these markets, then group.
  const ids = markets.map((m) => m.id);
  const { results: bets } = await ctx.db
    .prepare(`SELECT market_id AS marketId, user_id AS userId, side, exercise, reps FROM bets WHERE market_id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids)
    .all();
  const byMarket = new Map(ids.map((i) => [i, []]));
  for (const b of bets) byMarket.get(b.marketId).push(b);
  return json({ markets: markets.map((m) => summarize(ctx, m, byMarket.get(m.id))) });
});

route('POST', '/api/markets', async (ctx) => {
  const user = signedIn(ctx);
  const b = await body(ctx);
  const question = String(b.question || '').trim();
  const details = String(b.details || '').trim();
  const closesAt = new Date(b.closesAt || '');
  if (question.length < 8 || question.length > 160) fail(400, 'Write a question between 8 and 160 characters.');
  if (!question.endsWith('?')) fail(400, 'Phrase it as a yes or no question, ending with a question mark.');
  if (Number.isNaN(closesAt.getTime())) fail(400, 'Pick when betting closes.');
  if (closesAt <= ctx.now()) fail(400, 'Betting has to close in the future.');
  const res = await ctx.db
    .prepare('INSERT INTO markets (question, details, created_by, closes_at) VALUES (?, ?, ?, ?)')
    .bind(question, details.slice(0, 1000), user.id, closesAt.toISOString())
    .run();
  const m = await loadMarket(ctx, res.meta.last_row_id);
  return json({ market: summarize(ctx, m, []) }, 201);
});

route('GET', '/api/markets/:id', async (ctx) => {
  signedIn(ctx);
  const m = await loadMarket(ctx, id(ctx.params.id));
  const bets = await marketBets(ctx, m.id);
  const { results: obligations } = await ctx.db
    .prepare(
      `SELECT o.id, o.debtor_id AS debtorId, d.name AS debtorName, o.creditor_id AS creditorId,
              c.name AS creditorName, o.exercise, o.reps, o.status
       FROM obligations o JOIN users d ON d.id = o.debtor_id JOIN users c ON c.id = o.creditor_id
       WHERE o.market_id = ? ORDER BY o.id`
    )
    .bind(m.id)
    .all();
  return json({ market: summarize(ctx, m, bets), bets, obligations });
});

route('POST', '/api/markets/:id/bets', async (ctx) => {
  const user = signedIn(ctx);
  const m = await loadMarket(ctx, id(ctx.params.id));
  if (m.status !== 'open' || new Date(m.closes_at) <= ctx.now()) fail(409, 'Betting on this market has closed.');
  const b = await body(ctx);
  const stake = { side: b.side, exercise: b.exercise, reps: Number(b.reps) };
  const problem = validateStake(stake);
  if (problem) fail(400, problem);
  const other = await ctx.db
    .prepare('SELECT side FROM bets WHERE market_id = ? AND user_id = ? AND side != ? LIMIT 1')
    .bind(m.id, user.id, stake.side)
    .first();
  if (other) fail(409, `You already bet ${other.side} here. You can add to that side, not switch.`);
  await ctx.db
    .prepare('INSERT INTO bets (market_id, user_id, side, exercise, reps) VALUES (?, ?, ?, ?, ?)')
    .bind(m.id, user.id, stake.side, stake.exercise, stake.reps)
    .run();
  const bets = await marketBets(ctx, m.id);
  return json({ market: summarize(ctx, m, bets), bets }, 201);
});

route('POST', '/api/markets/:id/resolve', async (ctx) => {
  const user = signedIn(ctx);
  const m = await loadMarket(ctx, id(ctx.params.id));
  if (m.created_by !== user.id) fail(403, 'Only the person who made this market can resolve it.');
  if (m.status !== 'open') fail(409, 'This market is already settled.');
  const { outcome } = await body(ctx);
  if (!['yes', 'no', 'void'].includes(outcome)) fail(400, 'Resolve to yes, no or void.');
  const bets = await marketBets(ctx, m.id);
  const rows = settle(bets, outcome);
  // One batch is one transaction. The update only matches an open market, and each
  // insert only runs if this request's update went through (its timestamp is on
  // the row), so two people resolving at once can't create debts twice.
  const at = iso(ctx);
  const statements = [
    ctx.db
      .prepare("UPDATE markets SET status = ?, outcome = ?, resolved_at = ? WHERE id = ? AND status = 'open'")
      .bind(outcome === 'void' ? 'void' : 'resolved', outcome === 'void' ? null : outcome, at, m.id),
    ...rows.map((r) =>
      ctx.db
        .prepare(
          `INSERT INTO obligations (market_id, debtor_id, creditor_id, exercise, reps)
           SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM markets WHERE id = ? AND status != 'open' AND resolved_at = ?)`
        )
        .bind(m.id, r.debtorId, r.creditorId, r.exercise, r.reps, m.id, at)
    ),
  ];
  const results = await ctx.db.batch(statements);
  if (!results[0].meta.changes) fail(409, 'This market is already settled.');
  const fresh = await loadMarket(ctx, m.id);
  return json({ market: summarize(ctx, fresh, bets), obligations: rows });
});

// ---- ledger and proofs -------------------------------------------------------

route('GET', '/api/ledger', async (ctx) => {
  const user = signedIn(ctx);
  const { results: rows } = await ctx.db
    .prepare(
      `SELECT o.id, o.market_id AS marketId, m.question, o.debtor_id AS debtorId, d.name AS debtorName,
              o.creditor_id AS creditorId, c.name AS creditorName, o.exercise, o.reps, o.status,
              o.created_at AS createdAt, o.verified_at AS verifiedAt,
              (SELECT status FROM proofs p WHERE p.obligation_id = o.id ORDER BY p.id DESC LIMIT 1) AS lastProofStatus
       FROM obligations o
       JOIN markets m ON m.id = o.market_id
       JOIN users d ON d.id = o.debtor_id
       JOIN users c ON c.id = o.creditor_id
       WHERE o.debtor_id = ? OR o.creditor_id = ?
       ORDER BY o.status = 'verified', o.id DESC`
    )
    .bind(user.id, user.id)
    .all();
  const totals = {};
  for (const r of rows) {
    const t = (totals[r.exercise] ||= { iOwe: 0, owedToMe: 0, paid: 0, received: 0 });
    const mine = r.debtorId === user.id;
    if (r.status === 'verified') t[mine ? 'paid' : 'received'] += r.reps;
    else t[mine ? 'iOwe' : 'owedToMe'] += r.reps;
  }
  return json({ obligations: rows, totals });
});

async function loadObligation(ctx, obligationId) {
  const me = signedIn(ctx);
  const o =
    (await ctx.db
      .prepare(
        `SELECT o.*, m.question, d.name AS debtor_name, d.handle AS debtor_handle, c.name AS creditor_name, c.handle AS creditor_handle
         FROM obligations o JOIN markets m ON m.id = o.market_id JOIN users d ON d.id = o.debtor_id JOIN users c ON c.id = o.creditor_id
         WHERE o.id = ?`
      )
      .bind(obligationId)
      .first()) || fail(404, 'No debt with that id.');
  if (me.id !== o.debtor_id && me.id !== o.creditor_id) fail(403, 'This is between two other people.');
  return { o, me };
}

async function obligationView(ctx, o) {
  const { results: proofs } = await ctx.db
    .prepare(
      `SELECT p.*, v.mime, v.size FROM proofs p LEFT JOIN videos v ON v.id = p.video_id
       WHERE p.obligation_id = ? ORDER BY p.id DESC`
    )
    .bind(o.id)
    .all();
  return {
    id: o.id,
    marketId: o.market_id,
    question: o.question,
    debtor: { id: o.debtor_id, name: o.debtor_name, handle: o.debtor_handle },
    creditor: { id: o.creditor_id, name: o.creditor_name, handle: o.creditor_handle },
    exercise: o.exercise,
    reps: o.reps,
    status: o.status,
    verifiedAt: o.verified_at,
    proofs: proofs.map((p) => ({
      id: p.id,
      kind: p.kind,
      url: p.video_id ? `/api/proofs/${p.id}/video` : null,
      mime: p.mime,
      size: p.size,
      repsCounted: p.reps_counted,
      cvReps: p.cv_reps,
      note: p.note,
      status: p.status,
      reviewNote: p.review_note,
      reviewedAt: p.reviewed_at,
      createdAt: p.created_at,
    })),
  };
}

route('GET', '/api/obligations/:id', async (ctx) => {
  const { o } = await loadObligation(ctx, id(ctx.params.id));
  return json({ obligation: await obligationView(ctx, o) });
});

route('POST', '/api/obligations/:id/proofs', async (ctx) => {
  const { o, me } = await loadObligation(ctx, id(ctx.params.id));
  if (me.id !== o.debtor_id) fail(403, 'Only the person who owes the reps can send proof.');
  if (o.status === 'verified') fail(409, 'These reps are already verified.');
  if (o.status === 'submitted') fail(409, 'A video is already waiting for review.');
  const h = ctx.request.headers;
  const kind = String(h.get('X-Proof-Kind') || '');
  if (!['recorded', 'upload', 'live'].includes(kind)) fail(400, 'Unknown proof type.');
  const mime = String(h.get('Content-Type') || '').split(';')[0].trim();
  if (!mime.startsWith('video/')) fail(415, 'Send a video file.');
  const declared = Number(h.get('Content-Length') || 0);
  if (declared > MAX_VIDEO_BYTES) fail(413, 'That video is over 30 MB. Record it in Fitbet, or trim it and try again.');
  const bytes = new Uint8Array(await ctx.request.arrayBuffer());
  if (!bytes.length) fail(400, 'Attach a video.');
  if (bytes.length > MAX_VIDEO_BYTES) fail(413, 'That video is over 30 MB. Record it in Fitbet, or trim it and try again.');
  const countedRaw = h.get('X-Reps-Counted');
  const counted = countedRaw == null || countedRaw === '' ? null : Number(countedRaw);
  // The camera count is only kept for exercises the app can count on camera.
  const cvRaw = h.get('X-CV-Reps');
  const cv = cvRaw == null || cvRaw === '' ? null : Number(cvRaw);
  const cvReps = supportsCv(o.exercise) && Number.isInteger(cv) && cv >= 0 && cv <= 10000 ? cv : null;
  let note = '';
  try {
    note = decodeURIComponent(h.get('X-Note') || '').slice(0, 500);
  } catch {
    note = '';
  }

  const chunks = Math.ceil(bytes.length / CHUNK_BYTES);
  const video = await ctx.db
    .prepare('INSERT INTO videos (mime, size, chunks, chunk_size) VALUES (?, ?, ?, ?)')
    .bind(mime, bytes.length, chunks, CHUNK_BYTES)
    .run();
  const videoId = video.meta.last_row_id;
  const writes = [];
  for (let i = 0; i < chunks; i++) {
    writes.push(
      ctx.db.prepare('INSERT INTO video_chunks (video_id, idx, data) VALUES (?, ?, ?)').bind(videoId, i, bytes.slice(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES).buffer)
    );
  }
  writes.push(
    ctx.db
      .prepare('INSERT INTO proofs (obligation_id, kind, video_id, reps_counted, cv_reps, note) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(o.id, kind, videoId, Number.isInteger(counted) && counted >= 0 ? counted : null, cvReps, note),
    ctx.db.prepare("UPDATE obligations SET status = 'submitted' WHERE id = ?").bind(o.id)
  );
  try {
    await ctx.db.batch(writes);
  } catch (err) {
    await ctx.db.prepare('DELETE FROM videos WHERE id = ?').bind(videoId).run();
    throw err;
  }
  await notifyLive(ctx, o.id, 'proof', {});
  const fresh = (await loadObligation(ctx, o.id)).o;
  return json({ obligation: await obligationView(ctx, fresh) }, 201);
});

// Streams a proof video, with Range support so Safari can play it.
route('GET', '/api/proofs/:id/video', async (ctx) => {
  const me = signedIn(ctx);
  const p =
    (await ctx.db
      .prepare(
        `SELECT p.id, p.video_id, o.debtor_id, o.creditor_id, v.mime, v.size, v.chunks, v.chunk_size
         FROM proofs p JOIN obligations o ON o.id = p.obligation_id JOIN videos v ON v.id = p.video_id WHERE p.id = ?`
      )
      .bind(id(ctx.params.id))
      .first()) || fail(404, 'No video with that id.');
  if (me.id !== p.debtor_id && me.id !== p.creditor_id) fail(403, 'This is between two other people.');

  let start = 0;
  let end = p.size - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(ctx.request.headers.get('Range') || '');
  if (range) {
    if (range[1] === '') {
      start = Math.max(0, p.size - Number(range[2]));
    } else {
      start = Number(range[1]);
      if (range[2] !== '') end = Math.min(end, Number(range[2]));
    }
    if (start > end || start >= p.size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${p.size}` } });
    }
    status = 206;
  }
  const first = Math.floor(start / p.chunk_size);
  const last = Math.floor(end / p.chunk_size);
  const { results } = await ctx.db
    .prepare('SELECT idx, data FROM video_chunks WHERE video_id = ? AND idx BETWEEN ? AND ? ORDER BY idx')
    .bind(p.video_id, first, last)
    .all();
  const out = new Uint8Array(end - start + 1);
  let at = 0;
  for (const c of results) {
    const data = new Uint8Array(c.data);
    const chunkStart = c.idx * p.chunk_size;
    const from = Math.max(0, start - chunkStart);
    const to = Math.min(data.length, end - chunkStart + 1);
    out.set(data.subarray(from, to), at);
    at += to - from;
  }
  const headers = {
    'Content-Type': p.mime,
    'Content-Length': String(out.length),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  };
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${p.size}`;
  return new Response(out, { status, headers });
});

route('POST', '/api/proofs/:id/review', async (ctx) => {
  const me = signedIn(ctx);
  const proof = (await ctx.db.prepare('SELECT * FROM proofs WHERE id = ?').bind(id(ctx.params.id)).first()) || fail(404, 'No video with that id.');
  const { o } = await loadObligation(ctx, proof.obligation_id);
  if (me.id !== o.creditor_id) fail(403, 'Only the person owed these reps can review the video.');
  if (proof.status !== 'pending') fail(409, 'This video has already been reviewed.');
  const b = await body(ctx);
  if (!['approve', 'reject'].includes(b.decision)) fail(400, 'Approve or reject.');
  const note = String(b.note || '').trim().slice(0, 500);
  if (b.decision === 'reject' && !note) fail(400, 'Say what was wrong so they can redo it.');
  const at = iso(ctx);
  await ctx.db.batch([
    ctx.db
      .prepare('UPDATE proofs SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = ? WHERE id = ?')
      .bind(b.decision === 'approve' ? 'approved' : 'rejected', me.id, note, at, proof.id),
    b.decision === 'approve'
      ? ctx.db.prepare("UPDATE obligations SET status = 'verified', verified_at = ? WHERE id = ?").bind(at, o.id)
      : ctx.db.prepare("UPDATE obligations SET status = 'owed' WHERE id = ?").bind(o.id),
  ]);
  await notifyLive(ctx, o.id, 'review', { decision: b.decision });
  const fresh = (await loadObligation(ctx, o.id)).o;
  return json({ obligation: await obligationView(ctx, fresh) });
});

// ---- live sessions -------------------------------------------------------------

// The browser opens a WebSocket here. The Worker checks who is calling and
// hands the socket to the Durable Object for this debt, which relays messages.
route('WS', '/api/obligations/:id/live', async (ctx) => {
  if (ctx.request.headers.get('Upgrade') !== 'websocket') fail(426, 'Open this as a WebSocket.');
  const { o, me } = await loadObligation(ctx, id(ctx.params.id));
  if (o.status === 'verified') fail(409, 'These reps are already verified.');
  const role = me.id === o.debtor_id ? 'host' : 'viewer';
  const stub = ctx.env.LIVE.get(ctx.env.LIVE.idFromName(`obligation-${o.id}`));
  return stub.fetch(new Request(`https://live/connect?role=${role}`, ctx.request));
});

async function notifyLive(ctx, obligationId, event, data) {
  if (!ctx.env.LIVE) return;
  try {
    const stub = ctx.env.LIVE.get(ctx.env.LIVE.idFromName(`obligation-${obligationId}`));
    await stub.fetch('https://live/notify', { method: 'POST', body: JSON.stringify({ event, data }) });
  } catch (err) {
    console.warn('Live notify failed', err);
  }
}
