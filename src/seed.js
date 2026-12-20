// Resets the local database and fills it with a small friend group and markets.
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, tx } from './db.js';
import { settle } from '../public/shared/core.js';
import { PEOPLE as people, OPEN_MARKETS as markets, SETTLED_MARKET as settled } from '../public/shared/seed-data.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const file = process.env.FITBET_DB || join(ROOT, 'data/fitbet.db');
for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
const db = openDb(file);

const day = 24 * 60 * 60 * 1000;
const at = (offsetDays) => new Date(Date.now() + offsetDays * day).toISOString();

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

  const id = Number(addMarket.run(settled.question, settled.details, ids[settled.by], at(settled.closes)).lastInsertRowid);
  db.prepare("UPDATE markets SET status = 'resolved', outcome = ?, resolved_at = ? WHERE id = ?").run(settled.outcome, at(-settled.resolvedDaysAgo), id);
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
