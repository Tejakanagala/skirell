// Identity (user / guest), distributed-style rate limits and atomic daily quotas.
// Storage is the database (shared by every server process) behind a tiny interface, so Redis/Upstash can replace it later.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { q, tx } from '../db.js';
import { HttpError, istDay } from '../util.js';
import { securityEvent } from './logger.js';

const hmac = (s) => crypto.createHmac('sha256', config.jwtSecret).update(s).digest('hex');
export const ipKey = (req) => 'ip:' + hmac(String(req.ip || 'unknown')).slice(0, 16);          // hashed: raw IPs are not stored

const GUEST_RE = /^g1\.([0-9a-f]{16})\.([0-9a-f]{10})$/;
const mintGuest = () => { const id = crypto.randomBytes(8).toString('hex'); return `g1.${id}.${hmac('guest:' + id).slice(0, 10)}`; };
const validGuest = (t) => { const m = GUEST_RE.exec(t || ''); return !!m && crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(hmac('guest:' + m[1]).slice(0, 10))); };

// Optional auth: valid Bearer → user; none → guest (server-issued signed token); INVALID Bearer → 401 (client logs out).
export function identify(req, res, next) {
  const h = req.headers.authorization || '';
  if (h) {
    try {
      const p = jwt.verify(h.replace(/^Bearer /, ''), config.jwtSecret);
      const u = q.get('SELECT id,mobile,name,role FROM users WHERE id=?', p.uid);
      if (!u) throw new Error('no user');
      req.user = u; req.subject = { kind: 'user', userId: u.id, key: `u:${u.id}`, ipKey: ipKey(req) };
      return next();
    } catch { securityEvent('invalid_token', req.id, { endpoint: req.baseUrl }, 'warning'); return next(new HttpError(401, 'Session expired. Please log in again.', { code: 'unauthorized' })); }
  }
  let tok = req.headers['x-guest-token'];
  if (!validGuest(tok)) { tok = mintGuest(); res.setHeader('x-guest-token', tok); }
  req.subject = { kind: 'guest', key: `g:${tok.split('.')[1]}`, ipKey: ipKey(req), guestToken: tok };
  next();
}
export const requireUser = (req, _res, next) => (req.subject?.kind === 'user' ? next() : next(new HttpError(401, 'Please log in to use this feature.', { code: 'login_required' })));

// ---- fixed-window counters (atomic UPSERT … RETURNING) ----
export function hit(key, limit, windowSec) {
  const now = Date.now(), w = windowSec * 1000, start = Math.floor(now / w) * w;
  const { count } = q.get('INSERT INTO ic_rate_counters(key,window_start,count) VALUES(?,?,1) ON CONFLICT(key,window_start) DO UPDATE SET count=count+1 RETURNING count', key, start);
  return { allowed: count <= limit, count, remaining: Math.max(0, limit - count), retryAfter: Math.max(1, Math.ceil((start + w - now) / 1000)) };
}
const tooMany = (req, res, retryAfter, scope, name) => {
  res.setHeader('Retry-After', String(retryAfter));
  securityEvent('rate_limited', req.id, { name, scope, subject: req.subject?.kind }, 'info');
  return new HttpError(429, 'You are doing that too quickly. Please wait a moment and try again.', { code: 'rate_limited', retryAfter });
};
// per-subject (user or guest token) AND per-IP limits. IP limit is looser: legitimate users share IPs.
export function rateLimit({ name, limit, windowSec = 60, ipLimit }) {
  return (req, res, next) => {
    const lim = typeof limit === 'function' ? limit(req) : limit;
    const a = hit(`${name}:${req.subject.key}`, lim, windowSec);
    if (!a.allowed) return next(tooMany(req, res, a.retryAfter, 'subject', name));
    const b = hit(`${name}:${req.subject.ipKey}`, ipLimit ?? lim * 4, windowSec);
    if (!b.allowed) return next(tooMany(req, res, b.retryAfter, 'ip', name));
    next();
  };
}

// ---- daily quotas with atomic reservation (cannot be exceeded by concurrent requests) ----
export const nextResetMs = () => { const IST = 5.5 * 3600e3, d = 86400e3; return (Math.floor((Date.now() + IST) / d) + 1) * d - IST; };
export function reserveQuota(subjectKey, userId, kind, limit) {
  const period = istDay(), now = Date.now();
  return tx(() => {
    q.run('INSERT OR IGNORE INTO ic_usage_quotas(subject_key,user_id,usage_period,kind,scan_count,quota_limit,updated_at) VALUES(?,?,?,?,0,?,?)', subjectKey, userId ?? null, period, kind, limit, now);
    const r = q.run('UPDATE ic_usage_quotas SET scan_count=scan_count+1, quota_limit=?, updated_at=? WHERE subject_key=? AND usage_period=? AND kind=? AND scan_count<?', limit, now, subjectKey, period, kind, limit);
    const row = q.get('SELECT scan_count FROM ic_usage_quotas WHERE subject_key=? AND usage_period=? AND kind=?', subjectKey, period, kind);
    return { ok: r.changes === 1, used: row.scan_count, limit, resetsAt: nextResetMs() };
  });
}
export const releaseQuota = (subjectKey, kind) => q.run('UPDATE ic_usage_quotas SET scan_count=MAX(0,scan_count-1), updated_at=? WHERE subject_key=? AND usage_period=? AND kind=?', Date.now(), subjectKey, istDay(), kind);
export const quotaUsed = (subjectKey, kind) => q.get('SELECT scan_count n FROM ic_usage_quotas WHERE subject_key=? AND usage_period=? AND kind=?', subjectKey, istDay(), kind)?.n ?? 0;

// Reserve the daily "manual check" allowance for the subject (and the shared-IP allowance for guests). Returns a release() for failures.
export function reserveDaily(req, res, kind, userLimit, guestLimit, guestIpLimit) {
  const s = req.subject;
  const a = reserveQuota(s.key, s.userId, kind, s.kind === 'user' ? userLimit : guestLimit);
  if (!a.ok) throw quotaError(res, a, kind);
  let b = null;
  if (s.kind === 'guest') {
    b = reserveQuota(s.ipKey, null, kind, guestIpLimit);
    if (!b.ok) { releaseQuota(s.key, kind); throw quotaError(res, b, kind); }
  }
  return () => { releaseQuota(s.key, kind); if (b) releaseQuota(s.ipKey, kind); };
}
function quotaError(res, a, kind) {
  const retryAfter = Math.ceil((a.resetsAt - Date.now()) / 1000);
  res.setHeader('Retry-After', String(retryAfter));
  return new HttpError(429, 'You have reached today’s limit for this feature. It resets at midnight (IST).', { code: 'quota_exceeded', kind, limit: a.limit, retryAfter });
}

// ---- idempotency (POST with an Idempotency-Key header; authenticated users only) ----
export function idempotent(endpoint) {
  return (req, res, next) => {
    const key = req.headers['idempotency-key'];
    if (!key) return next();
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) return next(new HttpError(422, 'Invalid Idempotency-Key', { code: 'validation_failed' }));
    const uid = req.subject.userId;
    const ins = q.run('INSERT OR IGNORE INTO ic_idempotency(user_id,key,endpoint,created_at) VALUES(?,?,?,?)', uid, key, endpoint, Date.now());
    if (ins.changes === 0) {
      const row = q.get('SELECT status,response FROM ic_idempotency WHERE user_id=? AND key=? AND endpoint=?', uid, key, endpoint);
      if (row?.response) { res.setHeader('Idempotent-Replay', 'true'); return res.status(row.status).json(JSON.parse(row.response)); }
      return next(new HttpError(409, 'A request with this Idempotency-Key is still being processed.', { code: 'in_progress' }));
    }
    const json = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode < 500) q.run('UPDATE ic_idempotency SET status=?, response=? WHERE user_id=? AND key=? AND endpoint=?', res.statusCode, JSON.stringify(body), uid, key, endpoint);
      else q.run('DELETE FROM ic_idempotency WHERE user_id=? AND key=? AND endpoint=?', uid, key, endpoint); // failed → allow a retry
      return json(body);
    };
    next();
  };
}
