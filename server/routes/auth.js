import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { q } from '../db.js';
import { sendOtp, checkOtp } from '../otp.js';
import { signUser, signTicket, readTicket, publicUser } from '../auth.js';
import { wrap, bad, normMobile, str } from '../util.js';

const r = Router();
const limiter = (max) => rateLimit({ windowMs: 15 * 60e3, max: process.env.NODE_ENV === 'test' ? 100000 : max, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });
const PURPOSES = ['register', 'reset'];
const checkPassword = (p) => {
  if (typeof p !== 'string' || p.length < 8 || p.length > 72) throw bad('Password must be 8–72 characters');
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw bad('Password must contain letters and numbers');
};

r.post('/otp/send', limiter(20), wrap(async (req, res) => {
  const mobile = normMobile(req.body.mobile), purpose = req.body.purpose;
  if (!mobile) throw bad('Enter a valid 10-digit mobile number');
  if (!PURPOSES.includes(purpose)) throw bad('Invalid request');
  const exists = q.get('SELECT 1 x FROM users WHERE mobile=?', mobile);
  if (purpose === 'register' && exists) throw bad('This number is already registered. Please log in.');
  if (purpose === 'reset' && !exists) throw bad('This number is not registered.');
  const devOtp = await sendOtp(mobile, purpose);
  res.json({ ok: true, devOtp });
}));

r.post('/otp/verify', limiter(30), wrap(async (req, res) => {
  const mobile = normMobile(req.body.mobile), purpose = req.body.purpose;
  if (!mobile || !PURPOSES.includes(purpose)) throw bad('Invalid request');
  checkOtp(mobile, purpose, str(req.body.code, 6));
  res.json({ ticket: signTicket(mobile, purpose) });
}));

r.post('/register', limiter(20), wrap(async (req, res) => {
  const mobile = readTicket(req.body.ticket, 'register');
  checkPassword(req.body.password);
  if (q.get('SELECT 1 x FROM users WHERE mobile=?', mobile)) throw bad('This number is already registered');
  const hash = await bcrypt.hash(req.body.password, 11);
  const info = q.run('INSERT INTO users(mobile,name,password_hash,created_at) VALUES(?,?,?,?)', mobile, str(req.body.name, 60) || null, hash, Date.now());
  const u = q.get('SELECT * FROM users WHERE id=?', Number(info.lastInsertRowid));
  res.json({ token: signUser(u), user: publicUser(u) });
}));

r.post('/login', limiter(15), wrap(async (req, res) => {
  const mobile = normMobile(req.body.mobile);
  const u = mobile && q.get('SELECT * FROM users WHERE mobile=?', mobile);
  const ok = u && (await bcrypt.compare(String(req.body.password || ''), u.password_hash));
  if (!ok) throw bad('Invalid mobile number or password. Please retry.');
  res.json({ token: signUser(u), user: publicUser(u) });
}));

r.post('/reset', limiter(15), wrap(async (req, res) => {
  const mobile = readTicket(req.body.ticket, 'reset');
  checkPassword(req.body.password);
  const u = q.get('SELECT * FROM users WHERE mobile=?', mobile);
  if (!u) throw bad('Account not found');
  q.run('UPDATE users SET password_hash=? WHERE id=?', await bcrypt.hash(req.body.password, 11), u.id);
  res.json({ token: signUser(u), user: publicUser(u) });
}));

export default r;
