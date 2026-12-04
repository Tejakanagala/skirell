import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { q, tx } from '../db.js';
import { config } from '../config.js';
import { RESOURCES, clean, listRows, getRow, applyChange, metaFor, diffFor } from '../staff/resources.js';
import { orderOut } from './shop.js';
import { bookingOut } from './bookings.js';
import { notify } from '../notify.js';
import { wrap, bad, notFound, conflict, forbidden, HttpError, jparse, str, normMobile } from '../util.js';

const r = Router();
const login = rateLimit({ windowMs: 15 * 60e3, max: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });

export function audit(actor, action, resource, targetId, detail) {
  q.run('INSERT INTO audit_log(actor_kind,actor_id,actor_name,action,resource,target_id,detail,created_at) VALUES(?,?,?,?,?,?,?,?)',
    actor.kind, actor.id, actor.name, action, resource || null, targetId != null ? String(targetId) : null, detail ? JSON.stringify(detail) : null, Date.now());
}
const actorOf = (s) => ({ kind: s.role, id: s.id, name: s.name || s.email });

// ---------- auth (separate endpoints/tokens from customers) ----------
r.post('/auth/login', login, wrap(async (req, res) => {
  const { email, password, portal } = req.body || {};
  const s = q.get('SELECT * FROM staff WHERE email=? AND active=1', str(email, 120).toLowerCase());
  const ok = s && (await bcrypt.compare(String(password || ''), s.password_hash));
  if (!ok) throw bad('Invalid email or password');
  const want = portal === 'superadmin' ? 'superadmin' : 'employee';
  if (s.role !== want) throw forbidden(want === 'superadmin' ? 'This login is for the Super Admin only. Employees: use /staff' : 'Super Admin: please use /superadmin to sign in');
  q.run('UPDATE staff SET last_login=? WHERE id=?', Date.now(), s.id);
  audit(actorOf(s), 'login');
  res.json({ token: jwt.sign({ sid: s.id, k: 'staff' }, config.jwtSecret, { expiresIn: '12h' }), staff: { id: s.id, email: s.email, name: s.name, role: s.role } });
}));

function staffAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  try {
    const p = jwt.verify(h.slice(7), config.jwtSecret);
    if (p.k !== 'staff') throw new Error('not staff');
    const s = q.get('SELECT * FROM staff WHERE id=? AND active=1', p.sid);
    if (!s) throw new Error('inactive');
    req.staff = s;
    next();
  } catch { next(new HttpError(401, 'Please sign in')); }
}
const superOnly = (req, _res, next) => (req.staff.role === 'superadmin' ? next() : next(forbidden('Super Admin only')));
r.use(staffAuth);

r.get('/me', (req, res) => res.json({ staff: { id: req.staff.id, email: req.staff.email, name: req.staff.name, role: req.staff.role } }));
r.get('/meta', (_req, res) => res.json({ resources: metaFor() }));
r.get('/data/:res', (req, res) => {
  if (!RESOURCES[req.params.res]) throw notFound();
  res.json({ rows: listRows(req.params.res) });
});

// ---------- change workflow ----------
// employees: submit → pending (nothing changes yet). super admin: applies immediately (and it is logged).
r.post('/data/:res', wrap(async (req, res) => {
  const key = req.params.res, rs = RESOURCES[key];
  if (!rs) throw notFound();
  const { action, id, values } = req.body || {};
  if (!['create', 'update', 'delete', 'restore'].includes(action)) throw bad('Invalid action');
  if (rs.special === 'settings' && action !== 'update') throw bad('Settings can only be edited');
  let cleaned = null, before = null, partner = null;
  if (action === 'create') {
    cleaned = clean(key, values, { creating: true });
    if (rs.partner && values?._partner?.mobile) {
      const mobile = normMobile(values._partner.mobile);
      if (!mobile) throw bad('Partner login: enter a valid 10-digit mobile');
      if (String(values._partner.password || '').length < 8) throw bad('Partner login: password must be at least 8 characters');
      partner = { mobile, hash: await bcrypt.hash(String(values._partner.password), 11) };
    }
  } else {
    before = getRow(key, id);
    if (!before) throw notFound('Record not found');
    if (action === 'update') cleaned = clean(key, values, { partial: true });
  }
  const payload = { values: cleaned, partner };
  if (req.staff.role === 'superadmin') {
    const tid = tx(() => { const t = applyChange(key, action, id, cleaned || {}); if (partner) linkPartner(rs.partner, t, partner); audit(actorOf(req.staff), `direct_${action}`, key, t, { values: cleaned, before }); return t; });
    return res.json({ applied: true, id: tid });
  }
  const info = q.run('INSERT INTO change_requests(staff_id,staff_name,resource,action,target_id,payload,before,created_at) VALUES(?,?,?,?,?,?,?,?)',
    req.staff.id, req.staff.name || req.staff.email, key, action, id != null ? String(id) : null, JSON.stringify(payload), JSON.stringify(before), Date.now());
  audit(actorOf(req.staff), 'submit', key, id, { requestId: Number(info.lastInsertRowid), action });
  res.json({ applied: false, requestId: Number(info.lastInsertRowid), status: 'pending' });
}));

function linkPartner(kind, targetId, partner) {
  const u = q.get('SELECT id FROM users WHERE mobile=?', partner.mobile);
  if (u) q.run("UPDATE users SET role='partner', partner_kind=?, partner_id=? WHERE id=?", kind, targetId, u.id);
  else q.run("INSERT INTO users(mobile,name,password_hash,role,partner_kind,partner_id,created_at) VALUES(?,?,?,?,?,?,?)", partner.mobile, 'Partner', partner.hash, 'partner', kind, targetId, Date.now());
}

function crOut(c) {
  const payload = jparse(c.payload, {}), before = jparse(c.before, null);
  const rs = RESOURCES[c.resource];
  const current = c.action !== 'create' && c.target_id != null ? getRow(c.resource, c.target_id) : null;
  const diff = c.action === 'delete' || c.action === 'restore' ? [] : diffFor(c.resource, c.action, before, payload.values);
  const stale = c.status === 'pending' && c.action === 'update' && current && before && diff.some((d) => JSON.stringify(current[d.key]) !== JSON.stringify(before[d.key]));
  const name = before?.name || before?.title || before?.label || payload.values?.name || payload.values?.title || payload.values?.sku || payload.values?.prefix || c.target_id || '';
  return { id: c.id, staffId: c.staff_id, staffName: c.staff_name, resource: c.resource, resourceLabel: rs?.label, action: c.action, targetId: c.target_id, targetName: String(name), diff, partnerLogin: payload.partner ? payload.partner.mobile : null, status: c.status, note: c.note, decidedBy: c.decided_by, decidedAt: c.decided_at, createdAt: c.created_at, stale: !!stale };
}
r.get('/requests', (req, res) => {
  const status = ['pending', 'approved', 'rejected', 'cancelled'].includes(req.query.status) ? req.query.status : null;
  const where = [], args = [];
  if (req.staff.role !== 'superadmin') { where.push('staff_id=?'); args.push(req.staff.id); }
  if (status) { where.push('status=?'); args.push(status); }
  const rows = q.all(`SELECT * FROM change_requests ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 200`, ...args);
  res.json({ items: rows.map(crOut) });
});
r.post('/requests/:id/cancel', (req, res) => {
  const c = q.get('SELECT * FROM change_requests WHERE id=?', Number(req.params.id));
  if (!c || c.staff_id !== req.staff.id) throw notFound();
  if (c.status !== 'pending') throw conflict('Already decided');
  q.run("UPDATE change_requests SET status='cancelled', decided_at=? WHERE id=?", Date.now(), c.id);
  audit(actorOf(req.staff), 'cancel_request', c.resource, c.target_id, { requestId: c.id });
  res.json({ ok: true });
});

r.post('/requests/:id/approve', superOnly, wrap(async (req, res) => {
  const c = q.get('SELECT * FROM change_requests WHERE id=?', Number(req.params.id));
  if (!c) throw notFound();
  if (c.status !== 'pending') throw conflict('Already decided');
  const payload = jparse(c.payload, {});
  const rs = RESOURCES[c.resource];
  tx(() => {
    const cleaned = c.action === 'create' ? clean(c.resource, payload.values, { creating: true }) : c.action === 'update' ? clean(c.resource, payload.values, { partial: true }) : {};
    const tid = applyChange(c.resource, c.action, c.target_id, cleaned);
    if (payload.partner) linkPartner(rs.partner, tid, payload.partner);
    q.run("UPDATE change_requests SET status='approved', note=?, decided_by=?, decided_at=?, target_id=? WHERE id=?", str(req.body.note, 300) || null, req.staff.name || req.staff.email, Date.now(), String(tid), c.id);
    audit(actorOf(req.staff), 'approve', c.resource, tid, { requestId: c.id, by: c.staff_name, action: c.action });
  });
  res.json({ ok: true });
}));
r.post('/requests/:id/reject', superOnly, (req, res) => {
  const c = q.get('SELECT * FROM change_requests WHERE id=?', Number(req.params.id));
  if (!c) throw notFound();
  if (c.status !== 'pending') throw conflict('Already decided');
  const note = str(req.body.note, 300);
  if (!note) throw bad('Please give a reason so the employee can fix it');
  q.run("UPDATE change_requests SET status='rejected', note=?, decided_by=?, decided_at=? WHERE id=?", note, req.staff.name || req.staff.email, Date.now(), c.id);
  audit(actorOf(req.staff), 'reject', c.resource, c.target_id, { requestId: c.id, by: c.staff_name, note });
  res.json({ ok: true });
});

// ---------- operations (immediate, always logged) ----------
const FLOW = ['placed', 'packed', 'shipped', 'delivered'];
r.get('/orders', (_req, res) => res.json({ items: q.all("SELECT * FROM orders WHERE status NOT IN ('pending_payment','cancelled') ORDER BY id DESC LIMIT 200").map(orderOut) }));
r.post('/orders/:id/status', (req, res) => {
  const o = q.get('SELECT * FROM orders WHERE id=?', Number(req.params.id));
  const next = req.body.status;
  if (!o) throw notFound();
  if (!FLOW.includes(next) || FLOW.indexOf(next) !== FLOW.indexOf(o.status) + 1) throw bad(`Order is ${o.status}; next step must follow the flow`);
  const tl = jparse(o.timeline, []);
  tl.push({ status: next, at: Date.now(), by: req.staff.name || req.staff.email });
  q.run('UPDATE orders SET status=?, timeline=? WHERE id=?', next, JSON.stringify(tl), o.id);
  notify(o.user_id, `Order ${next}`, `Your order ${o.order_no} is ${next}.`, '#/orders');
  audit(actorOf(req.staff), 'order_status', 'orders', o.id, { orderNo: o.order_no, from: o.status, to: next });
  res.json({ ok: true });
});
r.get('/bookings', (_req, res) => {
  const rows = q.all("SELECT b.*, u.mobile cm, u.name cn FROM bookings b JOIN users u ON u.id=b.user_id WHERE b.status NOT IN ('pending_payment','cancelled') ORDER BY b.slot_start DESC LIMIT 200");
  res.json({ items: rows.map((b) => ({ ...bookingOut(b), customer: { name: b.cn, mobile: b.cm } })) });
});
r.get('/leads', (_req, res) => res.json({ items: q.all('SELECT * FROM leads ORDER BY id DESC LIMIT 200') }));
r.post('/leads/:id/status', (req, res) => {
  if (!['new', 'contacted', 'onboarded', 'rejected'].includes(req.body.status)) throw bad('Invalid status');
  q.run('UPDATE leads SET status=? WHERE id=?', req.body.status, Number(req.params.id));
  audit(actorOf(req.staff), 'lead_status', 'leads', req.params.id, { status: req.body.status });
  res.json({ ok: true });
});
r.get('/stats', (req, res) => {
  const c = (sql, ...a) => q.get(sql, ...a).c;
  res.json({
    customers: c("SELECT COUNT(*) c FROM users WHERE role='customer'"), analyses: c('SELECT COUNT(*) c FROM analyses'),
    ordersOpen: c("SELECT COUNT(*) c FROM orders WHERE status IN ('placed','packed','shipped')"), bookingsUpcoming: c("SELECT COUNT(*) c FROM bookings WHERE status IN ('confirmed','pending_acceptance')"),
    revenue: q.get("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='captured'").s, newLeads: c("SELECT COUNT(*) c FROM leads WHERE status='new'"),
    pendingRequests: c("SELECT COUNT(*) c FROM change_requests WHERE status='pending'"), myPending: c("SELECT COUNT(*) c FROM change_requests WHERE status='pending' AND staff_id=?", req.staff.id),
  });
});

// ---------- super admin ----------
r.get('/audit', superOnly, (req, res) => {
  const where = [], args = [];
  if (req.query.actor) { where.push('actor_id=?'); args.push(Number(req.query.actor)); }
  const rows = q.all(`SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`, ...args);
  res.json({ items: rows.map((a) => ({ ...a, detail: jparse(a.detail, null) })) });
});
r.get('/staff-users', superOnly, (_req, res) => res.json({ items: q.all('SELECT id,email,name,role,active,created_at,last_login FROM staff ORDER BY id') }));
r.post('/staff-users', superOnly, wrap(async (req, res) => {
  const email = str(req.body.email, 120).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('Enter a valid email');
  if (String(req.body.password || '').length < 10) throw bad('Password must be at least 10 characters');
  if (q.get('SELECT 1 x FROM staff WHERE email=?', email)) throw bad('That email already exists');
  const info = q.run("INSERT INTO staff(email,name,password_hash,role,created_at) VALUES(?,?,?,'employee',?)", email, str(req.body.name, 60) || null, await bcrypt.hash(req.body.password, 11), Date.now());
  audit(actorOf(req.staff), 'staff_create', 'staff', Number(info.lastInsertRowid), { email });
  res.json({ ok: true });
}));
r.put('/staff-users/:id', superOnly, wrap(async (req, res) => {
  const s = q.get('SELECT * FROM staff WHERE id=?', Number(req.params.id));
  if (!s || s.role !== 'employee') throw notFound('Employee not found');
  if (req.body.active !== undefined) { q.run('UPDATE staff SET active=? WHERE id=?', req.body.active ? 1 : 0, s.id); audit(actorOf(req.staff), req.body.active ? 'staff_enable' : 'staff_disable', 'staff', s.id, { email: s.email }); }
  if (req.body.password) {
    if (String(req.body.password).length < 10) throw bad('Password must be at least 10 characters');
    q.run('UPDATE staff SET password_hash=? WHERE id=?', await bcrypt.hash(req.body.password, 11), s.id);
    audit(actorOf(req.staff), 'staff_password_reset', 'staff', s.id, { email: s.email });
  }
  res.json({ ok: true });
}));

export default r;
