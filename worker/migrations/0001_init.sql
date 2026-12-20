-- Fitbet schema for Cloudflare D1.

CREATE TABLE users (
  id         INTEGER PRIMARY KEY,
  handle     TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  pass_hash  TEXT NOT NULL,              -- pbkdf2$iterations$salt$hash, base64
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Only a SHA-256 of each session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- Failed sign-ins, to slow down passcode guessing.
CREATE TABLE login_failures (
  handle TEXT NOT NULL,
  at     TEXT NOT NULL
);
CREATE INDEX login_failures_handle ON login_failures(handle, at);

CREATE TABLE markets (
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

CREATE TABLE bets (
  id         INTEGER PRIMARY KEY,
  market_id  INTEGER NOT NULL REFERENCES markets(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  side       TEXT NOT NULL CHECK (side IN ('yes','no')),
  exercise   TEXT NOT NULL,
  reps       INTEGER NOT NULL CHECK (reps > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX bets_market ON bets(market_id);

-- Reps a loser owes a winner after a market settles.
CREATE TABLE obligations (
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
CREATE INDEX obligations_debtor ON obligations(debtor_id);
CREATE INDEX obligations_creditor ON obligations(creditor_id);

-- Proof videos live in D1 itself, split into chunks under D1's 2 MB value limit,
-- so the app needs no paid storage.
CREATE TABLE videos (
  id         INTEGER PRIMARY KEY,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  chunks     INTEGER NOT NULL,
  chunk_size INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE video_chunks (
  video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  idx      INTEGER NOT NULL,
  data     BLOB NOT NULL,
  PRIMARY KEY (video_id, idx)
);

CREATE TABLE proofs (
  id            INTEGER PRIMARY KEY,
  obligation_id INTEGER NOT NULL REFERENCES obligations(id),
  kind          TEXT NOT NULL CHECK (kind IN ('recorded','upload','live')),
  video_id      INTEGER REFERENCES videos(id),
  reps_counted  INTEGER,
  note          TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewer_id   INTEGER REFERENCES users(id),
  review_note   TEXT NOT NULL DEFAULT '',
  reviewed_at   TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX proofs_obligation ON proofs(obligation_id);
