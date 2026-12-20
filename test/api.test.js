import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let server, base, uploads;
let clock = new Date('2027-01-01T12:00:00Z');

before(async () => {
  uploads = mkdtempSync(join(tmpdir(), 'fitbet-'));
  const app = createApp(openDb(':memory:'), { uploadsDir: uploads, now: () => clock });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(uploads, { recursive: true, force: true });
});

async function as(handle) {
  const res = await fetch(`${base}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle, name: handle[0].toUpperCase() + handle.slice(1) }),
  });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const { user } = await res.json();
  const call = async (method, path, body, headers = {}) => {
    const init = { method, headers: { cookie, ...headers } };
    if (body instanceof Uint8Array) init.body = body;
    else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['Content-Type'] = 'application/json';
    }
    const r = await fetch(base + path, init);
    return { status: r.status, body: await r.json() };
  };
  return { user, call };
}

test('a market runs from bets to verified reps', async () => {
  const maya = await as('maya');
  const theo = await as('theo');
  const ines = await as('ines');

  const created = await maya.call('POST', '/api/markets', {
    question: 'Will Theo run a sub-25 5K?',
    closesAt: '2027-01-10T00:00:00Z',
  });
  assert.equal(created.status, 201);
  const id = created.body.market.id;

  assert.equal((await theo.call('POST', `/api/markets/${id}/bets`, { side: 'yes', exercise: 'pushups', reps: 30 })).status, 201);
  assert.equal((await ines.call('POST', `/api/markets/${id}/bets`, { side: 'yes', exercise: 'pullups', reps: 10 })).status, 201);
  assert.equal((await maya.call('POST', `/api/markets/${id}/bets`, { side: 'no', exercise: 'burpees', reps: 20 })).status, 201);

  const switched = await maya.call('POST', `/api/markets/${id}/bets`, { side: 'yes', exercise: 'pushups', reps: 5 });
  assert.equal(switched.status, 409, 'cannot bet both sides');

  const detail = await theo.call('GET', `/api/markets/${id}`);
  assert.equal(detail.body.market.pools.yes.effort, 60);
  assert.equal(detail.body.market.pools.no.effort, 40);

  const notMine = await theo.call('POST', `/api/markets/${id}/resolve`, { outcome: 'yes' });
  assert.equal(notMine.status, 403, 'only the creator resolves');

  const resolved = await maya.call('POST', `/api/markets/${id}/resolve`, { outcome: 'yes' });
  assert.equal(resolved.status, 200);
  // Maya's 20 burpees split 30:30 between Theo and Ines.
  assert.deepEqual(
    resolved.body.obligations.map((o) => [o.creditorId, o.reps]),
    [[theo.user.id, 10], [ines.user.id, 10]]
  );

  const late = await theo.call('POST', `/api/markets/${id}/bets`, { side: 'yes', exercise: 'pushups', reps: 5 });
  assert.equal(late.status, 409, 'no bets after resolution');
  assert.equal((await maya.call('POST', `/api/markets/${id}/resolve`, { outcome: 'no' })).status, 409);

  const ledger = await maya.call('GET', '/api/ledger');
  assert.equal(ledger.body.totals.burpees.iOwe, 20);
  const toTheo = ledger.body.obligations.find((o) => o.creditorId === theo.user.id);

  const video = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);
  const byWrongPerson = await theo.call('POST', `/api/obligations/${toTheo.id}/proofs`, video, { 'Content-Type': 'video/webm', 'X-Proof-Kind': 'recorded' });
  assert.equal(byWrongPerson.status, 403);

  const sent = await maya.call('POST', `/api/obligations/${toTheo.id}/proofs`, video, {
    'Content-Type': 'video/webm',
    'X-Proof-Kind': 'recorded',
    'X-Reps-Counted': '10',
    'X-Note': encodeURIComponent('Done on the rooftop'),
  });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.obligation.status, 'submitted');
  const proof = sent.body.obligation.proofs[0];
  assert.equal(proof.note, 'Done on the rooftop');
  assert.equal(proof.repsCounted, 10);

  const media = await fetch(base + proof.url);
  assert.equal(media.status, 200);
  assert.equal((await media.arrayBuffer()).byteLength, video.length);

  const selfReview = await maya.call('POST', `/api/proofs/${proof.id}/review`, { decision: 'approve' });
  assert.equal(selfReview.status, 403, 'you cannot approve your own reps');

  const emptyReject = await theo.call('POST', `/api/proofs/${proof.id}/review`, { decision: 'reject' });
  assert.equal(emptyReject.status, 400, 'a rejection needs a reason');

  const rejected = await theo.call('POST', `/api/proofs/${proof.id}/review`, { decision: 'reject', note: 'Chest to floor please' });
  assert.equal(rejected.body.obligation.status, 'owed');

  const again = await maya.call('POST', `/api/obligations/${toTheo.id}/proofs`, video, { 'Content-Type': 'video/mp4', 'X-Proof-Kind': 'live' });
  const second = again.body.obligation.proofs[0];
  assert.equal(second.kind, 'live');
  const approved = await theo.call('POST', `/api/proofs/${second.id}/review`, { decision: 'approve' });
  assert.equal(approved.body.obligation.status, 'verified');

  const after = await maya.call('GET', '/api/ledger');
  assert.equal(after.body.totals.burpees.iOwe, 10);
  assert.equal(after.body.totals.burpees.paid, 10);
});

test('markets reject bad input and closed betting', async () => {
  const kofi = await as('kofi');
  assert.equal((await kofi.call('POST', '/api/markets', { question: 'Is this a statement.', closesAt: '2027-02-01T00:00:00Z' })).status, 400);
  assert.equal((await kofi.call('POST', '/api/markets', { question: 'Will it snow in LA?', closesAt: '2026-01-01T00:00:00Z' })).status, 400);

  const { body } = await kofi.call('POST', '/api/markets', { question: 'Will it snow in LA?', closesAt: '2027-01-02T00:00:00Z' });
  const id = body.market.id;
  assert.equal((await kofi.call('POST', `/api/markets/${id}/bets`, { side: 'yes', exercise: 'pushups', reps: 9000 })).status, 400);

  clock = new Date('2027-01-03T00:00:00Z');
  const late = await kofi.call('POST', `/api/markets/${id}/bets`, { side: 'yes', exercise: 'pushups', reps: 10 });
  assert.equal(late.status, 409);
  clock = new Date('2027-01-01T12:00:00Z');

  const voided = await kofi.call('POST', `/api/markets/${id}/resolve`, { outcome: 'void' });
  assert.equal(voided.body.market.status, 'void');
  assert.deepEqual(voided.body.obligations, []);
});

test('signed-out requests are refused', async () => {
  const r = await fetch(`${base}/api/ledger`);
  assert.equal(r.status, 401);
});

test('the app shell and PWA files are served', async () => {
  for (const path of ['/', '/manifest.webmanifest', '/sw.js', '/app.js', '/shared/core.js', '/icons/icon-512.png']) {
    const r = await fetch(base + path);
    assert.equal(r.status, 200, path);
  }
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  assert.equal(manifest.display, 'standalone');
});
