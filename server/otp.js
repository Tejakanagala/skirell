import crypto from 'node:crypto';
import { q } from './db.js';
import { config } from './config.js';
import { HttpError } from './util.js';

const TTL = 10 * 60e3;
const hash = (mobile, purpose, code) =>
  crypto.createHmac('sha256', config.jwtSecret).update(`${mobile}:${purpose}:${code}`).digest('hex');

async function deliver(mobile, code) {
  if (config.otp.provider === 'msg91') {
    const url = new URL('https://control.msg91.com/api/v5/otp');
    url.searchParams.set('template_id', config.otp.msg91TemplateId);
    url.searchParams.set('mobile', '91' + mobile);
    url.searchParams.set('otp', code);
    const r = await fetch(url, { method: 'POST', headers: { authkey: config.otp.msg91AuthKey, 'content-type': 'application/json' }, body: '{}' });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || body.type === 'error') {
      console.error('MSG91 error', r.status, body);
      throw new HttpError(502, 'Could not send OTP. Please try again.');
    }
    return;
  }
  console.log(`[dev-otp] ${mobile} -> ${code}`);
}

export async function sendOtp(mobile, purpose) {
  const last = q.get('SELECT created_at FROM otps WHERE mobile=? AND purpose=? ORDER BY id DESC LIMIT 1', mobile, purpose);
  if (last && Date.now() - last.created_at < 30e3) throw new HttpError(429, 'Please wait 30 seconds before requesting another OTP');
  const recent = q.get('SELECT COUNT(*) c FROM otps WHERE mobile=? AND created_at>?', mobile, Date.now() - 3600e3);
  if (recent.c >= 6) throw new HttpError(429, 'Too many OTP requests. Try again in an hour.');
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await deliver(mobile, code);
  q.run('INSERT INTO otps(mobile,purpose,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)', mobile, purpose, hash(mobile, purpose, code), Date.now() + TTL, Date.now());
  return config.otp.provider === 'dev' && !config.isProd ? code : undefined;
}

export function checkOtp(mobile, purpose, code) {
  const row = q.get('SELECT * FROM otps WHERE mobile=? AND purpose=? AND consumed=0 ORDER BY id DESC LIMIT 1', mobile, purpose);
  if (!row || row.expires_at < Date.now()) throw new HttpError(400, 'OTP expired. Please request a new one.');
  if (row.attempts >= 5) throw new HttpError(429, 'Too many wrong attempts. Request a new OTP.');
  q.run('UPDATE otps SET attempts=attempts+1 WHERE id=?', row.id);
  const a = Buffer.from(hash(mobile, purpose, String(code))), b = Buffer.from(row.code_hash);
  if (!crypto.timingSafeEqual(a, b)) throw new HttpError(400, 'Incorrect OTP');
  q.run('UPDATE otps SET consumed=1 WHERE id=?', row.id);
}
