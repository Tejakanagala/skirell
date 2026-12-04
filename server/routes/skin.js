import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { q, tx } from '../db.js';
import { config } from '../config.js';
import { QUIZ, CONCERNS, SEVERITIES, skinTypeFromAnswers, analyse, validateConcerns } from '../skin.js';
import { evaluate } from '../ingredients.js';
import { heuristicReport, compareHeuristic, cleanRegions } from '../report.js';
import { aiEnabled, aiReport, aiCompare } from '../ai.js';
import { getSetting } from '../settings.js';
import { wrap, bad, notFound, jparse, clamp, str, HttpError } from '../util.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024, files: 1 } });

function sniff(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.slice(1, 4).toString() === 'PNG') return 'png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}
const readPhoto = (a) => { try { return fs.readFileSync(path.resolve(config.uploadDir, a.photo)); } catch { return null; } };
const out = (a, full = false) => a && ({
  id: a.id, createdAt: a.created_at, score: a.score, band: a.band, overall: a.overall, summary: a.summary,
  findings: { hydration: a.hydration, oil: a.oil, texture: a.texture, sensitivity: a.sensitivity },
  focus: jparse(a.focus, []), concerns: jparse(a.concerns, []), extreme: !!a.extreme,
  delta: a.prev_score != null ? a.score - a.prev_score : null, hasPhoto: !!a.photo,
  tone: jparse(a.metrics, {}).tone || null, regions: jparse(a.regions, []), provider: a.provider || 'estimate',
  ...(full ? { report: jparse(a.report, null) } : {}),
});
export const analysisOut = out;
const count = (uid) => q.get('SELECT COUNT(*) c FROM analyses WHERE user_id=?', uid).c;

r.get('/quiz', (_req, res) => {
  res.json({ questions: QUIZ.map((x) => ({ id: x.id, text: x.text, options: x.options.map((o) => o.label) })), concerns: CONCERNS, severities: SEVERITIES });
});

r.get('/profile', (req, res) => {
  const p = q.get('SELECT * FROM skin_profiles WHERE user_id=?', req.user.id);
  res.json({ profile: p && { skinType: p.skin_type, label: p.skin_label, sensitive: !!p.sensitive, routineDetails: jparse(p.routine_details), avatar: jparse(p.avatar) } });
});

r.post('/type', (req, res) => {
  const t = skinTypeFromAnswers(req.body.answers);
  if (!t) throw bad('Please answer all questions');
  q.run(`INSERT INTO skin_profiles(user_id,quiz,skin_type,skin_label,sensitive,updated_at) VALUES(?,?,?,?,?,?)
         ON CONFLICT(user_id) DO UPDATE SET quiz=excluded.quiz, skin_type=excluded.skin_type, skin_label=excluded.skin_label, sensitive=excluded.sensitive, updated_at=excluded.updated_at`,
  req.user.id, JSON.stringify({ dryIdx: t.dryIdx, oilIdx: t.oilIdx, sensIdx: t.sensIdx }), t.type, t.label, t.sensitive ? 1 : 0, Date.now());
  res.json({ skinType: t.type, label: t.label, sensitive: t.sensitive });
});

// ---- pricing gate: 1st analysis free, every re-check is paid ----
r.get('/analysis/status', (req, res) => {
  const n = count(req.user.id);
  const credit = q.get("SELECT id FROM analysis_credits WHERE user_id=? AND status='paid' ORDER BY id LIMIT 1", req.user.id);
  res.json({ count: n, free: n === 0, creditAvailable: !!credit, price: getSetting('analysis_price'), aiAvailable: aiEnabled(), aiConsent: !!q.get('SELECT ai_consent c FROM users WHERE id=?', req.user.id).c });
});
r.post('/analysis/checkout', (req, res) => {
  if (count(req.user.id) === 0) throw bad('Your first analysis is free');
  const paid = q.get("SELECT id FROM analysis_credits WHERE user_id=? AND status='paid' LIMIT 1", req.user.id);
  if (paid) return res.json({ alreadyPaid: true });
  const price = getSetting('analysis_price');
  if (!(price > 0)) { q.run("INSERT INTO analysis_credits(user_id,amount,status,created_at) VALUES(?,0,'paid',?)", req.user.id, Date.now()); return res.json({ alreadyPaid: true }); }
  q.run("DELETE FROM analysis_credits WHERE user_id=? AND status='pending_payment'", req.user.id);
  const info = q.run("INSERT INTO analysis_credits(user_id,amount,status,created_at) VALUES(?,?,'pending_payment',?)", req.user.id, price, Date.now());
  res.json({ kind: 'analysis', refId: Number(info.lastInsertRowid), amount: price });
});

// selfie → analysis. Multipart: photo, metrics(JSON incl. regions), concerns(JSON, optional), aiConsent
r.post('/analysis', upload.single('photo'), wrap(async (req, res) => {
  if (!req.file) throw bad('Please add a selfie');
  const ext = sniff(req.file.buffer);
  if (!ext) throw bad('Photo must be a JPEG, PNG or WebP image');
  const m = jparse(req.body.metrics, null);
  if (!m) throw bad('Missing image data');
  const concerns = req.body.concerns ? validateConcerns(jparse(req.body.concerns, null)) : [];
  if (!concerns) throw bad('Invalid concerns');

  const uid = req.user.id;
  const existing = count(uid);
  let credit = null;
  if (existing > 0) {
    credit = q.get("SELECT id FROM analysis_credits WHERE user_id=? AND status='paid' ORDER BY id LIMIT 1", uid);
    if (!credit) throw new HttpError(402, `Your first analysis was free. A re-check costs ₹${getSetting('analysis_price') / 100}.`, { code: 'payment_required', price: getSetting('analysis_price') });
  }

  const metrics = { shine: clamp(m.shine, 0, 1), texture: clamp(m.texture, 0, 1), redness: clamp(m.redness, 0, 1) };
  const rgb = Array.isArray(m.rgb) && m.rgb.length === 3 ? m.rgb.map((v) => Math.round(clamp(v, 0, 255))) : null;
  if (rgb) metrics.tone = '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
  let regions = cleanRegions(m.regions, 6);

  const prof = q.get('SELECT * FROM skin_profiles WHERE user_id=?', uid);
  const quiz = prof ? jparse(prof.quiz, null) : null;
  let type;
  if (prof) type = { type: prof.skin_type, label: prof.skin_label };
  else {
    const t = metrics.shine * 3 > 0.6 ? 'oily' : metrics.texture > 0.6 ? 'dry' : 'normal';
    type = { type: t, label: t[0].toUpperCase() + t.slice(1) };
  }
  const a = analyse({ type, quiz, metrics, concerns });

  // consent for sending the photo to the AI provider is explicit and stored
  const consent = req.body.aiConsent === '1' || req.body.aiConsent === 'true';
  q.run('UPDATE users SET ai_consent=? WHERE id=?', consent ? 1 : 0, uid);
  let report = null;
  if (consent && aiEnabled()) {
    try { report = await aiReport({ buffer: req.file.buffer, a, concerns, skinLabel: type.label }); if (report.areas.length) regions = report.areas; }
    catch (e) { console.error('AI report failed, using estimate:', e.message); }
  }
  if (!report) report = heuristicReport({ a, regions, concerns });
  report.recommendations ??= heuristicReport({ a, regions, concerns }).recommendations;
  report.disclaimer ??= 'Cosmetic estimate – not a medical diagnosis. See a dermatologist for skin conditions.';

  fs.mkdirSync(config.uploadDir, { recursive: true });
  const fname = `${uid}-${crypto.randomBytes(12).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(config.uploadDir, fname), req.file.buffer);
  const prev = q.get('SELECT score FROM analyses WHERE user_id=? ORDER BY id DESC LIMIT 1', uid);
  const id = tx(() => {
    const info = q.run(`INSERT INTO analyses(user_id,created_at,photo,score,band,hydration,oil,texture,sensitivity,overall,summary,focus,concerns,metrics,extreme,prev_score,regions,report,provider)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, uid, Date.now(), fname, a.score, a.band, a.hydration, a.oil, a.texture, a.sensitivity, a.overall, a.summary, JSON.stringify(a.focus), JSON.stringify(concerns), JSON.stringify(metrics), a.extreme ? 1 : 0, prev?.score ?? null, JSON.stringify(regions), JSON.stringify(report), report.provider);
    const aid = Number(info.lastInsertRowid);
    if (credit) q.run("UPDATE analysis_credits SET status='used', analysis_id=? WHERE id=? AND status='paid'", aid, credit.id);
    return aid;
  });
  res.json({ analysis: out(q.get('SELECT * FROM analyses WHERE id=?', id), true), quizDone: !!prof });
}));

// Attach/replace concerns on an existing analysis and recompute (wizard: photo first, then concerns)
r.put('/analysis/:id/concerns', (req, res) => {
  const a = q.get('SELECT * FROM analyses WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!a) throw notFound();
  const concerns = validateConcerns(req.body.concerns);
  if (!concerns) throw bad('Invalid concerns');
  const prof = q.get('SELECT * FROM skin_profiles WHERE user_id=?', req.user.id);
  const m = jparse(a.metrics, {});
  const type = prof ? { type: prof.skin_type, label: prof.skin_label } : { type: 'normal', label: 'Normal' };
  const r2 = analyse({ type, quiz: prof ? jparse(prof.quiz, null) : null, metrics: m, concerns });
  let report = jparse(a.report, null);
  if (!report || report.provider !== 'ai') report = heuristicReport({ a: r2, regions: jparse(a.regions, []), concerns });
  q.run('UPDATE analyses SET score=?,band=?,hydration=?,oil=?,texture=?,sensitivity=?,overall=?,summary=?,focus=?,concerns=?,extreme=?,report=? WHERE id=?',
    r2.score, r2.band, r2.hydration, r2.oil, r2.texture, r2.sensitivity, r2.overall, r2.summary, JSON.stringify(r2.focus), JSON.stringify(concerns), r2.extreme ? 1 : 0, JSON.stringify(report), a.id);
  res.json({ analysis: out(q.get('SELECT * FROM analyses WHERE id=?', a.id), true) });
});

r.get('/analysis/latest', (req, res) => {
  res.json({ analysis: out(q.get('SELECT * FROM analyses WHERE user_id=? ORDER BY id DESC LIMIT 1', req.user.id), true), count: count(req.user.id) });
});
r.get('/analysis/history', (req, res) => {
  res.json({ items: q.all('SELECT * FROM analyses WHERE user_id=? ORDER BY id ASC LIMIT 60', req.user.id).map((a) => out(a)) });
});
r.get('/analysis/:id', (req, res) => {
  const a = q.get('SELECT * FROM analyses WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!a) throw notFound();
  res.json({ analysis: out(a, true) });
});

// before / after comparison + "what changed" report
r.get('/compare', wrap(async (req, res) => {
  const ids = [Number(req.query.a), Number(req.query.b)];
  const rows = ids.map((id) => q.get('SELECT * FROM analyses WHERE id=? AND user_id=?', id, req.user.id));
  if (rows.some((x) => !x)) throw notFound('Analysis not found');
  let [A, B] = rows;
  if (A.created_at > B.created_at) [A, B] = [B, A];
  const cached = q.get('SELECT report FROM compare_cache WHERE a_id=? AND b_id=?', A.id, B.id);
  let rep = cached && jparse(cached.report, null);
  if (!rep) {
    rep = compareHeuristic(A, B);
    const consent = q.get('SELECT ai_consent c FROM users WHERE id=?', req.user.id).c;
    const [pa, pb] = [readPhoto(A), readPhoto(B)];
    if (consent && aiEnabled() && pa && pb) {
      try { const ai = await aiCompare({ bufA: pa, bufB: pb, A, B }); rep = { ...rep, provider: 'ai', summary: ai.summary || rep.summary, aiChanges: ai.changes }; }
      catch (e) { console.error('AI compare failed, using estimate:', e.message); }
    }
    q.run('INSERT OR REPLACE INTO compare_cache(a_id,b_id,report,created_at) VALUES(?,?,?,?)', A.id, B.id, JSON.stringify(rep), Date.now());
  }
  res.json({ before: out(A), after: out(B), ...rep });
}));

r.get('/photo/:id', (req, res) => {
  const a = q.get('SELECT photo FROM analyses WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!a?.photo) throw notFound();
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(path.resolve(config.uploadDir, a.photo));
});

r.put('/routine-details', (req, res) => {
  const b = req.body || {};
  const d = { using: str(b.using, 300), actives: str(b.actives, 200), allergies: str(b.allergies, 200), sunscreen: ['daily', 'sometimes', 'never'].includes(b.sunscreen) ? b.sunscreen : 'sometimes', budget: ['low', 'mid', 'high'].includes(b.budget) ? b.budget : 'mid', pregnant: !!b.pregnant };
  q.run(`INSERT INTO skin_profiles(user_id,routine_details,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET routine_details=excluded.routine_details, updated_at=excluded.updated_at`, req.user.id, JSON.stringify(d), Date.now());
  res.json({ ok: true });
});

const HEX = /^#[0-9a-f]{6}$/i;
r.put('/avatar', (req, res) => {
  const b = req.body || {};
  if (!HEX.test(b.tone)) throw bad('Invalid avatar');
  const av = { tone: b.tone, hair: clamp(b.hair, 0, 3) | 0, hairColor: HEX.test(b.hairColor) ? b.hairColor : '#3b2a24', markers: (Array.isArray(b.markers) ? b.markers : []).filter((x) => CONCERNS.includes(x)).slice(0, 13) };
  q.run(`INSERT INTO skin_profiles(user_id,avatar,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET avatar=excluded.avatar, updated_at=excluded.updated_at`, req.user.id, JSON.stringify(av), Date.now());
  res.json({ avatar: av });
});

r.post('/ingredients/check', (req, res) => {
  const text = str(req.body.text, 6000);
  if (text.length < 3) throw bad('Paste an ingredient list or choose a product');
  const prof = q.get('SELECT * FROM skin_profiles WHERE user_id=?', req.user.id);
  const an = q.get('SELECT concerns FROM analyses WHERE user_id=? ORDER BY id DESC LIMIT 1', req.user.id);
  const result = evaluate(text, prof, jparse(an?.concerns, []));
  res.json({ ...result, profileUsed: !!prof, skin: prof?.skin_label || null });
});

export default r;
