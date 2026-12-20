// A small stand-in for Cloudflare D1, backed by node:sqlite, so the Worker's API
// can be tested with plain `node --test`. It covers the parts of D1 the API uses.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const toSqlite = (v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v === undefined ? null : v);

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Statement(this.db, this.sql, params.map(toSqlite));
  }
  stmt() {
    return this.db.prepare(this.sql);
  }
  async first(column) {
    const row = this.stmt().get(...this.params);
    if (!row) return null;
    return column ? row[column] : { ...row };
  }
  async all() {
    return { success: true, results: this.stmt().all(...this.params).map((r) => ({ ...r })), meta: {} };
  }
  async run() {
    return this.exec();
  }
  exec() {
    const s = this.stmt();
    if (/^\s*(select|with)\b/i.test(this.sql)) return { success: true, results: s.all(...this.params), meta: { changes: 0 } };
    const r = s.run(...this.params);
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function createD1(migrationsDir) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
  }
  return {
    raw: db,
    prepare: (sql) => new Statement(db, sql),
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const out = statements.map((s) => s.exec());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
