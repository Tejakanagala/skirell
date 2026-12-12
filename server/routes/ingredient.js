// Ingredient Check API, version 1 (mounted at /api/v1). Contract notes in docs/INGREDIENT_CHECK.md.
// Pipeline: feature flag → request id/logging → identity (user|guest) → rate limit → strict validation → quota → services.
import { Router } from 'express';
import multer from 'multer';
import { q } from '../db.js';
import { config } from '../config.js';
import { ic } from '../ingredient/config.js';
import { s, parse } from '../ingredient/validate.js';
import { requestLogger, securityEvent, log } from '../ingredient/logger.js';
import { identify, requireUser, rateLimit, reserveDaily, quotaUsed, nextResetMs, idempotent } from '../ingredient/ratelimit.js';
import { runAnalysis, previewList } from '../ingredient/analyze.js';
import { searchIngredients, ingredientDetails } from '../ingredient/ingredients.js';
import { searchProducts, getProduct } from '../ingredient/products.js';
import { saveCheck, listChecks, getCheck, deleteCheck, countChecks, HISTORY_CAP, listSaved, saveProduct, deleteSaved } from '../ingredient/history.js';
import { inspectImage } from '../ingredient/image.js';
import { extractText } from '../ingredient/extract.js';
import { aiGate } from '../ingredient/spend.js';
import { factsFrom, explainFacts } from '../ingredient/explain.js';
import { validateGtin, lookupBarcode } from '../ingredient/barcode.js';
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


// ---- label photo → text (mock provider in this build). Image is processed in memory only: never written to disk, never forwarded, zeroed afterwards. ----
const aiUsage = (req, status, extra = {}) => { try { q.run('INSERT INTO ic_ai_usage_logs(user_id,subject_key,request_id,provider,purpose,image_usage,request_status,latency_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?)', req.subject.userId ?? null, req.subject.key, req.id, extra.provider || 'mock', 'label_extraction', 1, status, extra.ms ?? null, Date.now()); } catch { /* accounting must not break the request */ } };
const inflight = new Map();   // per-process concurrency guard (the daily quota + rate limits are database-backed and shared)
function concurrencyGuard(req, res, next) {
  const key = req.subject.key, max = req.subject.kind === 'user' ? ic.limits.aiConcurrentPerUser : 1, n = inflight.get(key) || 0;
  if (n >= max) { res.setHeader('Retry-After', '5'); securityEvent('concurrency_limited', req.id, { subject: req.subject.kind }, 'info'); return next(new HttpError(429, 'Please wait for your current photo to finish processing.', { code: 'too_many_concurrent', retryAfter: 5 })); }
  inflight.set(key, n + 1);
  res.once('close', () => { const c = (inflight.get(key) || 1) - 1; if (c <= 0) inflight.delete(key); else inflight.set(key, c); });
  next();
}
const uploader = multer({ storage: multer.memoryStorage(), limits: { fileSize: ic.limits.uploadMaxBytes, files: 1, fields: 0, parts: 2, headerPairs: 20 } }).single('image');
function receiveImage(req, res, next) {
  if (!/^multipart\/form-data;/i.test(req.headers['content-type'] || '')) return next(new HttpError(415, 'Please send the photo as a file upload. Links to images are not accepted.', { code: 'unsupported_media_type' }));
  if (Number(req.headers['content-length']) > ic.limits.uploadMaxBytes + 4096) return next(new HttpError(413, `That photo is too large (max ${Math.round(ic.limits.uploadMaxBytes / 1048576)} MB).`, { code: 'file_too_large' }));
  uploader(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `That photo is too large (max ${Math.round(ic.limits.uploadMaxBytes / 1048576)} MB).`, { code: 'file_too_large' }));
    securityEvent('upload_rejected', req.id, { reason: String(err.code || 'parse_error') }, 'info');
    next(new HttpError(422, 'We could not read that upload. Please send one photo.', { code: 'invalid_upload' }));
  });
}
r.post('/ingredients/extract', rateLimit({ name: 'iextract', limit: () => ic.limits.extractPerMin, windowSec: 60 }), concurrencyGuard, receiveImage, wrap(async (req, res) => {
  const file = req.file;
  try {
    if (!file) throw new HttpError(422, 'Please choose a photo of the ingredient label.', { code: 'no_file' });
    let img;
    try { img = inspectImage(file.buffer, file.mimetype); } catch (e) { securityEvent('upload_rejected', req.id, { reason: e.extra?.code }, 'info'); throw e; }   // bad files never use the allowance
    const release = reserveDaily(req, res, 'ai_scan', ic.limits.freeAiScansPerDay, ic.limits.guestAiScansPerDay, ic.limits.guestAiScansPerDay * 3);
    const t0 = Date.now();
    let out;
    try { out = await extractText({ buffer: file.buffer, mime: img.mime, width: img.width, height: img.height }, req); }
    catch (e) { release(); if (e instanceof HttpError) throw e;     // gate refusals / too-large are not upstream failures
      if (!aiGate().live) aiUsage(req, 'upstream_failed', { ms: Date.now() - t0 }); log('warn', 'extraction_failed', { requestId: req.id, reason: e.message === 'timeout' ? 'timeout' : 'error' }); throw new HttpError(502, 'Photo reading is not available right now. You can still type or paste the ingredient list.', { code: 'extraction_unavailable' }); }
    if (!out.readable) release();                                    // an unreadable photo does not cost the user an attempt
    if (out.provider === 'mock') aiUsage(req, out.readable ? 'ok' : 'unreadable', { provider: out.provider, ms: Date.now() - t0 });   // live calls are recorded by the spend gate
    res.locals.aiModel = out.provider;
    res.json({ requestId: req.id, provider: out.provider, testData: out.testData, readable: out.readable, lines: out.lines, text: out.lines.map((l) => l.text).join('\n'),
      message: out.readable ? 'Please check every line against your label. Highlighted lines were hard to read – we do not guess.' : 'We could not read this label. Try better light, hold the camera steady, or type the ingredients.',
      usage: { aiScans: { used: quotaUsed(req.subject.key, 'ai_scan'), limit: req.subject.kind === 'user' ? ic.limits.freeAiScansPerDay : ic.limits.guestAiScansPerDay, resetsAt: nextResetMs() } } });
  } finally { file?.buffer?.fill(0); }                                // drop the image bytes immediately
}));

// ---- barcode → product (Skirell database first; optional external source is OFF unless approved) ----
r.get('/products/barcode/:code', rateLimit({ name: 'barcode', limit: () => ic.limits.barcodePerMin, windowSec: 60 }), wrap(async (req, res) => {
  const v = validateGtin(req.params.code);
  if (!v.ok) throw new HttpError(422, 'That barcode doesn’t look right. Please scan again or type the digits carefully.', { code: 'invalid_barcode', reason: v.reason });
  const r2 = await lookupBarcode(v.code);
  res.json({ requestId: req.id, barcode: v.code, found: r2.found, origin: r2.origin || null, externalStatus: r2.external, product: r2.product || null,
    message: r2.found ? 'Please check the ingredient list against the pack in your hand – formulations change between versions and countries.' : 'We don’t have this product yet. Scan the ingredient label instead, or paste the list.' });
}));

// ---- plain-language explanation of the (already computed) findings. Facts only come from the engine's approved-evidence findings. ----
r.post('/ingredients/explain', rateLimit({ name: 'iexplain', limit: 10, windowSec: 60 }), wrap(async (req, res) => {
  const { run } = buildInput(req);
  const result = runAnalysis({ ...run, allergies: [], personalize: false, minor: false });       // personal data is dropped: it can never reach a provider
  const facts = factsFrom(result);
  const live = aiGate().live && facts.length > 0;
  const release = live ? reserveDaily(req, res, 'ai_explain', ic.limits.freeExplainsPerDay, ic.limits.guestExplainsPerDay, ic.limits.guestExplainsPerDay * 3) : () => {};
  try {
    const ex = await explainFacts(facts, req);
    if (ex.provider === 'fallback' || ex.provider === 'none') release();
    res.locals.aiModel = ex.provider; res.locals.estCost = ex.cost;
    const srcById = Object.fromEntries((result.evidence?.sources || []).map((x) => [x.id, x]));
    res.json({ requestId: req.id, state: facts.length ? 'ok' : 'no_reviewed_facts', provider: ex.provider,
      items: ex.items.map((it, i) => ({ ...it, sources: (facts[i].evidenceIds || []).map((id) => srcById[id]).filter(Boolean).map((x) => ({ name: x.sourceName, url: x.sourceUrl })) })),
      note: facts.length ? 'Plain-language wording of reviewed information. If anything differs from the sources listed, the sources are correct.' : 'There is no reviewed evidence for this list yet, so there is nothing to explain beyond what the report already says.' });
  } catch (e) { release(); throw e; }
}));

// ---- usage ----
r.get('/ingredients/usage', (req, res) => {
  res.json({ requestId: req.id, subject: req.subject.kind, manualChecks: dailyUsage(req), ai: { mode: ic.aiMode, available: false, reason: 'ai_not_enabled_in_this_build', extractionTestMode: ic.aiMode === 'mock' && !config.isProd, gate: aiGate().ok ? (aiGate().live ? 'live' : 'mock') : 'refused' }, aiScans: { used: quotaUsed(req.subject.key, 'ai_scan'), limit: req.subject.kind === 'user' ? ic.limits.freeAiScansPerDay : ic.limits.guestAiScansPerDay, resetsAt: nextResetMs() }, guestLimitsApply: req.subject.kind === 'guest',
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
