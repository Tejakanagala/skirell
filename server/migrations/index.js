// Tiny versioned migration runner. Each migration exports { version, name, up(db), down(db) }.
// `up` runs automatically at start-up (additive only). `down` is run manually: `npm run migrate -- down`.
import m001 from './001_ingredient_module.js';
import m002 from './002_product_barcodes.js';

export const MIGRATIONS = [m001, m002];

function ensureTable(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)');
}
export const appliedVersions = (db) => { ensureTable(db); return new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)); };

export function migrateUp(db) {
  const done = appliedVersions(db);
  const ran = [];
  for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version)) {
    if (done.has(m.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      m.up(db);
      db.prepare('INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)').run(m.version, m.name, Date.now());
      db.exec('COMMIT');
      ran.push(m.version);
    } catch (e) { db.exec('ROLLBACK'); throw new Error(`Migration ${m.version} (${m.name}) failed: ${e.message}`); }
  }
  return ran;
}

// Rolls back the most recent migration. DESTRUCTIVE (drops tables) – never called automatically.
export function migrateDown(db) {
  const done = [...appliedVersions(db)].sort((a, b) => b - a);
  if (!done.length) return null;
  const m = MIGRATIONS.find((x) => x.version === done[0]);
  if (!m) throw new Error(`No migration file for applied version ${done[0]}`);
  db.exec('BEGIN IMMEDIATE');
  try { m.down(db); db.prepare('DELETE FROM schema_migrations WHERE version=?').run(m.version); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  return m.version;
}
