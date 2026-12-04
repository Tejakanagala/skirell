import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { q } from '../db.js';
import { config } from '../config.js';
import { publicUser } from '../auth.js';
import { analysisOut } from './skin.js';
import { planView } from './plan.js';
import { bookingOut } from './bookings.js';
import { activeAds } from './shop.js';
import { jparse, str } from '../util.js';

const r = Router();

r.get('/home', (req, res) => {
  const u = req.user;
  const prof = q.get('SELECT * FROM skin_profiles WHERE user_id=?', u.id);
  const analysis = analysisOut(q.get('SELECT * FROM analyses WHERE user_id=? ORDER BY id DESC LIMIT 1', u.id));
  const analysisCount = q.get('SELECT COUNT(*) c FROM analyses WHERE user_id=?', u.id).c;
  const plan = planView(u.id);
  const next = q.get("SELECT * FROM bookings WHERE user_id=? AND status IN ('confirmed','pending_acceptance') AND slot_start>? ORDER BY slot_start LIMIT 1", u.id, new Date(Date.now() - 3600e3).toISOString());
  res.json({
    user: publicUser(u), analysis, analysisCount, ads: activeAds('home'), avatar: jparse(prof?.avatar), skinLabel: prof?.skin_label || null,
    plan: plan && plan.saved ? { package: plan.packageName, weekNo: plan.weekNo, weeks: plan.weeks, today: plan.today, streak: plan.streak } : null,
    hasUnsavedPlan: !!(plan && !plan.saved),
    nextBooking: next ? bookingOut(next) : null,
    unread: q.get('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0', u.id).c,
  });
});

r.get('/me', (req, res) => res.json({ user: publicUser(req.user) }));
r.put('/me', (req, res) => {
  q.run('UPDATE users SET name=? WHERE id=?', str(req.body.name, 60) || null, req.user.id);
  res.json({ user: publicUser({ ...req.user, name: str(req.body.name, 60) || null }) });
});

// Right to erasure: removes the account, bookings, orders, analyses and uploaded selfies.
r.delete('/me', (req, res) => {
  for (const a of q.all('SELECT photo FROM analyses WHERE user_id=?', req.user.id)) {
    if (a.photo) fs.rmSync(path.resolve(config.uploadDir, a.photo), { force: true });
  }
  q.run('DELETE FROM users WHERE id=?', req.user.id);
  res.json({ ok: true });
});

r.get('/notifications', (req, res) => res.json({ items: q.all('SELECT id,title,body,link,read,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50', req.user.id) }));
r.post('/notifications/read', (req, res) => { q.run('UPDATE notifications SET read=1 WHERE user_id=?', req.user.id); res.json({ ok: true }); });

export default r;
