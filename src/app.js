import express from 'express';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXERCISES, pools, settle, validateStake, isExercise } from '../shared/core.js';
import { tx } from './db.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const COOKIE = 'fitbet_uid';
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const VIDEO_EXT = { 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

/**
 * Build the Fitbet app around an open database.
 * options.uploadsDir: where proof videos are written.
 * options.now: clock, swappable in tests.
 */
export function createApp(db, { uploadsDir = join(ROOT, 'data/uploads'), now = () => new Date() } = {}) {
  mkdirSync(uploadsDir, { recursive: true });
  const app = express();
  const live = new LiveRooms();

  app.use(express.json({ limit: '64kb' }));
  app.use(express.static(join(ROOT, 'public')));
  app.use('/shared', express.static(join(ROOT, 'shared')));
  app.use('/media', express.static(uploadsDir, { fallthrough: false }));

  // Demo sign-in: whoever you pick, you are. Good enough for a local build.
  app.use((req, _res, next) => {
    const id = Number(parseCookies(req.headers.cookie)[COOKIE]);
    req.user = id ? db.prepare('SELECT id, handle, name FROM users WHERE id = ?').get(id) : null;
    next();
  });
  const signedIn = (req) => req.user || fail(401, 'Sign in first.');

  const q = {
    market: db.prepare('SELECT * FROM markets WHERE id = ?'),
    marketBets: db.prepare(
      `SELECT b.id, b.user_id AS userId, u.name, u.handle, b.side, b.exercise, b.reps, b.created_at AS createdAt
       FROM bets b JOIN users u ON u.id = b.user_id WHERE b.market_id = ? ORDER BY b.id`
    ),
    obligation: db.prepare(
      `SELECT o.*, m.question,
              d.name AS debtorName, d.handle AS debtorHandle,
              c.name AS creditorName, c.handle AS creditorHandle
       FROM obligations o
       JOIN markets m ON m.id = o.market_id
       JOIN users d ON d.id = o.debtor_id
       JOIN users c ON c.id = o.creditor_id
       WHERE o.id = ?`
    ),
    proofs: db.prepare('SELECT * FROM proofs WHERE obligation_id = ? ORDER BY id DESC'),
  };

  // ---- people ------------------------------------------------------------

  app.get('/api/me', (req, res) => res.json({ user: req.user }));

  app.get('/api/users', (_req, res) => {
    res.json({ users: db.prepare('SELECT id, handle, name FROM users ORDER BY name').all() });
  });

  app.post('/api/session', (req, res) => {
    const handle = String(req.body?.handle || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    if (!/^[a-z0-9_]{2,20}$/.test(handle)) fail(400, 'Handles are 2 to 20 letters, numbers or underscores.');
    let user = db.prepare('SELECT id, handle, name FROM users WHERE handle = ?').get(handle);
    if (!user) {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO users (handle, name) VALUES (?, ?)')
        .run(handle, name || handle);
      user = { id: Number(lastInsertRowid), handle, name: name || handle };
    }
    res.setHeader('Set-Cookie', `${COOKIE}=${user.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
    res.json({ user });
  });

  app.post('/api/logout', (_req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });

  app.get('/api/exercises', (_req, res) => res.json({ exercises: EXERCISES }));

  // ---- markets -----------------------------------------------------------

  const summarize = (m) => {
    const bets = q.marketBets.all(m.id);
    const p = pools(bets);
    return {
      id: m.id,
      question: m.question,
      details: m.details,
      createdBy: m.created_by,
      closesAt: m.closes_at,
      status: m.status,
      outcome: m.outcome,
      resolvedAt: m.resolved_at,
      createdAt: m.created_at,
      bettingOpen: m.status === 'open' && new Date(m.closes_at) > now(),
      pools: p,
      betCount: bets.length,
    };
  };

  app.get('/api/markets', (req, res) => {
    const filter = req.query.status;
    const rows =
      filter === 'open'
        ? db.prepare("SELECT * FROM markets WHERE status = 'open' ORDER BY closes_at").all()
        : filter === 'settled'
          ? db.prepare("SELECT * FROM markets WHERE status != 'open' ORDER BY resolved_at DESC").all()
          : db.prepare("SELECT * FROM markets ORDER BY status = 'open' DESC, closes_at").all();
    res.json({ markets: rows.map(summarize) });
  });

  app.post('/api/markets', (req, res) => {
    const user = signedIn(req);
    const question = String(req.body?.question || '').trim();
    const details = String(req.body?.details || '').trim();
    const closesAt = new Date(req.body?.closesAt || '');
    if (question.length < 8 || question.length > 160) fail(400, 'Write a question between 8 and 160 characters.');
    if (!question.endsWith('?')) fail(400, 'Phrase it as a yes or no question, ending with a question mark.');
    if (Number.isNaN(closesAt.getTime())) fail(400, 'Pick when betting closes.');
    if (closesAt <= now()) fail(400, 'Betting has to close in the future.');
    const { lastInsertRowid } = db
      .prepare('INSERT INTO markets (question, details, created_by, closes_at) VALUES (?, ?, ?, ?)')
      .run(question, details.slice(0, 1000), user.id, closesAt.toISOString());
    res.status(201).json({ market: summarize(q.market.get(lastInsertRowid)) });
  });

  app.get('/api/markets/:id', (req, res) => {
    const m = q.market.get(Number(req.params.id)) || fail(404, 'No market with that id.');
    const creator = db.prepare('SELECT id, handle, name FROM users WHERE id = ?').get(m.created_by);
    const obligations = db
      .prepare(
        `SELECT o.id, o.debtor_id AS debtorId, d.name AS debtorName, o.creditor_id AS creditorId,
                c.name AS creditorName, o.exercise, o.reps, o.status
         FROM obligations o JOIN users d ON d.id = o.debtor_id JOIN users c ON c.id = o.creditor_id
         WHERE o.market_id = ? ORDER BY o.id`
      )
      .all(m.id);
    res.json({ market: { ...summarize(m), creator }, bets: q.marketBets.all(m.id), obligations });
  });

  app.post('/api/markets/:id/bets', (req, res) => {
    const user = signedIn(req);
    const m = q.market.get(Number(req.params.id)) || fail(404, 'No market with that id.');
    if (m.status !== 'open' || new Date(m.closes_at) <= now()) fail(409, 'Betting on this market has closed.');
    const stake = { side: req.body?.side, exercise: req.body?.exercise, reps: Number(req.body?.reps) };
    const problem = validateStake(stake);
    if (problem) fail(400, problem);
    const other = db
      .prepare('SELECT side FROM bets WHERE market_id = ? AND user_id = ? AND side != ? LIMIT 1')
      .get(m.id, user.id, stake.side);
    if (other) fail(409, `You already bet ${other.side} here. You can add to that side, not switch.`);
    db.prepare('INSERT INTO bets (market_id, user_id, side, exercise, reps) VALUES (?, ?, ?, ?, ?)').run(
      m.id,
      user.id,
      stake.side,
      stake.exercise,
      stake.reps
    );
    res.status(201).json({ market: summarize(m), bets: q.marketBets.all(m.id) });
  });

  app.post('/api/markets/:id/resolve', (req, res) => {
    const user = signedIn(req);
    const m = q.market.get(Number(req.params.id)) || fail(404, 'No market with that id.');
    if (m.created_by !== user.id) fail(403, 'Only the person who made this market can resolve it.');
    if (m.status !== 'open') fail(409, 'This market is already settled.');
    const outcome = req.body?.outcome;
    if (!['yes', 'no', 'void'].includes(outcome)) fail(400, 'Resolve to yes, no or void.');

    const owed = tx(db, () => {
      const at = now().toISOString();
      db.prepare('UPDATE markets SET status = ?, outcome = ?, resolved_at = ? WHERE id = ?').run(
        outcome === 'void' ? 'void' : 'resolved',
        outcome === 'void' ? null : outcome,
        at,
        m.id
      );
      const rows = settle(q.marketBets.all(m.id), outcome);
      const insert = db.prepare(
        'INSERT INTO obligations (market_id, debtor_id, creditor_id, exercise, reps) VALUES (?, ?, ?, ?, ?)'
      );
      for (const r of rows) insert.run(m.id, r.debtorId, r.creditorId, r.exercise, r.reps);
      return rows;
    });
    res.json({ market: summarize(q.market.get(m.id)), obligations: owed });
  });

  // ---- ledger ------------------------------------------------------------

  app.get('/api/ledger', (req, res) => {
    const user = signedIn(req);
    const rows = db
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
      .all(user.id, user.id);
    const totals = {};
    for (const r of rows) {
      const t = (totals[r.exercise] ||= { iOwe: 0, owedToMe: 0, paid: 0, received: 0 });
      const mine = r.debtorId === user.id;
      if (r.status === 'verified') t[mine ? 'paid' : 'received'] += r.reps;
      else t[mine ? 'iOwe' : 'owedToMe'] += r.reps;
    }
    res.json({ obligations: rows, totals });
  });

  const loadObligation = (req) => {
    const o = q.obligation.get(Number(req.params.id)) || fail(404, 'No obligation with that id.');
    const me = signedIn(req);
    if (me.id !== o.debtor_id && me.id !== o.creditor_id) fail(403, 'This is between two other people.');
    return { o, me };
  };

  const obligationView = (o) => ({
    id: o.id,
    marketId: o.market_id,
    question: o.question,
    debtor: { id: o.debtor_id, name: o.debtorName, handle: o.debtorHandle },
    creditor: { id: o.creditor_id, name: o.creditorName, handle: o.creditorHandle },
    exercise: o.exercise,
    reps: o.reps,
    status: o.status,
    verifiedAt: o.verified_at,
    proofs: q.proofs.all(o.id).map(proofView),
  });

  app.get('/api/obligations/:id', (req, res) => {
    const { o } = loadObligation(req);
    res.json({ obligation: obligationView(o), live: live.forObligation(o.id) });
  });

  // Video arrives as the raw request body; metadata rides in headers.
  app.post(
    '/api/obligations/:id/proofs',
    express.raw({ type: ['video/*', 'application/octet-stream'], limit: MAX_VIDEO_BYTES }),
    (req, res) => {
      const { o, me } = loadObligation(req);
      if (me.id !== o.debtor_id) fail(403, 'Only the person who owes the reps can send proof.');
      if (o.status === 'verified') fail(409, 'These reps are already verified.');
      if (o.status === 'submitted') fail(409, 'A video is already waiting for review.');
      const kind = String(req.headers['x-proof-kind'] || '');
      if (!['recorded', 'upload', 'live'].includes(kind)) fail(400, 'Unknown proof type.');
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) fail(400, 'Attach a video.');
      const mime = String(req.headers['content-type'] || '').split(';')[0].trim();
      const ext = VIDEO_EXT[mime] || 'webm';
      const file = `proof-${o.id}-${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
      writeFileSync(join(uploadsDir, file), body);
      const counted = Number(req.headers['x-reps-counted']);
      const note = decodeHeader(req.headers['x-note']).slice(0, 500);
      const proofId = tx(db, () => {
        const { lastInsertRowid } = db
          .prepare(
            'INSERT INTO proofs (obligation_id, kind, file, mime, size, reps_counted, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
          )
          .run(o.id, kind, file, mime || 'video/webm', body.length, Number.isInteger(counted) ? counted : null, note);
        db.prepare("UPDATE obligations SET status = 'submitted' WHERE id = ?").run(o.id);
        return Number(lastInsertRowid);
      });
      live.notifyProof(o.id, proofId);
      res.status(201).json({ obligation: obligationView(q.obligation.get(o.id)) });
    }
  );

  app.post('/api/proofs/:id/review', (req, res) => {
    const me = signedIn(req);
    const proof = db.prepare('SELECT * FROM proofs WHERE id = ?').get(Number(req.params.id)) || fail(404, 'No proof with that id.');
    const o = q.obligation.get(proof.obligation_id);
    if (me.id !== o.creditor_id) fail(403, 'Only the person owed these reps can review the video.');
    if (proof.status !== 'pending') fail(409, 'This video has already been reviewed.');
    const decision = req.body?.decision;
    if (!['approve', 'reject'].includes(decision)) fail(400, 'Approve or reject.');
    const note = String(req.body?.note || '').trim().slice(0, 500);
    if (decision === 'reject' && !note) fail(400, 'Say what was wrong so they can redo it.');
    const at = now().toISOString();
    tx(db, () => {
      db.prepare('UPDATE proofs SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = ? WHERE id = ?').run(
        decision === 'approve' ? 'approved' : 'rejected',
        me.id,
        note,
        at,
        proof.id
      );
      if (decision === 'approve') {
        db.prepare("UPDATE obligations SET status = 'verified', verified_at = ? WHERE id = ?").run(at, o.id);
      } else {
        db.prepare("UPDATE obligations SET status = 'owed' WHERE id = ?").run(o.id);
      }
    });
    live.notifyReview(o.id, decision);
    res.json({ obligation: obligationView(q.obligation.get(o.id)) });
  });

  // ---- live sessions (WebRTC signalling over server-sent events) --------

  app.get('/api/obligations/:id/live/events', (req, res) => {
    const { o, me } = loadObligation(req);
    const role = me.id === o.debtor_id ? 'host' : 'viewer';
    if (o.status === 'verified') fail(409, 'These reps are already verified.');
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`event: hello\ndata: ${JSON.stringify({ role })}\n\n`);
    live.join(o.id, role, res);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(ping);
      live.leave(o.id, role, res);
    });
  });

  app.post('/api/obligations/:id/live/signal', (req, res) => {
    const { o, me } = loadObligation(req);
    const from = me.id === o.debtor_id ? 'host' : 'viewer';
    const type = String(req.body?.type || '');
    if (!['offer', 'answer', 'ice', 'bye', 'reps'].includes(type)) fail(400, 'Unknown signal.');
    live.send(o.id, from === 'host' ? 'viewer' : 'host', type, req.body?.payload ?? null);
    res.json({ ok: true });
  });

  // ---- errors ------------------------------------------------------------

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That video is over 200 MB.' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something broke on the server.' : err.message });
  });

  app.locals.live = live;
  return app;
}

/** In-memory rooms: one per obligation, with a host (payer) and a viewer (reviewer). */
class LiveRooms {
  constructor() {
    this.rooms = new Map();
  }
  room(id) {
    if (!this.rooms.has(id)) this.rooms.set(id, { host: new Set(), viewer: new Set() });
    return this.rooms.get(id);
  }
  forObligation(id) {
    const r = this.rooms.get(id);
    return { hostOnline: !!r?.host.size, viewerOnline: !!r?.viewer.size };
  }
  join(id, role, res) {
    const r = this.room(id);
    r[role].add(res);
    const other = role === 'host' ? 'viewer' : 'host';
    this.emit(r[other], 'peer', { role, online: true });
    if (r[other].size) this.emit([res], 'peer', { role: other, online: true });
  }
  leave(id, role, res) {
    const r = this.rooms.get(id);
    if (!r) return;
    r[role].delete(res);
    this.emit(r[role === 'host' ? 'viewer' : 'host'], 'peer', { role, online: r[role].size > 0 });
    if (!r.host.size && !r.viewer.size) this.rooms.delete(id);
  }
  send(id, to, type, payload) {
    const r = this.rooms.get(id);
    if (r) this.emit(r[to], 'signal', { type, payload });
  }
  notifyProof(id, proofId) {
    const r = this.rooms.get(id);
    if (r) this.emit([...r.host, ...r.viewer], 'proof', { proofId });
  }
  notifyReview(id, decision) {
    const r = this.rooms.get(id);
    if (r) this.emit([...r.host, ...r.viewer], 'review', { decision });
  }
  emit(targets, event, data) {
    for (const res of targets) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}

function proofView(p) {
  return {
    id: p.id,
    kind: p.kind,
    url: p.file ? `/media/${p.file}` : null,
    mime: p.mime,
    size: p.size,
    repsCounted: p.reps_counted,
    note: p.note,
    status: p.status,
    reviewNote: p.review_note,
    reviewedAt: p.reviewed_at,
    createdAt: p.created_at,
  };
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function decodeHeader(value) {
  if (!value) return '';
  try {
    return decodeURIComponent(String(value));
  } catch {
    return String(value);
  }
}

export { isExercise };
