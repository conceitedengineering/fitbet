import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY,
  handle     TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS markets (
  id          INTEGER PRIMARY KEY,
  question    TEXT NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  created_by  INTEGER NOT NULL REFERENCES users(id),
  closes_at   TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','void')),
  outcome     TEXT CHECK (outcome IN ('yes','no')),
  resolved_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS bets (
  id         INTEGER PRIMARY KEY,
  market_id  INTEGER NOT NULL REFERENCES markets(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  side       TEXT NOT NULL CHECK (side IN ('yes','no')),
  exercise   TEXT NOT NULL,
  reps       INTEGER NOT NULL CHECK (reps > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS bets_market ON bets(market_id);

-- Reps a loser owes a winner after a market settles.
CREATE TABLE IF NOT EXISTS obligations (
  id          INTEGER PRIMARY KEY,
  market_id   INTEGER NOT NULL REFERENCES markets(id),
  debtor_id   INTEGER NOT NULL REFERENCES users(id),
  creditor_id INTEGER NOT NULL REFERENCES users(id),
  exercise    TEXT NOT NULL,
  reps        INTEGER NOT NULL CHECK (reps > 0),
  status      TEXT NOT NULL DEFAULT 'owed' CHECK (status IN ('owed','submitted','verified')),
  verified_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS obligations_debtor ON obligations(debtor_id);
CREATE INDEX IF NOT EXISTS obligations_creditor ON obligations(creditor_id);

-- A video submitted to pay an obligation, and its review.
CREATE TABLE IF NOT EXISTS proofs (
  id            INTEGER PRIMARY KEY,
  obligation_id INTEGER NOT NULL REFERENCES obligations(id),
  kind          TEXT NOT NULL CHECK (kind IN ('recorded','upload','live')),
  file          TEXT,
  mime          TEXT,
  size          INTEGER,
  reps_counted  INTEGER,
  note          TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewer_id   INTEGER REFERENCES users(id),
  review_note   TEXT NOT NULL DEFAULT '',
  reviewed_at   TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS proofs_obligation ON proofs(obligation_id);
`;

export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

/** Run fn inside a transaction; roll back if it throws. */
export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
