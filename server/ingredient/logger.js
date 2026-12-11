// Structured logging with redaction + security-event recording. Never logs bodies, query strings, headers, images or health data.
import crypto from 'node:crypto';
import { q } from '../db.js';

const SECRET_KEY = /authorization|cookie|password|secret|api[-_]?key|token|database[-_]?url|credential|set-cookie|ingredients?|allerg/i;
export function redact(v, depth = 0) {
  if (v == null || depth > 4) return v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1));
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) ? '[redacted]' : redact(x, depth + 1)]));
  if (typeof v === 'string') return v.length > 200 ? v.slice(0, 200) + '…' : v;
  return v;
}

const quiet = () => process.env.NODE_ENV === 'test' && process.env.IC_LOG !== '1';
export function log(level, msg, fields = {}) {
  if (quiet()) return;
  console.log(JSON.stringify({ t: new Date().toISOString(), level, msg, ...redact(fields) }));
}

export function securityEvent(type, requestId, meta = {}, severity = 'info') {
  try {
    q.run('INSERT INTO ic_security_events(event_type,request_id,sanitized_metadata,severity,created_at) VALUES(?,?,?,?,?)', type, requestId || null, JSON.stringify(redact(meta)), severity, Date.now());
  } catch { /* monitoring must never break a request */ }
  log(severity === 'info' ? 'info' : 'warn', 'security_event', { type, requestId, severity });
}

// request id + one structured line per request (endpoint = route pattern, never the raw URL)
export function requestLogger(req, res, next) {
  req.id = crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number((process.hrtime.bigint() - start) / 1000000n);
    const category = res.statusCode >= 500 ? 'server_error' : res.statusCode === 429 ? 'rate_limited' : res.statusCode >= 400 ? 'client_error' : 'ok';
    log(res.statusCode >= 500 ? 'error' : 'info', 'request', {
      requestId: req.id, endpoint: `${req.method} ${req.baseUrl}${req.route?.path ?? ''}`, status: res.statusCode, ms,
      subject: req.subject?.kind, cache: res.locals.cache, aiModel: res.locals.aiModel, tokens: res.locals.tokens, estCost: res.locals.estCost, errorCategory: category === 'ok' ? undefined : category,
    });
  });
  next();
}
