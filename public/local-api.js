// The Fitbet API, run entirely in the browser for the static (GitHub Pages) build.
// Same methods and rules as the server in src/app.js. Data lives in
// localStorage, videos in IndexedDB, and each tab can be signed in as a
// different person so two people can play on one device.
import { pools, settle, validateStake } from './shared/core.js';
import { PEOPLE, OPEN_MARKETS, SETTLED_MARKET } from './shared/seed-data.js';
import { ApiError } from './api-error.js';

const STATE_KEY = 'fitbet.state.v1';
const ME_KEY = 'fitbet.me';
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const fail = (status, message) => {
  throw new ApiError(status, message);
};

/**
 * stores: {
 *   state: { load(): object|null, save(object) },
 *   session: { get(): id|null, set(id|null) },
 *   videos: { put(key, blob), get(key): blob|null, url(key): string|null },
 *   notify(obligationId, event, data)  // tell live viewers about proofs and reviews
 * }
 */
export function createLocalApi(stores, { now = () => new Date() } = {}) {
  const read = () => {
    let s = stores.state.load();
    if (!s) {
      s = seed(now());
      stores.state.save(s);
    }
    return s;
  };
  const write = (s) => stores.state.save(s);
  const nextId = (s, table) => (s.ids[table] = (s.ids[table] || 0) + 1);
  const iso = () => now().toISOString();
  const userById = (s, id) => s.users.find((u) => u.id === id);
  const publicUser = (u) => (u ? { id: u.id, handle: u.handle, name: u.name } : null);
  const me = (s) => publicUser(userById(s, stores.session.get()));
  const signedIn = (s) => me(s) || fail(401, 'Sign in first.');

  const marketBets = (s, marketId) =>
    s.bets
      .filter((b) => b.marketId === marketId)
      .map((b) => {
        const u = userById(s, b.userId);
        return { id: b.id, userId: b.userId, name: u.name, handle: u.handle, side: b.side, exercise: b.exercise, reps: b.reps, createdAt: b.createdAt };
      });

  const summarize = (s, m) => {
    const bets = marketBets(s, m.id);
    return {
      id: m.id,
      question: m.question,
      details: m.details,
      createdBy: m.createdBy,
      closesAt: m.closesAt,
      status: m.status,
      outcome: m.outcome,
      resolvedAt: m.resolvedAt,
      createdAt: m.createdAt,
      bettingOpen: m.status === 'open' && new Date(m.closesAt) > now(),
      pools: pools(bets),
      betCount: bets.length,
    };
  };
  const getMarket = (s, id) => s.markets.find((m) => m.id === Number(id)) || fail(404, 'No market with that id.');

  const loadObligation = (s, id) => {
    const o = s.obligations.find((x) => x.id === Number(id)) || fail(404, 'No obligation with that id.');
    const user = signedIn(s);
    if (user.id !== o.debtorId && user.id !== o.creditorId) fail(403, 'This is between two other people.');
    return { o, user };
  };

  const obligationView = async (s, o) => {
    const m = getMarket(s, o.marketId);
    const d = userById(s, o.debtorId);
    const c = userById(s, o.creditorId);
    const proofs = s.proofs.filter((p) => p.obligationId === o.id).sort((a, b) => b.id - a.id);
    return {
      id: o.id,
      marketId: o.marketId,
      question: m.question,
      debtor: publicUser(d),
      creditor: publicUser(c),
      exercise: o.exercise,
      reps: o.reps,
      status: o.status,
      verifiedAt: o.verifiedAt,
      proofs: await Promise.all(
        proofs.map(async (p) => ({
          id: p.id,
          kind: p.kind,
          url: p.file ? await stores.videos.url(p.file) : null,
          mime: p.mime,
          size: p.size,
          repsCounted: p.repsCounted,
          note: p.note,
          status: p.status,
          reviewNote: p.reviewNote,
          reviewedAt: p.reviewedAt,
          createdAt: p.createdAt,
        }))
      ),
    };
  };

  return {
    mode: 'local',

    async me() {
      return { user: me(read()) };
    },

    async users() {
      const s = read();
      return { users: [...s.users].sort((a, b) => a.name.localeCompare(b.name)).map(publicUser) };
    },

    async signIn(handleRaw, nameRaw) {
      const s = read();
      const handle = String(handleRaw || '').trim().toLowerCase();
      const name = String(nameRaw || '').trim();
      if (!/^[a-z0-9_]{2,20}$/.test(handle)) fail(400, 'Handles are 2 to 20 letters, numbers or underscores.');
      let user = s.users.find((u) => u.handle === handle);
      if (!user) {
        user = { id: nextId(s, 'users'), handle, name: name || handle, createdAt: iso() };
        s.users.push(user);
        write(s);
      }
      stores.session.set(user.id);
      return { user: publicUser(user) };
    },

    async signOut() {
      stores.session.set(null);
      return { ok: true };
    },

    async markets(status) {
      const s = read();
      let rows = [...s.markets];
      if (status === 'open') rows = rows.filter((m) => m.status === 'open').sort((a, b) => a.closesAt.localeCompare(b.closesAt));
      else if (status === 'settled') rows = rows.filter((m) => m.status !== 'open').sort((a, b) => (b.resolvedAt || '').localeCompare(a.resolvedAt || ''));
      else rows.sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || a.closesAt.localeCompare(b.closesAt));
      return { markets: rows.map((m) => summarize(s, m)) };
    },

    async market(id) {
      const s = read();
      const m = getMarket(s, id);
      const obligations = s.obligations
        .filter((o) => o.marketId === m.id)
        .map((o) => ({
          id: o.id,
          debtorId: o.debtorId,
          debtorName: userById(s, o.debtorId).name,
          creditorId: o.creditorId,
          creditorName: userById(s, o.creditorId).name,
          exercise: o.exercise,
          reps: o.reps,
          status: o.status,
        }));
      return { market: { ...summarize(s, m), creator: publicUser(userById(s, m.createdBy)) }, bets: marketBets(s, m.id), obligations };
    },

    async createMarket({ question: q, details: d, closesAt: c }) {
      const s = read();
      const user = signedIn(s);
      const question = String(q || '').trim();
      const details = String(d || '').trim();
      const closesAt = new Date(c || '');
      if (question.length < 8 || question.length > 160) fail(400, 'Write a question between 8 and 160 characters.');
      if (!question.endsWith('?')) fail(400, 'Phrase it as a yes or no question, ending with a question mark.');
      if (Number.isNaN(closesAt.getTime())) fail(400, 'Pick when betting closes.');
      if (closesAt <= now()) fail(400, 'Betting has to close in the future.');
      const m = {
        id: nextId(s, 'markets'),
        question,
        details: details.slice(0, 1000),
        createdBy: user.id,
        closesAt: closesAt.toISOString(),
        status: 'open',
        outcome: null,
        resolvedAt: null,
        createdAt: iso(),
      };
      s.markets.push(m);
      write(s);
      return { market: summarize(s, m) };
    },

    async bet(id, raw) {
      const s = read();
      const user = signedIn(s);
      const m = getMarket(s, id);
      if (m.status !== 'open' || new Date(m.closesAt) <= now()) fail(409, 'Betting on this market has closed.');
      const stake = { side: raw?.side, exercise: raw?.exercise, reps: Number(raw?.reps) };
      const problem = validateStake(stake);
      if (problem) fail(400, problem);
      const other = s.bets.find((b) => b.marketId === m.id && b.userId === user.id && b.side !== stake.side);
      if (other) fail(409, `You already bet ${other.side} here. You can add to that side, not switch.`);
      s.bets.push({ id: nextId(s, 'bets'), marketId: m.id, userId: user.id, ...stake, createdAt: iso() });
      write(s);
      return { market: summarize(s, m), bets: marketBets(s, m.id) };
    },

    async resolve(id, outcome) {
      const s = read();
      const user = signedIn(s);
      const m = getMarket(s, id);
      if (m.createdBy !== user.id) fail(403, 'Only the person who made this market can resolve it.');
      if (m.status !== 'open') fail(409, 'This market is already settled.');
      if (!['yes', 'no', 'void'].includes(outcome)) fail(400, 'Resolve to yes, no or void.');
      m.status = outcome === 'void' ? 'void' : 'resolved';
      m.outcome = outcome === 'void' ? null : outcome;
      m.resolvedAt = iso();
      const rows = settle(marketBets(s, m.id), outcome);
      for (const r of rows) {
        s.obligations.push({ id: nextId(s, 'obligations'), marketId: m.id, ...r, status: 'owed', verifiedAt: null, createdAt: iso() });
      }
      write(s);
      return { market: summarize(s, m), obligations: rows };
    },

    async ledger() {
      const s = read();
      const user = signedIn(s);
      const rows = s.obligations
        .filter((o) => o.debtorId === user.id || o.creditorId === user.id)
        .map((o) => {
          const last = s.proofs.filter((p) => p.obligationId === o.id).sort((a, b) => b.id - a.id)[0];
          return {
            id: o.id,
            marketId: o.marketId,
            question: getMarket(s, o.marketId).question,
            debtorId: o.debtorId,
            debtorName: userById(s, o.debtorId).name,
            creditorId: o.creditorId,
            creditorName: userById(s, o.creditorId).name,
            exercise: o.exercise,
            reps: o.reps,
            status: o.status,
            createdAt: o.createdAt,
            verifiedAt: o.verifiedAt,
            lastProofStatus: last?.status ?? null,
          };
        })
        .sort((a, b) => (a.status === 'verified') - (b.status === 'verified') || b.id - a.id);
      const totals = {};
      for (const r of rows) {
        const t = (totals[r.exercise] ||= { iOwe: 0, owedToMe: 0, paid: 0, received: 0 });
        const mine = r.debtorId === user.id;
        if (r.status === 'verified') t[mine ? 'paid' : 'received'] += r.reps;
        else t[mine ? 'iOwe' : 'owedToMe'] += r.reps;
      }
      return { obligations: rows, totals };
    },

    async obligation(id) {
      const s = read();
      const { o } = loadObligation(s, id);
      return { obligation: await obligationView(s, o), live: { hostOnline: false, viewerOnline: false } };
    },

    async sendProof(id, blob, { kind, repsCounted, note } = {}) {
      const s = read();
      const { o, user } = loadObligation(s, id);
      if (user.id !== o.debtorId) fail(403, 'Only the person who owes the reps can send proof.');
      if (o.status === 'verified') fail(409, 'These reps are already verified.');
      if (o.status === 'submitted') fail(409, 'A video is already waiting for review.');
      if (!['recorded', 'upload', 'live'].includes(kind)) fail(400, 'Unknown proof type.');
      if (!blob || !blob.size) fail(400, 'Attach a video.');
      if (blob.size > MAX_VIDEO_BYTES) fail(413, 'That video is over 200 MB.');
      const proofId = nextId(s, 'proofs');
      const file = `proof-${o.id}-${proofId}`;
      try {
        await stores.videos.put(file, blob);
      } catch {
        fail(507, 'This browser ran out of room to save the video. Try a shorter clip.');
      }
      const counted = Number(repsCounted);
      // Re-read in case another tab changed something while the video saved.
      const fresh = read();
      fresh.ids.proofs = Math.max(fresh.ids.proofs || 0, proofId);
      fresh.proofs.push({
        id: proofId,
        obligationId: o.id,
        kind,
        file,
        mime: (blob.type || 'video/webm').split(';')[0],
        size: blob.size,
        repsCounted: repsCounted !== '' && repsCounted != null && Number.isInteger(counted) ? counted : null,
        note: String(note || '').slice(0, 500),
        status: 'pending',
        reviewerId: null,
        reviewNote: '',
        reviewedAt: null,
        createdAt: iso(),
      });
      const ob = fresh.obligations.find((x) => x.id === o.id);
      ob.status = 'submitted';
      write(fresh);
      stores.notify?.(o.id, 'proof', { proofId });
      return { obligation: await obligationView(fresh, ob) };
    },

    async review(proofId, decision, noteRaw) {
      const s = read();
      const user = signedIn(s);
      const proof = s.proofs.find((p) => p.id === Number(proofId)) || fail(404, 'No proof with that id.');
      const o = s.obligations.find((x) => x.id === proof.obligationId);
      if (user.id !== o.creditorId) fail(403, 'Only the person owed these reps can review the video.');
      if (proof.status !== 'pending') fail(409, 'This video has already been reviewed.');
      if (!['approve', 'reject'].includes(decision)) fail(400, 'Approve or reject.');
      const note = String(noteRaw || '').trim().slice(0, 500);
      if (decision === 'reject' && !note) fail(400, 'Say what was wrong so they can redo it.');
      proof.status = decision === 'approve' ? 'approved' : 'rejected';
      proof.reviewerId = user.id;
      proof.reviewNote = note;
      proof.reviewedAt = iso();
      if (decision === 'approve') {
        o.status = 'verified';
        o.verifiedAt = proof.reviewedAt;
      } else {
        o.status = 'owed';
      }
      write(s);
      stores.notify?.(o.id, 'review', { decision });
      return { obligation: await obligationView(s, o) };
    },

    async reset() {
      stores.state.save(seed(now()));
      return { ok: true };
    },
  };
}

/** Fresh demo data, the same as `npm run seed`. */
export function seed(at) {
  const day = 86400000;
  const when = (days) => new Date(at.getTime() + days * day).toISOString();
  const s = { version: 1, ids: {}, users: [], markets: [], bets: [], obligations: [], proofs: [] };
  const next = (t) => (s.ids[t] = (s.ids[t] || 0) + 1);
  const ids = {};
  for (const [handle, name] of PEOPLE) {
    ids[handle] = next('users');
    s.users.push({ id: ids[handle], handle, name, createdAt: when(0) });
  }
  const addMarket = (m) => {
    const id = next('markets');
    s.markets.push({ id, question: m.question, details: m.details, createdBy: ids[m.by], closesAt: when(m.closes), status: 'open', outcome: null, resolvedAt: null, createdAt: when(-3) });
    for (const [who, side, exercise, reps] of m.bets) s.bets.push({ id: next('bets'), marketId: id, userId: ids[who], side, exercise, reps, createdAt: when(-2) });
    return id;
  };
  OPEN_MARKETS.forEach(addMarket);
  const id = addMarket(SETTLED_MARKET);
  const m = s.markets.find((x) => x.id === id);
  m.status = 'resolved';
  m.outcome = SETTLED_MARKET.outcome;
  m.resolvedAt = when(-SETTLED_MARKET.resolvedDaysAgo);
  const bets = s.bets.filter((b) => b.marketId === id);
  settle(bets, SETTLED_MARKET.outcome).forEach((o, i) => {
    const verified = i === 0;
    s.obligations.push({ id: next('obligations'), marketId: id, ...o, status: verified ? 'verified' : 'owed', verifiedAt: verified ? when(-0.5) : null, createdAt: m.resolvedAt });
  });
  return s;
}

// ---- browser storage -----------------------------------------------------

export function browserStores() {
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('fitbet-events') : null;
  return {
    state: {
      load() {
        try {
          return JSON.parse(localStorage.getItem(STATE_KEY));
        } catch {
          return null;
        }
      },
      save(s) {
        localStorage.setItem(STATE_KEY, JSON.stringify(s));
      },
    },
    // Each tab keeps its own sign-in, so two tabs can be two people.
    session: {
      get() {
        const v = sessionStorage.getItem(ME_KEY) ?? localStorage.getItem(ME_KEY);
        return v ? Number(v) : null;
      },
      set(id) {
        if (id == null) {
          sessionStorage.removeItem(ME_KEY);
          localStorage.removeItem(ME_KEY);
        } else {
          sessionStorage.setItem(ME_KEY, String(id));
          localStorage.setItem(ME_KEY, String(id));
        }
      },
    },
    videos: idbVideos(),
    notify(obligationId, event, data) {
      channel?.postMessage({ obligationId, event, data });
    },
  };
}

function idbVideos() {
  const urls = new Map();
  let dbp;
  const open = () =>
    (dbp ||= new Promise((resolve, reject) => {
      const req = indexedDB.open('fitbet', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('videos');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('videos', mode);
      const req = fn(t.objectStore('videos'));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    // Safari can't always store Blobs in IndexedDB, so store bytes and type.
    async put(key, blob) {
      const bytes = await blob.arrayBuffer();
      await run('readwrite', (st) => st.put({ bytes, type: blob.type }, key));
    },
    async get(key) {
      const rec = await run('readonly', (st) => st.get(key));
      return rec ? new Blob([rec.bytes], { type: rec.type }) : null;
    },
    async url(key) {
      if (urls.has(key)) return urls.get(key);
      const blob = await this.get(key).catch(() => null);
      if (!blob) return null;
      const u = URL.createObjectURL(blob);
      urls.set(key, u);
      return u;
    },
  };
}
