// Ingredient Check API, version 1 (mounted at /api/v1). Contract notes in docs/INGREDIENT_CHECK.md.
// Pipeline: feature flag → request id/logging → identity (user|guest) → rate limit → strict validation → quota → services.
import { Router } from 'express';
import { q } from '../db.js';
import { ic } from '../ingredient/config.js';
import { s, parse } from '../ingredient/validate.js';
import { requestLogger, securityEvent } from '../ingredient/logger.js';
import { identify, requireUser, rateLimit, reserveDaily, quotaUsed, nextResetMs, idempotent } from '../ingredient/ratelimit.js';
import { runAnalysis, previewList } from '../ingredient/analyze.js';
import { searchIngredients, ingredientDetails } from '../ingredient/ingredients.js';
import { searchProducts, getProduct } from '../ingredient/products.js';
import { saveCheck, listChecks, getCheck, deleteCheck, countChecks, HISTORY_CAP, listSaved, saveProduct, deleteSaved } from '../ingredient/history.js';
import { HttpError, jparse, wrap } from '../util.js';

const r = Router();
r.use(requestLogger);
r.use((req, _res, next) => (ic.enabled ? next() : next(new HttpError(503, 'Ingredient Check is not available yet.', { code: 'feature_disabled' }))));
r.use(identify);
r.use(rateLimit({ name: 'api', limit: 120, windowSec: 60 }));   // blanket protection; tighter per-route limits below

const CATEGORY = ['face_care', 'body_care', 'hair_care', 'sun_care', 'cleanser', 'other'];
const analyzeSchema = s.obj({
  ingredients: s.str({ optional: true, max: ic.limits.maxTextChars }),
  items: s.arr(s.str({ min: 1, max: ic.limits.maxItemLen }), { optional: true, max: ic.limits.maxItems }),
  source: s.obj({ source: s.enum(['shop', 'ic']), ref: s.str({ min: 1, max: 40, pattern: /^\d+$/ }) }, { optional: true }),
  inputMethod: s.enum(['manual', 'product', 'label_photo', 'barcode'], { optional: true, default: 'manual' }),
  productCategory: s.enum(CATEGORY, { optional: true }),
  personalize: s.bool({ optional: true, default: false }),
  useProfile: s.bool({ optional: true, default: false }),
  allergies: s.arr(s.str({ min: 1, max: 60 }), { optional: true, max: ic.limits.maxAllergies, default: [] }),
  minor: s.bool({ optional: true, default: false }),
  language: s.enum(['en'], { optional: true, default: 'en' }),
  name: s.str({ optional: true, max: 100 }),
});

function buildInput(req) {
  const b = parse(analyzeSchema, req.body ?? {}, '');
  let text = b.items?.length ? b.items.join('\n') : b.ingredients;
  let product = null, verification = 'user_entered';
  if (b.source) {
    const p = getProduct(b.source.source, b.source.ref);
    if (!p) throw new HttpError(404, 'Product not found.', { code: 'not_found' });
    product = { source: p.source, ref: p.ref, name: p.name, brand: p.brand, category: p.category }; verification = p.verification;
    if (!text) text = p.ingredientsText;       // use the stored list unless the user corrected it
  }
  if (!text || !text.trim()) throw new HttpError(422, 'Please enter at least one ingredient.', { code: 'no_ingredients' });
  let allergies = b.allergies;
  if (b.useProfile && req.subject.kind === 'user') {   // explicit opt-in; read server-side, never sent to any third party
    const d = jparse(q.get('SELECT routine_details FROM skin_profiles WHERE user_id=?', req.subject.userId)?.routine_details, {});
    allergies = [...allergies, ...String(d?.allergies || '').split(/[,;\n]/).map((x) => x.trim()).filter((x) => x && !/^(none|no|nil|n\/a)$/i.test(x)).slice(0, ic.limits.maxAllergies)];
  }
  return { b, run: { text, productCategory: b.productCategory || null, allergies: allergies.slice(0, ic.limits.maxAllergies), minor: b.minor, personalize: b.personalize || (b.useProfile && allergies.length > 0), lang: b.language, verification, product } };
}

const dailyUsage = (req) => ({ used: quotaUsed(req.subject.key, 'manual_check'), limit: req.subject.kind === 'user' ? ic.limits.manualChecksPerDay : ic.limits.guestManualChecksPerDay, resetsAt: nextResetMs() });

// ---- analysis ----
r.post('/ingredients/analyze', wrap(async (req, res) => {
  const { run } = buildInput(req);                                                       // 1. validate first: bad requests never use quota
  const release = reserveDaily(req, res, 'manual_check', ic.limits.manualChecksPerDay, ic.limits.guestManualChecksPerDay, ic.limits.guestManualChecksPerDayPerIp);
  try {
    const result = runAnalysis(run);
    res.locals.cache = result.meta.cache;
    res.json({ requestId: req.id, ...result, usage: { manualChecks: dailyUsage(req) } });
  } catch (e) { release(); throw e; }                                                   // failed requests do not consume the allowance
}));

r.post('/ingredients/preview', rateLimit({ name: 'ipreview', limit: 30, windowSec: 60 }), (req, res) => {
  const { run } = buildInput(req);
  res.json({ requestId: req.id, formulation: { verification: run.verification, product: run.product }, ...previewList(run.text) });
});

// ---- ingredient + product lookup ----
r.get('/ingredients/search', rateLimit({ name: 'isearch', limit: ic.limits.productSearchPerMin, windowSec: 60 }), (req, res) => {
  const { q: term, limit } = parse(s.obj({ q: s.str({ min: 2, max: 60 }), limit: s.int({ optional: true, min: 1, max: 20, default: 10 }) }), req.query);
  res.json({ requestId: req.id, items: searchIngredients(term, limit) });
});
r.get('/ingredients/:id(\\d+)', (req, res) => {
  const d = ingredientDetails(Number(req.params.id));
  if (!d) throw new HttpError(404, 'Ingredient not found.', { code: 'not_found' });
  res.json({ requestId: req.id, ingredient: d });
});
r.get('/products/search', rateLimit({ name: 'psearch', limit: ic.limits.productSearchPerMin, windowSec: 60 }), (req, res) => {
  const p = parse(s.obj({ q: s.str({ min: 2, max: 80 }), limit: s.int({ optional: true, min: 1, max: 20, default: 10 }), cursor: s.int({ optional: true, min: 0, max: 100000, default: 0 }) }), req.query);
  res.json({ requestId: req.id, ...searchProducts(p.q, p.limit, p.cursor) });
});
r.get('/products/:source(shop|ic)/:ref(\\d+)', rateLimit({ name: 'pget', limit: 60, windowSec: 60 }), (req, res) => {
  const p = getProduct(req.params.source, req.params.ref);
  if (!p) throw new HttpError(404, 'Product not found.', { code: 'not_found' });
  res.json({ requestId: req.id, product: p });
});

// ---- usage ----
r.get('/ingredients/usage', (req, res) => {
  res.json({ requestId: req.id, subject: req.subject.kind, manualChecks: dailyUsage(req), ai: { mode: ic.aiMode, available: false, reason: 'ai_not_enabled_in_this_build' }, guestLimitsApply: req.subject.kind === 'guest',
    reference: q.get("SELECT COUNT(*) total, SUM(review_status='approved') approved, SUM(review_status='test_data') sample FROM ic_ingredients") });
});

// ---- private: saved analyses (history) ----
r.post('/ingredients/save', requireUser, idempotent('save'), wrap(async (req, res) => {
  const { b, run } = buildInput(req);
  if (countChecks(req.subject.userId) >= HISTORY_CAP) throw new HttpError(409, 'Your history is full. Please delete older analyses first.', { code: 'history_full' });
  const result = runAnalysis(run);                                // recomputed on the server – a client-supplied result is never stored
  const label = b.name || run.product?.name || 'Pasted ingredient list';
  const id = saveCheck(req.subject.userId, { result, inputMethod: b.inputMethod, label });
  res.status(201).json({ requestId: req.id, id, label });
}));
r.get('/ingredients/history', requireUser, (req, res) => {
  const p = parse(s.obj({ limit: s.int({ optional: true, min: 1, max: 50, default: 20 }), cursor: s.int({ optional: true, min: 1, max: 1e9 }) }), req.query);
  res.json({ requestId: req.id, ...listChecks(req.subject.userId, p.limit, p.cursor) });
});
const owned = (req) => {
  const c = getCheck(req.subject.userId, Number(req.params.id));
  if (!c) { if (q.get('SELECT 1 x FROM ic_checks WHERE id=?', Number(req.params.id))) securityEvent('idor_attempt', req.id, { endpoint: 'history' }, 'warning'); throw new HttpError(404, 'Not found.', { code: 'not_found' }); }
  return c;
};
r.get('/ingredients/history/:id(\\d+)', requireUser, (req, res) => res.json({ requestId: req.id, check: owned(req) }));
r.delete('/ingredients/history/:id(\\d+)', requireUser, (req, res) => { owned(req); deleteCheck(req.subject.userId, Number(req.params.id)); res.json({ requestId: req.id, ok: true }); });

// ---- private: saved products ----
r.get('/ingredients/saved-products', requireUser, (req, res) => res.json({ requestId: req.id, items: listSaved(req.subject.userId) }));
r.post('/ingredients/saved-products', requireUser, (req, res) => {
  const b = parse(s.obj({ source: s.enum(['shop', 'ic', 'manual']), ref: s.str({ min: 1, max: 40 }), name: s.str({ min: 1, max: 100 }), brand: s.str({ optional: true, max: 80 }), ingredients: s.str({ min: 1, max: ic.limits.maxTextChars }) }), req.body ?? {});
  if (b.source !== 'manual') { const p = getProduct(b.source, b.ref); if (!p) throw new HttpError(404, 'Product not found.', { code: 'not_found' }); }
  res.status(201).json({ requestId: req.id, id: saveProduct(req.subject.userId, b) });
});
r.delete('/ingredients/saved-products/:id(\\d+)', requireUser, (req, res) => {
  if (!deleteSaved(req.subject.userId, Number(req.params.id))) throw new HttpError(404, 'Not found.', { code: 'not_found' });
  res.json({ requestId: req.id, ok: true });
});

// ---- report incorrect information (guests allowed, tightly limited) ----
r.post('/ingredients/report', rateLimit({ name: 'report', limit: ic.limits.reportsPerDay, windowSec: 86400, ipLimit: 40 }), (req, res) => {
  const b = parse(s.obj({ ingredientId: s.int({ optional: true, min: 1 }), productRef: s.str({ optional: true, max: 60 }), message: s.str({ min: 5, max: ic.limits.maxReportChars }) }), req.body ?? {});
  if (b.ingredientId && !q.get('SELECT 1 x FROM ic_ingredients WHERE id=?', b.ingredientId)) throw new HttpError(404, 'Ingredient not found.', { code: 'not_found' });
  q.run('INSERT INTO ic_reports(user_id,ingredient_id,product_ref,message,created_at) VALUES(?,?,?,?,?)', req.subject.userId ?? null, b.ingredientId ?? null, b.productRef ?? null, b.message, Date.now());
  res.status(201).json({ requestId: req.id, ok: true });
});

// anything else under /api/v1 is a clean JSON 404 (never falls through to other routers)
r.use((_req, _res, next) => next(new HttpError(404, 'Not found.', { code: 'not_found' })));

export default r;
