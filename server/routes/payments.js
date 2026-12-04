import { Router } from 'express';
import { q } from '../db.js';
import { createPaymentOrder, verifyPayment } from '../payments.js';
import { gatewayMode, isTestKey } from '../razorpay.js';
import { wrap, bad } from '../util.js';

const r = Router();
r.get('/config', (_req, res) => res.json({ gateway: gatewayMode(), testMode: gatewayMode() === 'mock' || isTestKey() }));

r.post('/order', wrap(async (req, res) => {
  const { kind, refId } = req.body || {};
  if (!['package', 'analysis', 'order', 'booking'].includes(kind) || !Number.isInteger(refId)) throw bad('Invalid request');
  res.json(await createPaymentOrder(req.user, kind, refId));
}));

r.post('/verify', wrap(async (req, res) => res.json(await verifyPayment(req.user, req.body || {}))));

// client reports a failed/dismissed attempt (informational; webhook is authoritative)
r.post('/failed', (req, res) => {
  const id = String(req.body?.orderId || '');
  q.run("UPDATE payments SET status='failed', updated_at=? WHERE rzp_order_id=? AND user_id=? AND status='created'", Date.now(), id, req.user.id);
  res.json({ ok: true });
});
export default r;
