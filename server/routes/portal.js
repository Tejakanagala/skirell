import { Router } from 'express';
import { q } from '../db.js';
import { acceptPmu, releaseBooking } from '../payments.js';
import { requireRole } from '../auth.js';
import { orderOut } from './shop.js';
import { notify } from '../notify.js';
import { wrap, notFound, conflict, bad, jparse } from '../util.js';

export const portal = Router();
const KIND = { clinic: 'clinic', artist: 'pmu', doctor: 'consult' };

function mine(user) {
  if (user.role === 'admin') return { all: true };
  if (user.role === 'partner' && KIND[user.partner_kind]) return { kind: KIND[user.partner_kind], id: user.partner_id };
  return null;
}
function load(req) {
  const scope = mine(req.user);
  if (!scope) throw notFound('Partner access required');
  const b = q.get('SELECT * FROM bookings WHERE id=?', Number(req.params.id));
  if (!b || (!scope.all && (b.kind !== scope.kind || b.target_id !== scope.id))) throw notFound();
  return b;
}
const row = (b) => {
  const u = q.get('SELECT name, mobile FROM users WHERE id=?', b.user_id);
  return { id: b.id, ref: b.ref, kind: b.kind, title: b.title, slot: b.slot_start, reason: b.reason, amount: b.amount, status: b.status, expiresAt: b.expires_at, customer: { name: u?.name, mobile: u?.mobile } };
};

portal.get('/bookings', (req, res) => {
  const scope = mine(req.user);
  if (!scope) return res.json({ partner: false, items: [] });
  const items = scope.all
    ? q.all("SELECT * FROM bookings WHERE status NOT IN ('pending_payment','cancelled') ORDER BY slot_start DESC LIMIT 200")
    : q.all("SELECT * FROM bookings WHERE kind=? AND target_id=? AND status NOT IN ('pending_payment','cancelled') ORDER BY slot_start DESC LIMIT 200", scope.kind, scope.id);
  res.json({ partner: true, role: req.user.role, kind: scope.kind || 'all', items: items.map(row) });
});
portal.post('/bookings/:id/accept', wrap(async (req, res) => {
  const b = load(req);
  if (b.kind !== 'pmu') throw bad('Only PMU requests need acceptance');
  res.json(await acceptPmu(b.id));
}));
portal.post('/bookings/:id/decline', wrap(async (req, res) => {
  const b = load(req);
  if (b.kind !== 'pmu' || b.status !== 'pending_acceptance') throw conflict('Nothing to decline');
  releaseBooking(b, 'declined', 'The artist is unavailable.');
  res.json({ ok: true });
}));
portal.post('/bookings/:id/complete', wrap(async (req, res) => {
  const b = load(req);
  if (b.status !== 'confirmed') throw conflict('Only confirmed bookings can be completed');
  q.run("UPDATE bookings SET status='completed', updated_at=? WHERE id=?", Date.now(), b.id);
  res.json({ ok: true });
}));

// ---- admin: order fulfilment ----
export const admin = Router();
admin.use(requireRole('admin'));
admin.get('/orders', (_req, res) => res.json({ items: q.all("SELECT * FROM orders WHERE status NOT IN ('pending_payment','cancelled') ORDER BY id DESC LIMIT 100").map(orderOut) }));
admin.post('/orders/:id/status', (req, res) => {
  const o = q.get('SELECT * FROM orders WHERE id=?', Number(req.params.id));
  const next = req.body.status;
  const flow = ['placed', 'packed', 'shipped', 'delivered'];
  if (!o) throw notFound();
  if (!flow.includes(next) || flow.indexOf(next) !== flow.indexOf(o.status) + 1) throw bad(`Order is ${o.status}; next step must follow the flow`);
  const tl = jparse(o.timeline, []);
  tl.push({ status: next, at: Date.now() });
  q.run('UPDATE orders SET status=?, timeline=? WHERE id=?', next, JSON.stringify(tl), o.id);
  notify(o.user_id, `Order ${next}`, `Your order ${o.order_no} is ${next}.`, '#/orders');
  res.json({ ok: true });
});
