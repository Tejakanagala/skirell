// Evidence-based assessment engine. DETERMINISTIC. No AI involved.
// HARD RULES enforced here (and covered by tests):
//  • A safety/sensitivity/restriction statement is produced ONLY from a rule that is active AND approved AND backed by APPROVED evidence.
//  • Function facts (humectant, fragrance …) come from the ingredient table and are labelled with their review status.
//  • Concentration is never inferred from list order. Concentration-dependent rules say the concentration is unknown.
//  • Unknown/unidentified ingredients are reported as unknown – never labelled harmful.
//  • No score, no good/bad verdict.
import { q } from '../db.js';
import { jparse } from '../util.js';
import { publicIngredient, publicEvidence, approvedEvidence, fnLabel } from './ingredients.js';
import { normalizeName } from './normalize.js';

export const LIMITATIONS = [
  'Ingredients are listed on labels in descending order of concentration, but the order does not tell us how much of each ingredient a product contains.',
  'Formulations can change between countries and batches. Always check the label on the pack you hold.',
  'This is general information about ingredients, not medical advice and not a guarantee that a product is suitable or safe for you. Individual reactions can vary.',
  'Ingredients we could not identify have not been assessed.',
];
export const SAFETY_NOTE = 'If you notice swelling of the face, lips or tongue, difficulty breathing, or widespread hives after using a product, stop using it and seek emergency medical help immediately (in India, call 112). For milder or lasting irritation, stop using the product and speak to a doctor or dermatologist.';

const FUNCTION_GROUPS = [['fragrance', 'fragrance', 'fragrance ingredients'], ['preservative', 'preservative', 'preservatives'], ['humectant', 'humectant', 'humectants (help skin hold water)'], ['emollient', 'emollient', 'emollients (soften skin)']];

function activeRules(ingredientIds) {
  if (!ingredientIds.length) return new Map();
  const rows = q.all(`SELECT r.*, e.source_name, e.source_url, e.evidence_summary, e.applicable_jurisdiction, e.applicable_product_type, e.concentration_restrictions, e.evidence_quality, e.publication_date, e.last_reviewed_at
    FROM ic_assessment_rules r JOIN ic_ingredient_evidence e ON e.id=r.evidence_id
    WHERE r.active=1 AND r.review_status='approved' AND e.review_status='approved' AND r.ingredient_id IN (${ingredientIds.map(() => '?').join(',')})`, ...ingredientIds);
  const m = new Map();
  for (const r of rows) (m.get(r.ingredient_id) ?? m.set(r.ingredient_id, []).get(r.ingredient_id)).push(r);
  return m;
}

// resolved: [{position, original, optional, primary, candidates, subIngredients, row|null}]
export function assessPublic(resolved, { productCategory = null } = {}) {
  const seen = new Map();
  const ids = [...new Set(resolved.filter((r) => r.row).map((r) => r.row.id))];
  const rules = activeRules(ids);
  const evCache = new Map();
  const evOf = (id) => evCache.get(id) ?? evCache.set(id, approvedEvidence(id)).get(id);

  const ingredients = resolved.map((r) => {
    const base = { position: r.position, original: r.original, optional: !!r.optional, subIngredients: r.subIngredients?.length ? r.subIngredients : undefined };
    if (!r.row) return { ...base, status: 'unidentified', ingredient: null, evidence: [], warnings: [], suggestions: r.suggestions || [] };
    if (seen.has(r.row.id)) return { ...base, status: 'duplicate', duplicateOf: seen.get(r.row.id), ingredient: publicIngredient(r.row), evidence: [], warnings: [] };
    seen.set(r.row.id, r.position);
    const warnings = (rules.get(r.row.id) || []).map((rule) => {
      const c = jparse(rule.conditions, {}) || {};
      const concDep = !!c.concentration_dependent || rule.rule_type === 'restriction';
      const typeKnown = !c.product_types?.length || (productCategory && c.product_types.includes(productCategory));
      let message = rule.warning_message;
      if (concDep) message += ' The actual concentration of this ingredient in the product is not known.';
      if (!typeKnown) message += productCategory ? '' : ' This guidance applies to certain product types and the product type was not specified.';
      if (c.product_types?.length && productCategory && !c.product_types.includes(productCategory)) return null;       // rule explicitly not applicable
      return { ruleId: rule.id, kind: rule.rule_type === 'professional_review' ? 'professional_review_recommended' : concDep ? 'concentration_dependent_restriction' : 'potential_sensitivity_concern',
        message, evidenceId: rule.evidence_id, source: { name: rule.source_name, url: /^https?:\/\//i.test(rule.source_url || '') ? rule.source_url : null }, ruleVersion: rule.rule_version };
    }).filter(Boolean);
    return { ...base, status: 'identified', ingredient: publicIngredient(r.row), evidence: evOf(r.row.id), warnings };
  });

  const identified = ingredients.filter((i) => i.status === 'identified');
  const unidentified = ingredients.filter((i) => i.status === 'unidentified');
  const duplicates = ingredients.filter((i) => i.status === 'duplicate');
  const findings = [];

  // function facts (labelled with the review status of the data they rest on)
  for (const [code, type, label] of FUNCTION_GROUPS) {
    const hits = identified.filter((i) => i.ingredient.functions.some((f) => f.code === code));
    if (hits.length) findings.push({ type: `${type}_present`, level: 'info', message: `Contains ${label}: ${hits.map((h) => h.ingredient.name).join(', ')}.`, ingredientPositions: hits.map((h) => h.position), basis: hits.every((h) => h.ingredient.reviewStatus === 'approved') ? 'reviewed' : 'unreviewed' });
  }
  const moist = identified.filter((i) => i.ingredient.functions.some((f) => ['humectant', 'emollient', 'occlusive'].includes(f.code)));
  if (moist.length) findings.push({ type: 'moisturizing_ingredients', level: 'info', message: `Includes ingredients commonly used for moisturising: ${moist.map((h) => h.ingredient.name).join(', ')}.`, ingredientPositions: moist.map((h) => h.position), basis: moist.every((h) => h.ingredient.reviewStatus === 'approved') ? 'reviewed' : 'unreviewed' });

  // evidence-backed findings (only from approved rules)
  for (const i of identified) for (const w of i.warnings) findings.push({ type: w.kind, level: w.kind === 'potential_sensitivity_concern' ? 'note' : 'attention', message: `${i.ingredient.name}: ${w.message}`, ingredientPositions: [i.position], evidenceIds: [w.evidenceId], basis: 'reviewed' });

  const noEvidence = identified.filter((i) => i.evidence.length === 0);
  if (identified.length && noEvidence.length) findings.push({ type: 'insufficient_information', level: 'note', message: `No reviewed evidence is loaded for ${noEvidence.length} of ${identified.length} identified ingredients, so this report makes no statement about their safety.`, ingredientPositions: noEvidence.map((i) => i.position) });
  if (unidentified.length) findings.push({ type: 'unidentified_ingredients', level: 'note', message: `${unidentified.length} ingredient${unidentified.length > 1 ? 's were' : ' was'} not recognised and ${unidentified.length > 1 ? 'have' : 'has'} not been assessed. Check the spelling against the label.`, ingredientPositions: unidentified.map((i) => i.position) });

  const withEvidence = identified.length - noEvidence.length;
  const sources = [...new Map(identified.flatMap((i) => i.evidence).map((e) => [e.id, e])).values()];
  const statuses = identified.map((i) => i.ingredient.reviewStatus);
  return {
    ingredients,
    counts: { total: ingredients.length, identified: identified.length, unidentified: unidentified.length, duplicates: duplicates.length, optional: ingredients.filter((i) => i.optional).length },
    findings,
    evidence: { status: !identified.length || withEvidence === 0 ? 'none_reviewed' : withEvidence === identified.length ? 'reviewed' : 'partial', ingredientsWithEvidence: withEvidence, ingredientsTotal: identified.length, sources, lastReviewedAt: sources.reduce((m, e) => Math.max(m, e.reviewedAt || 0), 0) || null },
    dataStatus: statuses.some((s) => s === 'test_data') ? 'sample' : statuses.some((s) => s !== 'approved') ? 'unverified' : 'reviewed',
    limitations: LIMITATIONS,
  };
}

// Personal layer: computed per request, NEVER cached or shared. Uses only what the user supplied for this check.
export function assessPersonal(pub, { allergies = [], minor = false } = {}) {
  const findings = [];
  const terms = [...new Set(allergies.map(normalizeName).filter((t) => t.length >= 3))];
  const FRAG = new Set(['fragrance', 'parfum', 'perfume', 'aroma']);
  for (const term of terms) {
    const exact = [], possible = [];
    for (const i of pub.ingredients) {
      if (i.status === 'unidentified') { if (new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(normalizeName(i.original))) possible.push(i); continue; }
      const ing = i.ingredient, name = normalizeName(ing.name);
      const aliasHit = q.get('SELECT 1 x FROM ic_ingredient_aliases WHERE ingredient_id=? AND normalized_alias=?', ing.id, term);
      if (name === term || aliasHit || (FRAG.has(term) && ing.category === 'fragrance')) exact.push(i);
    }
    if (exact.length) findings.push({ type: 'user_allergy_match', level: 'attention', term, message: `You told us you are sensitive to “${term}”. This list includes: ${[...new Set(exact.map((e) => e.ingredient.name))].join(', ')}.`, ingredientPositions: exact.map((e) => e.position) });
    for (const p of possible) findings.push({ type: 'possible_allergy_match', level: 'note', term, message: `“${term}” appears in “${p.original}”, which we could not identify. Please check the label.`, ingredientPositions: [p.position] });
  }
  if (minor) findings.push({ type: 'minor_guidance', level: 'info', message: 'Because you said you are under 18, please check with a parent, guardian or doctor before trying new skincare products, especially ones with active ingredients.' });
  return { personalized: true, findings, matchedTerms: terms.length };
}
