import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { q } from './db.js';
import { HttpError } from './util.js';

export const signUser = (u) => jwt.sign({ uid: u.id }, config.jwtSecret, { expiresIn: '30d' });
export const signTicket = (mobile, purpose) => jwt.sign({ mobile, purpose, t: 'otp' }, config.jwtSecret, { expiresIn: '15m' });
export function readTicket(ticket, purpose) {
  try {
    const p = jwt.verify(ticket, config.jwtSecret);
    if (p.t === 'otp' && p.purpose === purpose) return p.mobile;
  } catch {}
  throw new HttpError(400, 'Verification expired. Please verify your mobile again.');
}

export function auth(req, _res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return next(new HttpError(401, 'Please log in'));
  try {
    const p = jwt.verify(h.slice(7), config.jwtSecret);
    const u = q.get('SELECT id,mobile,name,role,partner_kind,partner_id FROM users WHERE id=?', p.uid);
    if (!u) throw new Error('no user');
    req.user = u;
    next();
  } catch {
    next(new HttpError(401, 'Session expired. Please log in again.'));
  }
}
export const requireRole = (...roles) => (req, _res, next) => (roles.includes(req.user.role) ? next() : next(new HttpError(403, 'Not allowed')));
export const publicUser = (u) => ({ id: u.id, mobile: u.mobile, name: u.name, role: u.role, partnerKind: u.partner_kind || null });
