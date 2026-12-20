// The browser-only API used by the GitHub Pages build should follow the same rules as the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalApi, seed } from '../public/local-api.js';

function memoryStores() {
  let state = null;
  let me = null;
  const videos = new Map();
  const events = [];
  return {
    events,
    state: { load: () => (state ? structuredClone(state) : null), save: (s) => (state = structuredClone(s)) },
    session: { get: () => me, set: (id) => (me = id) },
    videos: { put: async (k, b) => videos.set(k, b), get: async (k) => videos.get(k) ?? null, url: async (k) => (videos.has(k) ? `blob:${k}` : null) },
    notify: (id, event, data) => events.push({ id, event, data }),
  };
}

const clock = () => new Date('2027-01-01T12:00:00Z');
const status = async (p) => {
  try {
    await p;
    return 200;
  } catch (err) {
    return err.status;
  }
};

test('first load seeds the same demo as npm run seed', async () => {
  const api = createLocalApi(memoryStores(), { now: clock });
  const { users } = await api.users();
  assert.deepEqual(users.map((u) => u.name), ['Ines', 'Kofi', 'Maya', 'Rumi', 'Theo']);
  assert.equal((await api.markets('open')).markets.length, 4);
  assert.equal((await api.markets('settled')).markets.length, 1);
  const s = seed(clock());
  assert.equal(s.obligations.length, 4);
  assert.equal(s.obligations.filter((o) => o.status === 'verified').length, 1);
});

test('a full market round trip works in the browser API', async () => {
  const stores = memoryStores();
  const api = createLocalApi(stores, { now: clock });
  assert.equal(await status(api.ledger()), 401);

  const maya = (await api.signIn('maya')).user;
  const { market } = await api.createMarket({ question: 'Will Theo run a sub-25 5K?', closesAt: '2027-01-10T00:00:00Z' });
  await api.bet(market.id, { side: 'no', exercise: 'burpees', reps: 20 });

  const theo = (await api.signIn('theo')).user;
  await api.bet(market.id, { side: 'yes', exercise: 'pushups', reps: 30 });
  assert.equal(await status(api.bet(market.id, { side: 'no', exercise: 'pushups', reps: 5 })), 409);
  assert.equal(await status(api.resolve(market.id, 'yes')), 403);

  await api.signIn('maya');
  const { obligations } = await api.resolve(market.id, 'yes');
  assert.deepEqual(obligations, [{ debtorId: maya.id, creditorId: theo.id, exercise: 'burpees', reps: 20 }]);

  const { obligations: mine, totals } = await api.ledger();
  assert.equal(totals.burpees.iOwe, 20);
  const debt = mine.find((o) => o.marketId === market.id);

  const video = new Blob([new Uint8Array([1, 2, 3])], { type: 'video/mp4' });
  const sent = await api.sendProof(debt.id, video, { kind: 'recorded', repsCounted: 20, note: 'Done' });
  assert.equal(sent.obligation.status, 'submitted');
  assert.equal(sent.obligation.proofs[0].url, `blob:proof-${debt.id}-1`);
  assert.deepEqual(stores.events.at(-1), { id: debt.id, event: 'proof', data: { proofId: 1 } });
  assert.equal(await status(api.review(1, 'approve')), 403, 'cannot approve your own reps');

  await api.signIn('theo');
  assert.equal(await status(api.review(1, 'reject')), 400, 'rejecting needs a note');
  await api.review(1, 'reject', 'Full range please');
  assert.equal((await api.obligation(debt.id)).obligation.status, 'owed');

  await api.signIn('maya');
  await api.sendProof(debt.id, video, { kind: 'live' });
  await api.signIn('theo');
  const approved = await api.review(2, 'approve');
  assert.equal(approved.obligation.status, 'verified');

  await api.signIn('ines');
  assert.equal(await status(api.obligation(debt.id)), 403, 'other people cannot see it');
});

test('reset brings the demo back', async () => {
  const api = createLocalApi(memoryStores(), { now: clock });
  await api.signIn('kofi');
  await api.createMarket({ question: 'Will this be wiped?', closesAt: '2027-02-01T00:00:00Z' });
  assert.equal((await api.markets('open')).markets.length, 5);
  await api.reset();
  assert.equal((await api.markets('open')).markets.length, 4);
});
