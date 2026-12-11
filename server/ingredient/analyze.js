// Orchestrates: parse → resolve → duplicates → (public result from cache or engine) → personal layer.
import crypto from 'node:crypto';
import { q } from '../db.js';
import { ic } from './config.js';
import { HttpError, jparse } from '../util.js';
import { parseIngredientText } from './normalize.js';
import { resolveItems, suggest } from './ingredients.js';
import { assessPublic, assessPersonal, SAFETY_NOTE } from './assess.js';

export function evidenceVersion() {
  const t = (name) => q.get(`SELECT COUNT(*) n, COALESCE(MAX(updated_at),0) m FROM ${name}`);
  return crypto.createHash('sha1').update(JSON.stringify([t('ic_ingredients'), t('ic_ingredient_evidence'), t('ic_assessment_rules'), q.get('SELECT COUNT(*) n FROM ic_ingredient_aliases')])).digest('hex').slice(0, 10);
}

export function runAnalysis({ text, productCategory = null, allergies = [], minor = false, personalize = false, lang = 'en', verification = 'user_entered', product = null }) {
  const { items, warnings } = parseIngredientText(text);
  if (!items.length) throw new HttpError(422, 'Please enter at least one ingredient.', { code: 'no_ingredients' });
  const resolved = resolveItems(items);
  // suggestions only for the first few unrecognised items (bounded work), always for the user to confirm
  let budget = 10;
  for (const r of resolved) if (!r.row && budget-- > 0) r.suggestions = suggest(r.primary);

  const hash = crypto.createHash('sha256').update(resolved.map((r) => `${r.optional ? '?' : ''}${r.row ? 'i' + r.row.id : 'u:' + r.primary}`).join('|')).digest('hex');
  const ev = evidenceVersion();
  const key = `${hash}|a${ic.assessmentVersion}|e${ev}|${lang}|${productCategory || '-'}`;
  const hitRow = q.get('SELECT result FROM ic_analysis_cache WHERE cache_key=?', key);
  // The cache holds ONLY the shared, public structure. Whatever the user typed (original text, sub-ingredients) is stripped before
  // caching and re-attached from THIS request, so one user's text can never reach another user. Index i of the result ↔ resolved[i].
  let stored, cache = 'miss';
  if (hitRow) { stored = JSON.parse(hitRow.result); cache = 'hit'; q.run('UPDATE ic_analysis_cache SET hits=hits+1 WHERE cache_key=?', key); }
  else {
    const fresh = assessPublic(resolved, { productCategory });
    stored = { ...fresh, ingredients: fresh.ingredients.map(({ original, subIngredients, ...rest }) => rest) };
    q.run('INSERT OR REPLACE INTO ic_analysis_cache(cache_key,result,created_at) VALUES(?,?,?)', key, JSON.stringify(stored), Date.now());
  }
  const pub = { ...stored, ingredients: stored.ingredients.map((x, i) => ({ ...x, original: resolved[i].original, subIngredients: resolved[i].subIngredients?.length ? resolved[i].subIngredients : undefined })) };
  const personal = personalize ? assessPersonal(pub, { allergies, minor }) : minor ? assessPersonal(pub, { allergies: [], minor: true }) : null;
  return {
    formulation: { hash: hash.slice(0, 16), itemCount: items.length, verification, product },
    ...pub,
    findings: [...(personal?.findings.filter((f) => f.level === 'attention') || []), ...pub.findings, ...(personal?.findings.filter((f) => f.level !== 'attention') || [])],
    personalized: !!personal, parseWarnings: warnings,
    safetyNote: SAFETY_NOTE, aiExplanation: null,
    meta: { assessmentVersion: ic.assessmentVersion, evidenceVersion: ev, cache, generatedAt: Date.now() },
  };
}

// Confirmation step: shows how the text was understood (recognised / not recognised + suggestions) WITHOUT assessing anything.
// Database lookups only → cheap, no AI, does not use the daily check allowance.
export function previewList(text) {
  const { items, warnings } = parseIngredientText(text);
  if (!items.length) throw new HttpError(422, 'Please enter at least one ingredient.', { code: 'no_ingredients' });
  const resolved = resolveItems(items), seen = new Map();
  let budget = 10;
  const out = resolved.map((r) => {
    const base = { position: r.position, original: r.original, optional: !!r.optional };
    if (!r.row) return { ...base, status: 'unidentified', suggestions: budget-- > 0 ? suggest(r.primary) : [] };
    if (seen.has(r.row.id)) return { ...base, status: 'duplicate', name: r.row.inci_name, duplicateOf: seen.get(r.row.id) };
    seen.set(r.row.id, r.position);
    return { ...base, status: 'identified', name: r.row.inci_name };
  });
  return { items: out, counts: { total: out.length, identified: out.filter((i) => i.status === 'identified').length, unidentified: out.filter((i) => i.status === 'unidentified').length, duplicates: out.filter((i) => i.status === 'duplicate').length }, parseWarnings: warnings };
}
