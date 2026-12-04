import { Router } from 'express';
import { q } from '../db.js';
import { listPackages, getPackage, packageName } from '../routine.js';
import { wrap, bad, notFound, jparse, istDay, istDow, conflict } from '../util.js';

const r = Router();

export function todaySteps(plan, day = istDay()) {
  const dow = new Date(day + 'T00:00:00Z').getUTCDay();
  return plan.steps.filter((s) => s.when !== 'WEEKLY' || dow === 0);
}

export function streakFor(userId) {
  const rows = q.all('SELECT day, completed FROM checkins WHERE user_id=? ORDER BY day DESC LIMIT 400', userId);
  const done = new Set(rows.filter((x) => x.completed).map((x) => x.day));
  let streak = 0, d = Date.now();
  if (!done.has(istDay(d))) d -= 86400e3; // today may still be in progress
  while (done.has(istDay(d))) { streak++; d -= 86400e3; }
  return streak;
}

export function planView(userId) {
  const p = q.get("SELECT * FROM plans WHERE user_id=? ORDER BY id DESC LIMIT 1", userId);
  if (!p) return null;
  const prods = Object.fromEntries(q.all('SELECT id,brand,name,category,price,size,hue,stock FROM products').map((x) => [x.id, x]));
  const steps = jparse(p.routine, []).map((s) => ({ ...s, product: s.productId ? prods[s.productId] || null : null }));
  const view = { id: p.id, package: p.package, packageName: packageName(p.package), weeks: p.weeks, saved: !!p.saved, createdAt: p.created_at, steps, productIds: jparse(p.products, []), reminders: { enabled: !!p.reminders_enabled, time: p.reminder_time } };
  const day = istDay();
  const today = todaySteps(view, day);
  const ck = q.get('SELECT * FROM checkins WHERE user_id=? AND day=?', userId, day);
  const done = (jparse(ck?.done, []) || []).filter((id) => today.some((s) => s.id === id));
  view.today = { day, stepIds: today.map((s) => s.id), done, total: today.length, completed: today.length > 0 && done.length === today.length };
  view.streak = streakFor(userId);
  const start = new Date(istDay(p.created_at) + 'T00:00:00Z').getTime();
  view.weekNo = Math.min(p.weeks, Math.floor((new Date(day + 'T00:00:00Z').getTime() - start) / (7 * 86400e3)) + 1);
  return view;
}

r.get('/packages', (_req, res) => res.json({ packages: listPackages().map(({ steps, maxProducts, ...p }) => p) }));

r.post('/checkout', (req, res) => {
  const pkg = getPackage(req.body.package);
  if (!pkg) throw bad('Choose a package');
  if (!q.get('SELECT 1 x FROM analyses WHERE user_id=?', req.user.id)) throw bad('Complete your skin analysis first');
  const info = q.run("INSERT INTO plan_purchases(user_id,package,amount,status,created_at) VALUES(?,?,?,'pending_payment',?)", req.user.id, pkg.id, pkg.price, Date.now());
  res.json({ kind: 'package', refId: Number(info.lastInsertRowid), amount: pkg.price });
});

r.get('/', (req, res) => res.json({ plan: planView(req.user.id) }));

r.post('/save', (req, res) => {
  const p = q.get('SELECT id FROM plans WHERE user_id=? ORDER BY id DESC LIMIT 1', req.user.id);
  if (!p) throw notFound('No plan to save');
  q.run('UPDATE plans SET saved=1 WHERE id=?', p.id);
  res.json({ plan: planView(req.user.id) });
});

r.put('/reminders', (req, res) => {
  const p = q.get('SELECT id FROM plans WHERE user_id=? ORDER BY id DESC LIMIT 1', req.user.id);
  if (!p) throw notFound('No plan');
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(req.body.time) ? req.body.time : '09:00';
  q.run('UPDATE plans SET reminders_enabled=?, reminder_time=? WHERE id=?', req.body.enabled ? 1 : 0, time, p.id);
  res.json({ plan: planView(req.user.id) });
});

r.post('/checkin', (req, res) => {
  const plan = planView(req.user.id);
  if (!plan) throw notFound('No plan');
  const id = String(req.body.stepId);
  if (!plan.today.stepIds.includes(id)) throw bad('Step is not part of today\'s routine');
  const done = new Set(plan.today.done);
  if (req.body.done) done.add(id); else done.delete(id);
  const completed = done.size === plan.today.total ? 1 : 0;
  q.run(`INSERT INTO checkins(user_id,day,done,total,completed) VALUES(?,?,?,?,?)
         ON CONFLICT(user_id,day) DO UPDATE SET done=excluded.done,total=excluded.total,completed=excluded.completed`, req.user.id, plan.today.day, JSON.stringify([...done]), plan.today.total, completed);
  res.json({ plan: planView(req.user.id) });
});

export default r;
