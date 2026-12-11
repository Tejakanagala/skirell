import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { migrateUp } from './migrations/index.js';
import path from 'node:path';

export let db;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, mobile TEXT UNIQUE NOT NULL, name TEXT, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer', partner_kind TEXT, partner_id INTEGER,
  ai_consent INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS otps(
  id INTEGER PRIMARY KEY, mobile TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otps ON otps(mobile, purpose, created_at);

CREATE TABLE IF NOT EXISTS skin_profiles(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  quiz TEXT, skin_type TEXT, skin_label TEXT, sensitive INTEGER DEFAULT 0,
  routine_details TEXT, avatar TEXT, updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS analyses(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, photo TEXT, score INTEGER, band TEXT,
  hydration TEXT, oil TEXT, texture TEXT, sensitivity TEXT,
  overall TEXT, summary TEXT, focus TEXT, concerns TEXT, metrics TEXT, extreme INTEGER DEFAULT 0,
  prev_score INTEGER, regions TEXT, report TEXT, provider TEXT
);
CREATE INDEX IF NOT EXISTS idx_analyses_user ON analyses(user_id, created_at);

CREATE TABLE IF NOT EXISTS plan_purchases(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS plans(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package TEXT NOT NULL, weeks INTEGER NOT NULL, analysis_id INTEGER,
  routine TEXT NOT NULL, products TEXT NOT NULL, saved INTEGER NOT NULL DEFAULT 0,
  reminders_enabled INTEGER NOT NULL DEFAULT 0, reminder_time TEXT DEFAULT '09:00',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS checkins(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL,
  done TEXT NOT NULL, total INTEGER NOT NULL, completed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id, day)
);

CREATE TABLE IF NOT EXISTS clinics(
  id INTEGER PRIMARY KEY, name TEXT, pin TEXT, city TEXT, address TEXT, description TEXT,
  fee INTEGER, lat REAL, lng REAL, phone TEXT, hours TEXT, hue INTEGER, active INTEGER NOT NULL DEFAULT 1,
  area TEXT, categories TEXT, services TEXT, placement_until TEXT, is_sample INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS doctors(
  id INTEGER PRIMARY KEY, name TEXT, speciality TEXT, experience INTEGER, fee INTEGER,
  bio TEXT, languages TEXT, rating REAL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS pmu_services(
  id INTEGER PRIMARY KEY, name TEXT, description TEXT, price INTEGER, duration_min INTEGER, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS artists(
  id INTEGER PRIMARY KEY, name TEXT, studio TEXT, studio_address TEXT, pin TEXT, rating REAL,
  bio TEXT, services TEXT, lat REAL, lng REAL, experience INTEGER, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS brands(
  id INTEGER PRIMARY KEY, name TEXT UNIQUE, tagline TEXT, sponsored INTEGER DEFAULT 0, hue INTEGER, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY, sku TEXT UNIQUE, brand TEXT, name TEXT, category TEXT, price INTEGER, mrp INTEGER,
  stock INTEGER NOT NULL DEFAULT 0, ingredients TEXT, description TEXT, tags TEXT, hue INTEGER, size TEXT, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS offers(
  id INTEGER PRIMARY KEY, title TEXT, subtitle TEXT, percent INTEGER, category TEXT, brand TEXT,
  active INTEGER DEFAULT 1, hue INTEGER
);
CREATE TABLE IF NOT EXISTS serviceable(prefix TEXT PRIMARY KEY, city TEXT);

CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, order_no TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  items TEXT NOT NULL, address TEXT NOT NULL, pin TEXT, subtotal INTEGER, discount INTEGER,
  delivery_fee INTEGER, total INTEGER, status TEXT NOT NULL, timeline TEXT, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS bookings(
  id INTEGER PRIMARY KEY, ref TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, target_id INTEGER NOT NULL, service_id INTEGER, title TEXT,
  slot_start TEXT NOT NULL, duration_min INTEGER DEFAULT 30, reason TEXT, amount INTEGER NOT NULL,
  status TEXT NOT NULL, expires_at INTEGER, accepted_at INTEGER, meeting_url TEXT,
  reminded INTEGER DEFAULT 0, created_at INTEGER, updated_at INTEGER, doctor_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);

CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, ref_id INTEGER NOT NULL, amount INTEGER NOT NULL, currency TEXT DEFAULT 'INR',
  rzp_order_id TEXT UNIQUE, rzp_payment_id TEXT, status TEXT NOT NULL, manual INTEGER DEFAULT 0,
  created_at INTEGER, updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_payments_ref ON payments(kind, ref_id);
CREATE TABLE IF NOT EXISTS analysis_credits(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL, status TEXT NOT NULL, analysis_id INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS compare_cache(
  a_id INTEGER NOT NULL, b_id INTEGER NOT NULL, report TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(a_id,b_id)
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS packages(
  id TEXT PRIMARY KEY, name TEXT, price INTEGER, weeks INTEGER, tagline TEXT, features TEXT, max_products INTEGER,
  steps TEXT, popular INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ads(
  id INTEGER PRIMARY KEY, title TEXT, subtitle TEXT, placement TEXT, link TEXT, hue INTEGER,
  starts_at TEXT, ends_at TEXT, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS leads(
  id INTEGER PRIMARY KEY, kind TEXT, name TEXT, business TEXT, mobile TEXT, city TEXT, message TEXT,
  status TEXT NOT NULL DEFAULT 'new', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS staff(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, password_hash TEXT NOT NULL,
  role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER, last_login INTEGER
);
CREATE TABLE IF NOT EXISTS change_requests(
  id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL, staff_name TEXT, resource TEXT NOT NULL, action TEXT NOT NULL,
  target_id TEXT, payload TEXT, before TEXT, status TEXT NOT NULL DEFAULT 'pending', note TEXT,
  decided_by TEXT, decided_at INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cr_status ON change_requests(status, created_at);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY, actor_kind TEXT, actor_id INTEGER, actor_name TEXT, action TEXT NOT NULL,
  resource TEXT, target_id TEXT, detail TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS clinic_doctors(
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  name TEXT NOT NULL, speciality TEXT, experience INTEGER, bio TEXT, active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_clinic_doctors ON clinic_doctors(clinic_id);
CREATE TABLE IF NOT EXISTS clinic_reviews(
  id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  author TEXT, rating INTEGER NOT NULL, body TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clinic_reviews ON clinic_reviews(clinic_id);
CREATE TABLE IF NOT EXISTS pin_areas(
  pin TEXT PRIMARY KEY, area TEXT, city TEXT, lat REAL NOT NULL, lng REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT, body TEXT, link TEXT, read INTEGER DEFAULT 0, created_at INTEGER, dedupe_key TEXT UNIQUE
);
`;

export function initDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(SCHEMA);
  migrate();
  migrateUp(db); // versioned, additive module migrations (see server/migrations)
  return db;
}

function ensureColumn(table, col, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
// Upgrades databases created by older versions (CREATE TABLE IF NOT EXISTS never alters existing tables)
function migrate() {
  ensureColumn('clinics', 'area', 'TEXT');
  ensureColumn('clinics', 'categories', 'TEXT');
  ensureColumn('clinics', 'services', 'TEXT');
  ensureColumn('clinics', 'placement_until', 'TEXT');
  ensureColumn('clinics', 'is_sample', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('bookings', 'doctor_id', 'INTEGER');
  // one active booking per clinic *doctor* per slot (older index was per clinic)
  db.exec('DROP INDEX IF EXISTS idx_slot_active');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_slot_active2 ON bookings(kind, target_id, IFNULL(doctor_id,0), slot_start)
    WHERE status IN ('pending_payment','pending_acceptance','confirmed','charge_failed')`);
}

let depth = 0;
export function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

export const q = {
  get: (sql, ...p) => db.prepare(sql).get(...p),
  all: (sql, ...p) => db.prepare(sql).all(...p),
  run: (sql, ...p) => db.prepare(sql).run(...p),
};
