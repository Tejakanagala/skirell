import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { q } from '../db.js';
import { getSetting } from '../settings.js';
import { listPackages } from '../routine.js';
import { aiEnabled } from '../ai.js';
import { bad, normMobile, str } from '../util.js';

const r = Router();
r.get('/pricing', (_req, res) => res.json({ analysisPrice: getSetting('analysis_price'), packages: listPackages().map(({ steps, maxProducts, ...p }) => p), aiAvailable: aiEnabled() }));

const enquiry = rateLimit({ windowMs: 3600e3, max: 8, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many submissions. Please try again later.' } });
r.post('/partner-enquiry', enquiry, (req, res) => {
  const b = req.body || {};
  const mobile = normMobile(b.mobile);
  if (!mobile) throw bad('Enter a valid 10-digit mobile number');
  if (!str(b.name, 80)) throw bad('Please enter your name');
  if (b.website) return res.json({ ok: true }); // honeypot
  const kind = ['clinic', 'artist', 'doctor', 'brand', 'other'].includes(b.kind) ? b.kind : 'other';
  q.run('INSERT INTO leads(kind,name,business,mobile,city,message,created_at) VALUES(?,?,?,?,?,?,?)', kind, str(b.name, 80), str(b.business, 120), mobile, str(b.city, 60), str(b.message, 800), Date.now());
  res.json({ ok: true });
});
export default r;
