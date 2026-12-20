import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settle, pools, apportion, projectedReturn, validateStake, effort } from '../public/shared/core.js';

const bet = (userId, side, exercise, reps) => ({ userId, side, exercise, reps });
const total = (rows) => rows.reduce((s, r) => s + r.reps, 0);

test('one loser pays one winner exactly what they staked', () => {
  const out = settle([bet(1, 'yes', 'pushups', 20), bet(2, 'no', 'pullups', 5)], 'yes');
  assert.deepEqual(out, [{ debtorId: 2, creditorId: 1, exercise: 'pullups', reps: 5 }]);
});

test('a loser’s reps split between winners by effort, in the loser’s exercise', () => {
  // Winner 1 has 10 effort, winner 3 has 30 (10 pull-ups x 3). Loser owes 20 push-ups.
  const out = settle([bet(1, 'no', 'pushups', 10), bet(3, 'no', 'pullups', 10), bet(2, 'yes', 'pushups', 20)], 'no');
  assert.deepEqual(out, [
    { debtorId: 2, creditorId: 1, exercise: 'pushups', reps: 5 },
    { debtorId: 2, creditorId: 3, exercise: 'pushups', reps: 15 },
  ]);
});

test('rounding never creates or loses reps', () => {
  const bets = [
    bet(1, 'yes', 'pushups', 7),
    bet(2, 'yes', 'pushups', 7),
    bet(3, 'yes', 'pushups', 7),
    bet(4, 'no', 'burpees', 10),
    bet(5, 'no', 'squats', 33),
  ];
  const out = settle(bets, 'yes');
  assert.equal(total(out.filter((o) => o.debtorId === 4)), 10);
  assert.equal(total(out.filter((o) => o.debtorId === 5)), 33);
  assert.ok(out.every((o) => Number.isInteger(o.reps) && o.reps > 0));
});

test('repeat bets by the same person on the same exercise add up', () => {
  const out = settle([bet(1, 'yes', 'dips', 4), bet(2, 'no', 'situps', 10), bet(2, 'no', 'situps', 15)], 'yes');
  assert.deepEqual(out, [{ debtorId: 2, creditorId: 1, exercise: 'situps', reps: 25 }]);
});

test('a loser who staked two exercises owes both', () => {
  const out = settle([bet(1, 'yes', 'pushups', 10), bet(2, 'no', 'pushups', 10), bet(2, 'no', 'pullups', 3)], 'yes');
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((o) => o.exercise).sort(), ['pullups', 'pushups']);
});

test('nobody owes anything when everyone was on one side', () => {
  assert.deepEqual(settle([bet(1, 'yes', 'pushups', 10), bet(2, 'yes', 'pushups', 10)], 'yes'), []);
  assert.deepEqual(settle([bet(1, 'yes', 'pushups', 10), bet(2, 'yes', 'pushups', 10)], 'no'), []);
  assert.deepEqual(settle([], 'yes'), []);
});

test('a void market settles to nothing', () => {
  assert.deepEqual(settle([bet(1, 'yes', 'pushups', 10), bet(2, 'no', 'pushups', 10)], 'void'), []);
});

test('unknown outcomes are refused', () => {
  assert.throws(() => settle([], 'maybe'), /Unknown outcome/);
});

test('ties in rounding go to the earliest winner, so results are stable', () => {
  const out = settle([bet(1, 'yes', 'pushups', 10), bet(2, 'yes', 'pushups', 10), bet(3, 'no', 'pushups', 3)], 'yes');
  assert.deepEqual(out, [
    { debtorId: 3, creditorId: 1, exercise: 'pushups', reps: 2 },
    { debtorId: 3, creditorId: 2, exercise: 'pushups', reps: 1 },
  ]);
});

test('apportion always hands out exactly the total', () => {
  for (let n = 1; n <= 50; n++) {
    const parts = apportion(n, [['a', 1], ['b', 2], ['c', 3.5]]);
    assert.equal(parts.reduce((s, [, v]) => s + v, 0), n);
  }
});

test('pools weight exercises into an implied chance of yes', () => {
  const p = pools([bet(1, 'yes', 'pullups', 10), bet(2, 'no', 'pushups', 10)]);
  assert.equal(p.yes.effort, 30);
  assert.equal(p.no.effort, 10);
  assert.equal(p.yesShare, 0.75);
  assert.equal(p.yes.bettors, 1);
  assert.equal(pools([]).yesShare, 0.5);
});

test('projected return is your share of the other side', () => {
  const bets = [bet(1, 'yes', 'pushups', 10), bet(2, 'no', 'pushups', 40)];
  assert.equal(projectedReturn(bets, 'yes', 'pushups', 10), 20);
  assert.equal(projectedReturn([], 'yes', 'pushups', 10), 0);
});

test('stakes are validated', () => {
  assert.equal(validateStake({ side: 'yes', exercise: 'pushups', reps: 10 }), null);
  assert.match(validateStake({ side: 'up', exercise: 'pushups', reps: 10 }), /yes or no/);
  assert.match(validateStake({ side: 'yes', exercise: 'lunges', reps: 10 }), /exercise/);
  assert.match(validateStake({ side: 'yes', exercise: 'pushups', reps: 0 }), /between/);
  assert.match(validateStake({ side: 'yes', exercise: 'pushups', reps: 2.5 }), /whole/);
  assert.throws(() => effort('lunges', 1));
});
