// Per-user history + saved products (private; every query is scoped by user_id) and retention purge.
import { q } from '../db.js';
import { ic } from './config.js';
import { jparse } from '../util.js';

export const HISTORY_CAP = 500;
export const countChecks = (uid) => q.get('SELECT COUNT(*) n FROM ic_checks WHERE user_id=?', uid).n;
export function saveCheck(uid, { result, inputMethod, label }) {
  const r = q.run('INSERT INTO ic_checks(user_id,input_method,product_label,formulation_hash,assessment_result,assessment_version,identified_count,unidentified_count,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    uid, inputMethod, label || null, result.formulation.hash, JSON.stringify(result), ic.assessmentVersion, result.counts.identified, result.counts.unidentified, Date.now());
  return Number(r.lastInsertRowid);
}
const row = (r) => ({ id: r.id, productLabel: r.product_label, inputMethod: r.input_method, identified: r.identified_count, unidentified: r.unidentified_count, createdAt: r.created_at });
export function listChecks(uid, limit, cursor) {
  const rows = q.all(`SELECT id,product_label,input_method,identified_count,unidentified_count,created_at FROM ic_checks WHERE user_id=? ${cursor ? 'AND id<?' : ''} ORDER BY id DESC LIMIT ?`, ...(cursor ? [uid, cursor, limit + 1] : [uid, limit + 1]));
  const more = rows.length > limit;
  return { items: rows.slice(0, limit).map(row), nextCursor: more ? rows[limit - 1].id : null };
}
export const getCheck = (uid, id) => { const r = q.get('SELECT * FROM ic_checks WHERE id=? AND user_id=?', id, uid); return r && { ...row(r), result: jparse(r.assessment_result) }; };
export const deleteCheck = (uid, id) => q.run('DELETE FROM ic_checks WHERE id=? AND user_id=?', id, uid).changes === 1;

export const listSaved = (uid) => q.all('SELECT id,product_source,product_ref,product_name,brand_name,ingredients_text,created_at FROM ic_saved_products WHERE user_id=? ORDER BY id DESC LIMIT 200', uid)
  .map((r) => ({ id: r.id, source: r.product_source, ref: r.product_ref, name: r.product_name, brand: r.brand_name, ingredients: r.ingredients_text, createdAt: r.created_at }));
export function saveProduct(uid, p) {
  q.run('INSERT INTO ic_saved_products(user_id,product_source,product_ref,product_name,brand_name,ingredients_text,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,product_source,product_ref) DO UPDATE SET ingredients_text=excluded.ingredients_text, product_name=excluded.product_name, brand_name=excluded.brand_name',
    uid, p.source, p.ref, p.name, p.brand || null, p.ingredients, Date.now());
  return q.get('SELECT id FROM ic_saved_products WHERE user_id=? AND product_source=? AND product_ref=?', uid, p.source, p.ref).id;
}
export const deleteSaved = (uid, id) => q.run('DELETE FROM ic_saved_products WHERE id=? AND user_id=?', id, uid).changes === 1;

// retention (called from the sweeper, at most hourly)
let lastPurge = 0;
export function purgeExpired(force = false) {
  if (!force && Date.now() - lastPurge < 3600e3) return;
  lastPurge = Date.now();
  const d = 86400e3, h = 3600e3, r = ic.retention;
  q.run('DELETE FROM ic_checks WHERE created_at<?', Date.now() - r.historyDays * d);
  q.run('DELETE FROM ic_security_events WHERE created_at<?', Date.now() - r.securityEventDays * d);
  q.run('DELETE FROM ic_idempotency WHERE created_at<?', Date.now() - r.idempotencyHours * h);
  q.run('DELETE FROM ic_rate_counters WHERE window_start<?', Date.now() - r.rateCounterHours * h);
  q.run('DELETE FROM ic_analysis_cache WHERE created_at<?', Date.now() - 30 * d);
}
