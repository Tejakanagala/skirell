import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const bad = (m, x) => new HttpError(400, m, x);
export const notFound = (m = 'Not found') => new HttpError(404, m);
export const forbidden = (m = 'Forbidden') => new HttpError(403, m);
export const conflict = (m) => new HttpError(409, m);

// async route wrapper
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const now = () => Date.now();
const IST_MS = 5.5 * 3600e3;
export const istDay = (t = Date.now()) => new Date(t + IST_MS).toISOString().slice(0, 10);
export const istDow = (t = Date.now()) => new Date(t + IST_MS).getUTCDay();

export const jparse = (s, d = null) => {
  try {
    return s ? JSON.parse(s) : d;
  } catch {
    return d;
  }
};
export const ref = (prefix) => `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

export const normMobile = (m) => {
  const d = String(m || '').replace(/\D/g, '');
  const t = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
  return /^[6-9]\d{9}$/.test(t) ? t : null;
};
export const isPin = (p) => /^[1-9]\d{5}$/.test(String(p || ''));
export const rupees = (paise) => paise / 100;
export const clamp = (n, a, b) => Math.min(b, Math.max(a, Number.isFinite(+n) ? +n : a));
export const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
