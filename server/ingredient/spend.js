// The ONLY gate in front of paid AI. Every provider call must go through guarded(): it checks the kill switch, mode, approvals, key and
// verified pricing, then atomically RESERVES the estimated cost against daily/monthly/per-subject caps, and finally records the real usage.
// In mock mode nothing here ever allows an external call. Failed upstream calls cost 0 and are recorded separately from successes.
import { q, tx } from '../db.js';
import { HttpError, istDay } from '../util.js';
import { ic } from './config.js';
import { securityEvent, log } from './logger.js';

const IST = 5.5 * 3600e3;
const dayStart = (t = Date.now()) => Math.floor((t + IST) / 86400e3) * 86400e3 - IST;
const monthStart = (t = Date.now()) => { const d = new Date(t + IST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST; };
const cfgGet = (k) => q.get('SELECT value FROM ic_config WHERE key=?', k)?.value;
const cfgSet = (k, v, by = 'system') => q.run('INSERT INTO ic_config(key,value,updated_at,updated_by) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, updated_by=excluded.updated_by', k, String(v), Date.now(), by);

// Runtime kill switch (flip without redeploy). Env IC_AI_DISABLED=1 always wins.
export const setKillSwitch = (on, by = 'staff') => cfgSet('ai_disabled', on ? '1' : '0', by);
export const killSwitchOn = () => ic.aiKillSwitch || cfgGet('ai_disabled') === '1';

export const pricingOk = () => Number.isFinite(ic.ai.price.inPerMTok) && Number.isFinite(ic.ai.price.outPerMTok) && ic.ai.price.inPerMTok >= 0 && ic.ai.price.outPerMTok >= 0 && !!ic.ai.price.source;
export const costOf = (inTok, outTok) => (inTok * ic.ai.price.inPerMTok + outTok * ic.ai.price.outPerMTok) / 1e6;

// → { ok:true, live:false } (mock) | { ok:true, live:true } | { ok:false, reason }
export function aiGate() {
  if (killSwitchOn()) return { ok: false, reason: 'kill_switch' };
  if (ic.aiMode === 'mock') return { ok: true, live: false };
  if (ic.aiMode === 'production' && !ic.productionApproved) return { ok: false, reason: 'production_not_approved' };
  if (!ic.ai.apiKey) return { ok: false, reason: 'no_api_key' };
  if (!pricingOk()) return { ok: false, reason: 'pricing_not_configured' };
  return { ok: true, live: true };
}

function spentSince(since, subjectKey) {
  const stale = Date.now() - ic.ai.caps.reserveTtlMs;
  const row = q.get(`SELECT COALESCE(SUM(estimated_cost),0) c FROM ic_ai_usage_logs WHERE created_at>=? AND provider<>'mock' AND (request_status='ok' OR (request_status='reserved' AND created_at>=?))${subjectKey ? ' AND subject_key=?' : ''}`,
    ...(subjectKey ? [since, stale, subjectKey] : [since, stale]));
  return row.c;
}
const budgetError = (scope, requestId) => { securityEvent('ai_budget_exhausted', requestId, { scope }, 'warning'); return new HttpError(503, 'This feature is temporarily unavailable. Please try again later or enter the ingredients yourself.', { code: 'ai_unavailable' }); };
function warnIfNear(scope, spent, cap, requestId) {
  const pct = (spent / cap) * 100; if (pct < ic.ai.caps.warnPct) return;
  const key = `warn:${scope}:${scope === 'month' ? new Date(monthStart() + IST).toISOString().slice(0, 7) : istDay()}`;
  if (cfgGet(key)) return; cfgSet(key, '1');
  securityEvent('ai_budget_warning', requestId, { scope, pct: Math.round(pct) }, 'warning');
}

// Atomically check caps and reserve the estimated cost. Returns a ticket for settle()/fail().
function reserve({ subjectKey, userId, purpose, estIn, maxOut, requestId }) {
  const c = ic.ai.caps, est = costOf(Math.ceil(estIn * c.estimateMargin), maxOut);
  const r = tx(() => {
    const d = spentSince(dayStart()), m = spentSince(monthStart()), u = spentSince(dayStart(), subjectKey);
    if (d + est > c.dailyGlobal) return { refused: 'day' };
    if (m + est > c.monthlyGlobal) return { refused: 'month' };
    if (u + est > c.dailyPerSubject) return { refused: 'subject' };
    const id = Number(q.run("INSERT INTO ic_ai_usage_logs(user_id,subject_key,request_id,provider,model,purpose,input_tokens,output_tokens,image_usage,estimated_cost,request_status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'reserved',?)",
      userId ?? null, subjectKey, requestId, 'anthropic', ic.ai.model, purpose, estIn, maxOut, purpose === 'label_extraction' ? 1 : 0, est, Date.now()).lastInsertRowid);
    return { id, est, d: d + est, m: m + est };
  });
  if (r.refused) throw budgetError(r.refused, requestId);       // thrown OUTSIDE the transaction so the security event is kept
  return r;
}
function settle(t, { inTok, outTok, ms }) {
  const cost = costOf(inTok, outTok);
  q.run("UPDATE ic_ai_usage_logs SET request_status='ok', input_tokens=?, output_tokens=?, estimated_cost=?, latency_ms=? WHERE id=?", inTok, outTok, cost, ms, t.id);
  warnIfNear('day', t.d - t.est + cost, ic.ai.caps.dailyGlobal); warnIfNear('month', t.m - t.est + cost, ic.ai.caps.monthlyGlobal);
  return cost;
}
const fail = (t, status, ms, usage) => (usage ? q.run('UPDATE ic_ai_usage_logs SET request_status=?, input_tokens=?, output_tokens=?, estimated_cost=?, latency_ms=? WHERE id=?', status, usage.inputTokens | 0, usage.outputTokens | 0, costOf(usage.inputTokens | 0, usage.outputTokens | 0), ms ?? null, t.id)
  : q.run('UPDATE ic_ai_usage_logs SET request_status=?, estimated_cost=0, latency_ms=? WHERE id=?', status, ms ?? null, t.id));

// Run `call({ maxOutputTokens, signal })` (must return { result, usage:{inputTokens,outputTokens} }) under the gate.
// Throws HttpError(503 ai_unavailable) when the gate refuses, error with .upstream=true when the provider fails (cost 0, logged 'upstream_failed').
export async function guarded({ req, purpose, estInputTokens, call }) {
  const g = aiGate();
  if (!g.ok) { securityEvent('ai_refused', req.id, { reason: g.reason, purpose }, 'info'); throw new HttpError(503, 'This feature is temporarily unavailable. Please try again later or enter the ingredients yourself.', { code: 'ai_unavailable' }); }
  if (!g.live) throw new Error('guarded() called in mock mode');           // callers must use the mock provider; a live call can never happen here
  const c = ic.ai.caps;
  if (estInputTokens > c.maxInputTokens) throw new HttpError(413, 'That input is too large to process.', { code: 'input_too_large' });
  const t = reserve({ subjectKey: req.subject.key, userId: req.subject.userId, purpose, estIn: estInputTokens, maxOut: c.maxOutputTokens, requestId: req.id });
  const t0 = Date.now(), ac = new AbortController(); let timer;
  try {
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(Object.assign(new Error('timeout'), { upstream: true })); }, ic.ai.timeoutMs); });
    const out = await Promise.race([call({ maxOutputTokens: c.maxOutputTokens, signal: ac.signal }), timeout]);
    const cost = settle(t, { inTok: Math.max(0, Math.floor(out.usage?.inputTokens) || 0), outTok: Math.max(0, Math.floor(out.usage?.outputTokens) || 0), ms: Date.now() - t0 });
    return { ...out, cost };
  } catch (e) {
    fail(t, e.invalidOutput ? 'invalid_output' : 'upstream_failed', Date.now() - t0, e.invalidOutput ? e.usage : null);     // unusable output was still billed: its real tokens count towards the caps, tracked separately
    log('warn', 'ai_call_failed', { requestId: req.id, purpose, reason: e.message === 'timeout' ? 'timeout' : e.invalidOutput ? 'invalid_output' : 'error' });
    throw Object.assign(e, { upstream: true });
  } finally { clearTimeout(timer); }
}

export function spendSummary() {
  const c = ic.ai.caps, d = spentSince(dayStart()), m = spentSince(monthStart());
  const n = (s) => q.get(`SELECT COUNT(*) n FROM ic_ai_usage_logs WHERE created_at>=? AND request_status=?`, dayStart(), s).n;
  return { mode: ic.aiMode, gate: aiGate(), killSwitch: killSwitchOn(), pricingConfigured: pricingOk(), currency: 'USD',
    day: { spent: d, cap: c.dailyGlobal, pct: Math.round((d / c.dailyGlobal) * 100) }, month: { spent: m, cap: c.monthlyGlobal, pct: Math.round((m / c.monthlyGlobal) * 100) },
    today: { ok: n('ok'), upstreamFailed: n('upstream_failed'), invalidOutput: n('invalid_output') } };
}
