import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function openDatabase({ filename = resolve('data/game.db'), migrationDir = resolve('src/persistence/migrations'), migrationFile } = {}) {
  mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const migrationFiles = migrationFile
    ? [migrationFile]
    : readdirSync(migrationDir).filter(name => /^\d+_[a-z0-9_-]+\.sql$/i.test(name)).sort().map(name => resolve(migrationDir, name));
  for (const file of migrationFiles) {
    const version = file.split(/[\\/]/).pop().replace(/\.sql$/i, '');
    const applied = db.prepare('SELECT version FROM schema_migrations WHERE version=?').get(version);
    if (applied) continue;
    const migration = readFileSync(file, 'utf8');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration);
      db.prepare('INSERT INTO schema_migrations(version,applied_at) VALUES(?,?)').run(version, Date.now());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const fk = db.prepare('PRAGMA foreign_keys').get().foreign_keys;
  if (fk !== 1) throw new Error('SQLite foreign-key enforcement could not be enabled');
  return db;
}

export function inTransaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
