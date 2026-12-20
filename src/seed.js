// Resets the local database and fills it with a small friend group and markets.
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, tx } from './db.js';
import { settle } from '../shared/core.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const file = process.env.FITBET_DB || join(ROOT, 'data/fitbet.db');
for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
const db = openDb(file);

const day = 24 * 60 * 60 * 1000;
const at = (offsetDays) => new Date(Date.now() + offsetDays * day).toISOString();

const people = [
  ['maya', 'Maya'],
  ['theo', 'Theo'],
  ['ines', 'Ines'],
  ['kofi', 'Kofi'],
  ['rumi', 'Rumi'],
];

const markets = [
  {
    by: 'theo',
    question: 'Will Theo run a 5K in under 25 minutes before February?',
    details: 'Counts if his running app shows a 5K under 25:00 before Feb 1. Treadmill runs do not count.',
    closes: 10,
    bets: [['theo', 'yes', 'pushups', 50], ['maya', 'no', 'pushups', 40], ['kofi', 'no', 'burpees', 15], ['ines', 'yes', 'squats', 60]],
  },
  {
    by: 'maya',
    question: 'Will it rain in San Francisco on New Year’s Day?',
    details: 'Resolves yes if SFO records any measurable rain on January 1.',
    closes: 11,
    bets: [['maya', 'yes', 'pullups', 10], ['rumi', 'no', 'pushups', 25], ['theo', 'no', 'situps', 40]],
  },
  {
    by: 'ines',
    question: 'Will the group chat pass 1,000 messages this week?',
    details: 'Counted from Monday morning to Sunday night.',
    closes: 4,
    bets: [['ines', 'yes', 'dips', 20], ['kofi', 'yes', 'pushups', 30], ['maya', 'no', 'pushups', 30]],
  },
  {
    by: 'kofi',
    question: 'Will Rumi finish the 30-day plank challenge?',
    details: 'Rumi posts a plank every day. One missed day and it resolves no.',
    closes: 18,
    bets: [],
  },
];

const settled = {
  by: 'rumi',
  question: 'Will Kofi make it to the 6 AM climbing session?',
  details: 'He said he would. We will see.',
  outcome: 'no',
  bets: [['kofi', 'yes', 'pullups', 12], ['rumi', 'no', 'pushups', 20], ['maya', 'no', 'burpees', 10], ['theo', 'yes', 'pushups', 25]],
};

tx(db, () => {
  const ids = {};
  const addUser = db.prepare('INSERT INTO users (handle, name) VALUES (?, ?)');
  for (const [handle, name] of people) ids[handle] = Number(addUser.run(handle, name).lastInsertRowid);

  const addMarket = db.prepare('INSERT INTO markets (question, details, created_by, closes_at) VALUES (?, ?, ?, ?)');
  const addBet = db.prepare('INSERT INTO bets (market_id, user_id, side, exercise, reps) VALUES (?, ?, ?, ?, ?)');
  for (const m of markets) {
    const id = Number(addMarket.run(m.question, m.details, ids[m.by], at(m.closes)).lastInsertRowid);
    for (const [who, side, exercise, reps] of m.bets) addBet.run(id, ids[who], side, exercise, reps);
  }

  const id = Number(addMarket.run(settled.question, settled.details, ids[settled.by], at(-2)).lastInsertRowid);
  db.prepare("UPDATE markets SET status = 'resolved', outcome = ?, resolved_at = ? WHERE id = ?").run(settled.outcome, at(-1), id);
  const bets = settled.bets.map(([who, side, exercise, reps]) => {
    addBet.run(id, ids[who], side, exercise, reps);
    return { userId: ids[who], side, exercise, reps };
  });
  const addOb = db.prepare('INSERT INTO obligations (market_id, debtor_id, creditor_id, exercise, reps, status, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  settle(bets, settled.outcome).forEach((o, i) => {
    // Mark the first one as already paid so the ledger shows both states.
    const verified = i === 0;
    addOb.run(id, o.debtorId, o.creditorId, o.exercise, o.reps, verified ? 'verified' : 'owed', verified ? at(-0.5) : null);
  });
});

const counts = db.prepare('SELECT (SELECT count(*) FROM users) u, (SELECT count(*) FROM markets) m, (SELECT count(*) FROM bets) b, (SELECT count(*) FROM obligations) o').get();
console.log(`Seeded ${counts.u} people, ${counts.m} markets, ${counts.b} bets and ${counts.o} owed rep sets into ${file}`);
