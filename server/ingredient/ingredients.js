// Ingredient database access: exact/alias lookup, fuzzy *suggestions* (never auto-applied), search, details.
import { q } from '../db.js';
import { jparse } from '../util.js';
import { normalizeName, editDistance } from './normalize.js';

export const FUNCTION_LABELS = {
  humectant: 'Humectant', emollient: 'Emollient', occlusive: 'Occlusive', emulsifier: 'Emulsifier', preservative: 'Preservative', fragrance: 'Fragrance',
  solvent: 'Solvent', surfactant: 'Cleansing agent (surfactant)', antioxidant: 'Antioxidant', ph_adjuster: 'pH adjuster', thickener: 'Thickener',
  uv_filter: 'UV filter', exfoliant: 'Exfoliant', colorant: 'Colourant', skin_conditioning: 'Skin conditioning', chelating: 'Stabiliser (chelating agent)',
};
export const fnLabel = (c) => FUNCTION_LABELS[c] || c;
const placeholders = (n) => Array(n).fill('?').join(',');
export const publicIngredient = (r) => r && ({ id: r.id, name: r.inci_name, category: r.ingredient_category, functions: (jparse(r.cosmetic_function, []) || []).map((c) => ({ code: c, label: fnLabel(c) })), description: r.description, reviewStatus: r.review_status, reviewedAt: r.last_reviewed_at });

// Resolve many parsed items at once: first candidate (in order) that matches a name or alias wins.
export function resolveItems(items) {
  const cands = [...new Set(items.flatMap((i) => i.candidates))];
  const byName = new Map(), byAlias = new Map();
  if (cands.length) {
    for (const r of q.all(`SELECT * FROM ic_ingredients WHERE normalized_name IN (${placeholders(cands.length)})`, ...cands)) byName.set(r.normalized_name, r);
    for (const r of q.all(`SELECT i.*, a.normalized_alias na FROM ic_ingredient_aliases a JOIN ic_ingredients i ON i.id=a.ingredient_id WHERE a.normalized_alias IN (${placeholders(cands.length)})`, ...cands)) byAlias.set(r.na, r);
  }
  return items.map((it) => {
    let hit = null;
    for (const c of it.candidates) { hit = byName.get(c) || byAlias.get(c); if (hit) break; }
    return { ...it, row: hit || null };
  });
}

let nameCache = { stamp: '', list: [] };
function allNames() {
  const stamp = JSON.stringify([q.get('SELECT COUNT(*) n, MAX(updated_at) m FROM ic_ingredients'), q.get('SELECT COUNT(*) n FROM ic_ingredient_aliases')]);
  if (nameCache.stamp !== stamp) {
    nameCache = { stamp, list: [
      ...q.all('SELECT id, inci_name label, normalized_name n FROM ic_ingredients'),
      ...q.all('SELECT i.id, i.inci_name label, a.normalized_alias n FROM ic_ingredient_aliases a JOIN ic_ingredients i ON i.id=a.ingredient_id'),
    ] };
  }
  return nameCache.list;
}
// "Did you mean …?" – only offered to the user for confirmation, never applied automatically.
export function suggest(primary, max = 3) {
  if (primary.length < 5) return [];
  const tol = primary.length <= 8 ? 1 : 2, seen = new Set(), out = [];
  for (const e of allNames().map((x) => ({ x, d: editDistance(primary, x.n, tol) })).filter((z) => z.d <= tol).sort((a, b) => a.d - b.d)) {
    if (seen.has(e.x.id)) continue; seen.add(e.x.id); out.push({ id: e.x.id, name: e.x.label }); if (out.length >= max) break;
  }
  return out;
}

const esc = (s) => s.replace(/[\\%_]/g, (m) => '\\' + m);
export function searchIngredients(term, limit = 10) {
  const n = normalizeName(term);
  if (n.length < 2) return [];
  const like = `${esc(n)}%`, any = `%${esc(n)}%`;
  const rows = q.all(`SELECT DISTINCT i.* FROM ic_ingredients i LEFT JOIN ic_ingredient_aliases a ON a.ingredient_id=i.id
    WHERE i.normalized_name LIKE ? ESCAPE '\\' OR a.normalized_alias LIKE ? ESCAPE '\\' OR i.normalized_name LIKE ? ESCAPE '\\'
    ORDER BY (i.normalized_name LIKE ? ESCAPE '\\') DESC, i.inci_name LIMIT ?`, like, like, any, like, limit);
  return rows.map(publicIngredient);
}

export function approvedEvidence(ingredientId) {
  return q.all("SELECT * FROM ic_ingredient_evidence WHERE ingredient_id=? AND review_status='approved' ORDER BY publication_date DESC", ingredientId).map(publicEvidence);
}
export const publicEvidence = (e) => ({
  id: e.id, sourceName: e.source_name, sourceUrl: /^https?:\/\//i.test(e.source_url || '') ? e.source_url : null, summary: e.evidence_summary,
  jurisdiction: e.applicable_jurisdiction, productType: e.applicable_product_type, concentrationRestrictions: e.concentration_restrictions,
  quality: e.evidence_quality, publicationDate: e.publication_date, reviewedAt: e.last_reviewed_at,
});
export function ingredientDetails(id) {
  const r = q.get('SELECT * FROM ic_ingredients WHERE id=?', id);
  if (!r) return null;
  return { ...publicIngredient(r), aliases: q.all('SELECT alias FROM ic_ingredient_aliases WHERE ingredient_id=? ORDER BY alias', id).map((a) => a.alias), evidence: approvedEvidence(id) };
}
