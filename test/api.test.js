import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi, CHUNK_BYTES } from '../worker/src/api.js';
import { relay } from '../worker/src/relay.js';
import { createD1 } from './d1-shim.js';

const migrations = join(dirname(fileURLToPath(import.meta.url)), '../worker/migrations');
let env;
let clock;
const notices = [];

beforeEach(() => {
  clock = new Date('2027-01-01T12:00:00Z');
  notices.length = 0;
  const stub = (name) => ({
    fetch: async (req, init) => {
      const r = typeof req === 'string' ? new Request(req, init) : req;
      if (new URL(r.url).pathname === '/notify') notices.push({ room: name, ...(await r.json()) });
      return new Response('ok');
    },
  });
  env = { DB: createD1(migrations), LIVE: { idFromName: (n) => n, get: (n) => stub(n) } };
});

async function call(method, path, { body, token, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (token) init.headers.Cookie = `fitbet_session=${token}`;
  if (body instanceof Uint8Array) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  const res = await handleApi(new Request(`https://fitbet.test${path}`, init), env, { now: () => clock });
  const type = res.headers.get('Content-Type') || '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
}

async function signup(handle, passcode = 'squats123') {
  const r = await call('POST', '/api/signup', { body: { handle, name: handle[0].toUpperCase() + handle.slice(1), passcode } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ...r.body.user, token: r.body.token, cookie: r.headers.get('Set-Cookie') };
}

test('sign up, sign in, sign out', async () => {
  const maya = await signup('maya');
  assert.match(maya.cookie, /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
  assert.equal((await call('GET', '/api/me', { token: maya.token })).body.user.handle, 'maya');

  assert.equal((await call('POST', '/api/signup', { body: { handle: 'Maya', passcode: 'whatever1' } })).status, 409, 'usernames are unique, ignoring case');
  assert.equal((await call('POST', '/api/signup', { body: { handle: 'x', passcode: 'whatever1' } })).status, 400);
  assert.equal((await call('POST', '/api/signup', { body: { handle: 'theo', passcode: '123' } })).status, 400, 'short passcodes are refused');

  const stored = await env.DB.prepare('SELECT pass_hash FROM users WHERE handle = ?').bind('maya').first('pass_hash');
  assert.match(stored, /^pbkdf2\$\d+\$/);
  assert.ok(!stored.includes('squats123'), 'passcodes are never stored as typed');

  assert.equal((await call('POST', '/api/login', { body: { handle: 'maya', passcode: 'wrong-one' } })).status, 401);
  const ok = await call('POST', '/api/login', { body: { handle: '@MAYA', passcode: 'squats123' } });
  assert.equal(ok.status, 200);

  await call('POST', '/api/logout', { token: ok.body.token });
  assert.equal((await call('GET', '/api/me', { token: ok.body.token })).body.user, null);
  assert.equal((await call('GET', '/api/me', { token: maya.token })).body.user.handle, 'maya', 'other sessions stay signed in');

  assert.equal((await call('GET', '/api/me', { headers: { Authorization: `Bearer ${maya.token}` } })).body.user.handle, 'maya', 'native apps can use a bearer token');
});

test('too many wrong passcodes lock the username for a while', async () => {
  await signup('kofi');
  for (let i = 0; i < 8; i++) await call('POST', '/api/login', { body: { handle: 'kofi', passcode: `nope${i}xx` } });
  assert.equal((await call('POST', '/api/login', { body: { handle: 'kofi', passcode: 'squats123' } })).status, 429);
  clock = new Date(clock.getTime() + 16 * 60000);
  assert.equal((await call('POST', '/api/login', { body: { handle: 'kofi', passcode: 'squats123' } })).status, 200);
});

test('sessions expire', async () => {
  const ines = await signup('ines');
  clock = new Date(clock.getTime() + 91 * 86400000);
  assert.equal((await call('GET', '/api/me', { token: ines.token })).body.user, null);
});

test('everything but signing in needs a session', async () => {
  for (const [m, p] of [['GET', '/api/markets'], ['GET', '/api/ledger'], ['POST', '/api/markets'], ['GET', '/api/obligations/1']]) {
    assert.equal((await call(m, p)).status, 401, `${m} ${p}`);
  }
  assert.equal((await call('GET', '/api/nope')).status, 404);
});

test('a market runs from bets to verified reps, with video', async () => {
  const maya = await signup('maya');
  const theo = await signup('theo');
  const ines = await signup('ines');
  const rumi = await signup('rumi');

  const created = await call('POST', '/api/markets', { token: maya.token, body: { question: 'Will Theo run a sub-25 5K?', closesAt: '2027-01-10T00:00:00Z' } });
  assert.equal(created.status, 201);
  const id = created.body.market.id;

  assert.equal((await call('POST', `/api/markets/${id}/bets`, { token: theo.token, body: { side: 'yes', exercise: 'pushups', reps: 30 } })).status, 201);
  assert.equal((await call('POST', `/api/markets/${id}/bets`, { token: ines.token, body: { side: 'yes', exercise: 'pullups', reps: 10 } })).status, 201);
  assert.equal((await call('POST', `/api/markets/${id}/bets`, { token: maya.token, body: { side: 'no', exercise: 'burpees', reps: 20 } })).status, 201);
  assert.equal((await call('POST', `/api/markets/${id}/bets`, { token: maya.token, body: { side: 'yes', exercise: 'pushups', reps: 5 } })).status, 409, 'no switching sides');
  assert.equal((await call('POST', `/api/markets/${id}/bets`, { token: theo.token, body: { side: 'yes', exercise: 'lunges', reps: 5 } })).status, 400);

  const list = await call('GET', '/api/markets?status=open', { token: rumi.token });
  assert.equal(list.body.markets.length, 1, 'everyone sees the same markets');
  assert.equal(list.body.markets[0].pools.yes.effort, 60);
  assert.equal(list.body.markets[0].creatorName, 'Maya');

  assert.equal((await call('POST', `/api/markets/${id}/resolve`, { token: theo.token, body: { outcome: 'yes' } })).status, 403);
  const resolved = await call('POST', `/api/markets/${id}/resolve`, { token: maya.token, body: { outcome: 'yes' } });
  assert.equal(resolved.status, 200);
  assert.deepEqual(resolved.body.obligations.map((o) => [o.creditorId, o.reps]), [[theo.id, 10], [ines.id, 10]]);
  assert.equal((await call('POST', `/api/markets/${id}/resolve`, { token: maya.token, body: { outcome: 'no' } })).status, 409);
  const count = await env.DB.prepare('SELECT count(*) AS n FROM obligations').first('n');
  assert.equal(count, 2, 'a second resolve creates no debts');

  const ledger = await call('GET', '/api/ledger', { token: maya.token });
  assert.equal(ledger.body.totals.burpees.iOwe, 20);
  const debt = ledger.body.obligations.find((o) => o.creditorId === theo.id);
  assert.equal((await call('GET', `/api/obligations/${debt.id}`, { token: rumi.token })).status, 403, 'outsiders cannot see a debt');

  // A video bigger than one chunk, so it is split and joined back together.
  const video = new Uint8Array(CHUNK_BYTES + 1234).map((_, i) => i % 251);
  const headers = { 'Content-Type': 'video/mp4', 'X-Proof-Kind': 'recorded', 'X-Reps-Counted': '10', 'X-CV-Reps': '9', 'X-Note': encodeURIComponent('Rooftop, full range') };
  assert.equal((await call('POST', `/api/obligations/${debt.id}/proofs`, { token: theo.token, body: video, headers })).status, 403);
  assert.equal((await call('POST', `/api/obligations/${debt.id}/proofs`, { token: maya.token, body: video, headers: { ...headers, 'Content-Type': 'text/plain' } })).status, 415);
  const sent = await call('POST', `/api/obligations/${debt.id}/proofs`, { token: maya.token, body: video, headers });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(sent.body.obligation.status, 'submitted');
  const proof = sent.body.obligation.proofs[0];
  assert.equal(proof.note, 'Rooftop, full range');
  assert.equal(proof.repsCounted, 10);
  assert.equal(proof.cvReps, null, 'burpees have no camera count, so one sent anyway is dropped');
  assert.equal(await env.DB.prepare('SELECT count(*) AS n FROM video_chunks').first('n'), 2);
  assert.deepEqual(notices.at(-1), { room: `obligation-${debt.id}`, event: 'proof', data: {} });

  const whole = await call('GET', proof.url, { token: theo.token });
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('Content-Type'), 'video/mp4');
  assert.deepEqual(whole.body, video);

  const start = CHUNK_BYTES - 10;
  const part = await call('GET', proof.url, { token: theo.token, headers: { Range: `bytes=${start}-${start + 19}` } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('Content-Range'), `bytes ${start}-${start + 19}/${video.length}`);
  assert.deepEqual(part.body, video.slice(start, start + 20), 'a range that spans two chunks');
  const tail = await call('GET', proof.url, { token: theo.token, headers: { Range: 'bytes=-5' } });
  assert.deepEqual(tail.body, video.slice(-5));
  assert.equal((await call('GET', proof.url, { token: theo.token, headers: { Range: `bytes=${video.length}-` } })).status, 416);
  assert.equal((await call('GET', proof.url, { token: rumi.token })).status, 403);

  assert.equal((await call('POST', `/api/proofs/${proof.id}/review`, { token: maya.token, body: { decision: 'approve' } })).status, 403, 'no approving your own reps');
  assert.equal((await call('POST', `/api/proofs/${proof.id}/review`, { token: theo.token, body: { decision: 'reject' } })).status, 400);
  const rejected = await call('POST', `/api/proofs/${proof.id}/review`, { token: theo.token, body: { decision: 'reject', note: 'Chest to floor please' } });
  assert.equal(rejected.body.obligation.status, 'owed');

  const again = await call('POST', `/api/obligations/${debt.id}/proofs`, { token: maya.token, body: new Uint8Array([1, 2, 3]), headers: { 'Content-Type': 'video/webm', 'X-Proof-Kind': 'live' } });
  const second = again.body.obligation.proofs[0];
  assert.equal(second.kind, 'live');
  assert.equal(second.repsCounted, null);
  const approved = await call('POST', `/api/proofs/${second.id}/review`, { token: theo.token, body: { decision: 'approve' } });
  assert.equal(approved.body.obligation.status, 'verified');
  assert.deepEqual(notices.at(-1).data, { decision: 'approve' });

  const after = await call('GET', '/api/ledger', { token: maya.token });
  assert.equal(after.body.totals.burpees.iOwe, 10);
  assert.equal(after.body.totals.burpees.paid, 10);
});

test('markets refuse bad input and late bets', async () => {
  const kofi = await signup('kofi');
  assert.equal((await call('POST', '/api/markets', { token: kofi.token, body: { question: 'Is this a statement.', closesAt: '2027-02-01T00:00:00Z' } })).status, 400);
  assert.equal((await call('POST', '/api/markets', { token: kofi.token, body: { question: 'Will it snow in LA?', closesAt: '2026-01-01T00:00:00Z' } })).status, 400);
  const { body } = await call('POST', '/api/markets', { token: kofi.token, body: { question: 'Will it snow in LA?', closesAt: '2027-01-02T00:00:00Z' } });
  const id = body.market.id;
  assert.equal((await call('POST', `/api/markets/${id}/bets`, { token: kofi.token, body: { side: 'yes', exercise: 'pushups', reps: 9000 } })).status, 400);
  clock = new Date('2027-01-03T00:00:00Z');
  assert.equal((await call('POST', `/api/markets/${id}/bets`, { token: kofi.token, body: { side: 'yes', exercise: 'pushups', reps: 10 } })).status, 409);
  const voided = await call('POST', `/api/markets/${id}/resolve`, { token: kofi.token, body: { outcome: 'void' } });
  assert.equal(voided.body.market.status, 'void');
  assert.deepEqual(voided.body.obligations, []);
  assert.equal((await call('GET', '/api/markets/999', { token: kofi.token })).status, 404);
  assert.equal((await call('GET', '/api/markets/abc', { token: kofi.token })).status, 404);
});

test('videos over 30 MB are refused before they are read', async () => {
  const a = await signup('aaa');
  const b = await signup('bbb');
  const { body } = await call('POST', '/api/markets', { token: a.token, body: { question: 'Will this test pass?', closesAt: '2027-01-05T00:00:00Z' } });
  await call('POST', `/api/markets/${body.market.id}/bets`, { token: a.token, body: { side: 'yes', exercise: 'pushups', reps: 5 } });
  await call('POST', `/api/markets/${body.market.id}/bets`, { token: b.token, body: { side: 'no', exercise: 'pushups', reps: 5 } });
  await call('POST', `/api/markets/${body.market.id}/resolve`, { token: a.token, body: { outcome: 'yes' } });
  const r = await call('POST', '/api/obligations/1/proofs', {
    token: b.token,
    body: new Uint8Array(4),
    headers: { 'Content-Type': 'video/mp4', 'X-Proof-Kind': 'upload', 'Content-Length': String(31 * 1024 * 1024) },
  });
  assert.equal(r.status, 413);
});

test('live sessions only pass the messages each side may send', async () => {
  const msg = (type, payload) => JSON.stringify({ type, payload });
  assert.deepEqual(relay('host', msg('offer', { sdp: 'x' })), { to: 'viewer', signal: { type: 'offer', payload: { sdp: 'x' } } });
  assert.deepEqual(relay('viewer', msg('answer', { sdp: 'y' })), { to: 'host', signal: { type: 'answer', payload: { sdp: 'y' } } });
  assert.equal(relay('viewer', msg('offer', {})), null, 'viewers cannot start a call');
  assert.equal(relay('viewer', msg('reps', { count: 99 })), null, 'viewers cannot change the rep count');
  assert.equal(relay('host', msg('answer', {})), null);
  assert.deepEqual(relay('viewer', msg('ice', { c: 1 })).to, 'host');
  assert.equal(relay('host', 'not json'), null);
  assert.equal(relay('host', msg('shell', {})), null);
  assert.equal(relay('host', 'x'.repeat(70000)), null);
  assert.equal(relay('admin', msg('ice', {})), null);
});

test('the live endpoint checks who is calling', async () => {
  const a = await signup('host1');
  const b = await signup('view1');
  const c = await signup('other');
  const { body } = await call('POST', '/api/markets', { token: a.token, body: { question: 'Will live work today?', closesAt: '2027-01-05T00:00:00Z' } });
  await call('POST', `/api/markets/${body.market.id}/bets`, { token: a.token, body: { side: 'yes', exercise: 'pushups', reps: 5 } });
  await call('POST', `/api/markets/${body.market.id}/bets`, { token: b.token, body: { side: 'no', exercise: 'pushups', reps: 5 } });
  await call('POST', `/api/markets/${body.market.id}/resolve`, { token: a.token, body: { outcome: 'no' } });
  let forwarded = null;
  env.LIVE.get = () => ({ fetch: async (req) => ((forwarded = req.url), new Response('upgraded')) });
  assert.equal((await call('GET', '/api/obligations/1/live', { token: a.token })).status, 426, 'needs a WebSocket upgrade');
  assert.equal((await call('GET', '/api/obligations/1/live', { token: c.token, headers: { Upgrade: 'websocket' } })).status, 403);
  await call('GET', '/api/obligations/1/live', { token: a.token, headers: { Upgrade: 'websocket' } });
  assert.equal(forwarded, 'https://live/connect?role=host', 'the person who owes is the host');
  await call('GET', '/api/obligations/1/live', { token: b.token, headers: { Upgrade: 'websocket' } });
  assert.equal(forwarded, 'https://live/connect?role=viewer');
});

test('camera counts are kept for push-ups and pull-ups', async () => {
  const a = await signup('cvhost');
  const b = await signup('cvpay');
  const { body } = await call('POST', '/api/markets', { token: a.token, body: { question: 'Will the camera count?', closesAt: '2027-01-05T00:00:00Z' } });
  await call('POST', `/api/markets/${body.market.id}/bets`, { token: a.token, body: { side: 'yes', exercise: 'pushups', reps: 5 } });
  await call('POST', `/api/markets/${body.market.id}/bets`, { token: b.token, body: { side: 'no', exercise: 'pullups', reps: 4 } });
  await call('POST', `/api/markets/${body.market.id}/resolve`, { token: a.token, body: { outcome: 'yes' } });
  const send = (cv) =>
    call('POST', '/api/obligations/1/proofs', { token: b.token, body: new Uint8Array([1, 2]), headers: { 'Content-Type': 'video/mp4', 'X-Proof-Kind': 'recorded', 'X-CV-Reps': cv } });
  const sent = await send('4');
  assert.equal(sent.body.obligation.proofs[0].cvReps, 4);
  await call('POST', `/api/proofs/${sent.body.obligation.proofs[0].id}/review`, { token: a.token, body: { decision: 'reject', note: 'again' } });
  const odd = await send('lots');
  assert.equal(odd.body.obligation.proofs[0].cvReps, null);
});
