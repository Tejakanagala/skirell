import { Router } from 'express';
import { q, tx } from '../db.js';
import { cancelOrder } from '../sweeper.js';
import { getSetting } from '../settings.js';
import { bad, notFound, conflict, jparse, isPin, str, ref } from '../util.js';

const r = Router();
const prod = (p) => ({ id: p.id, brand: p.brand, name: p.name, category: p.category, price: p.price, mrp: p.mrp, stock: p.stock, size: p.size, hue: p.hue, description: p.description, tags: jparse(p.tags, []), ingredients: p.ingredients });
const offerFor = (p, offers) => offers.filter((o) => (!o.category || o.category === p.category) && (!o.brand || o.brand === p.brand)).sort((a, b) => b.percent - a.percent)[0] || null;

export function activeAds(placement) {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  return q.all('SELECT id,title,subtitle,link,hue FROM ads WHERE active=1 AND placement=? AND (starts_at IS NULL OR starts_at=\'\' OR starts_at<=?) AND (ends_at IS NULL OR ends_at=\'\' OR ends_at>=?)', placement, today, today);
}

export function isServiceable(pin) {
  return isPin(pin) && !!q.get('SELECT 1 x FROM serviceable WHERE prefix=?', String(pin).slice(0, 3));
}

export function quote(items, pin) {
  if (!Array.isArray(items) || !items.length || items.length > 30) throw bad('Your cart is empty');
  const offers = q.all('SELECT * FROM offers WHERE active=1');
  const lines = [], issues = [];
  let subtotal = 0, discount = 0;
  const seen = new Set();
  for (const it of items) {
    const id = Number(it.id), qty = Math.floor(Number(it.qty));
    if (!(qty >= 1 && qty <= 10) || seen.has(id)) throw bad('Invalid cart');
    seen.add(id);
    const p = q.get('SELECT * FROM products WHERE id=? AND active=1', id);
    if (!p) throw bad('A product in your cart no longer exists');
    if (p.stock < qty) issues.push({ id, name: p.name, stock: p.stock });
    const o = offerFor(p, offers);
    const lineTotal = p.price * qty, d = o ? Math.round((lineTotal * o.percent) / 100) : 0;
    subtotal += lineTotal; discount += d;
    lines.push({ id, name: p.name, brand: p.brand, qty, price: p.price, lineTotal, discount: d, offer: o ? o.title : null });
  }
  const after = subtotal - discount;
  const FREE_DELIVERY_ABOVE = getSetting('free_delivery_above');
  const deliveryFee = after >= FREE_DELIVERY_ABOVE ? 0 : getSetting('delivery_fee');
  return { lines, subtotal, discount, deliveryFee, total: after + deliveryFee, deliverable: pin ? isServiceable(pin) : null, issues, freeDeliveryAbove: FREE_DELIVERY_ABOVE };
}

r.get('/home', (_req, res) => {
  res.json({
    offers: q.all('SELECT * FROM offers WHERE active=1'),
    sponsored: q.all('SELECT * FROM brands WHERE sponsored=1 AND active=1'),
    ads: activeAds('shop'),
    brands: q.all('SELECT name FROM brands WHERE active=1').map((b) => b.name),
    categories: q.all('SELECT DISTINCT category c FROM products WHERE active=1').map((x) => x.c),
  });
});

r.get('/products', (req, res) => {
  const where = ['active=1'], args = [];
  if (req.query.q) { where.push('(name LIKE ? OR brand LIKE ? OR category LIKE ? OR tags LIKE ?)'); const s = `%${str(req.query.q, 40)}%`; args.push(s, s, s, s); }
  if (req.query.category) { where.push('category=?'); args.push(str(req.query.category, 30)); }
  if (req.query.brand) { where.push('brand=?'); args.push(str(req.query.brand, 40)); }
  if (req.query.offer) {
    const o = q.get('SELECT * FROM offers WHERE id=? AND active=1', Number(req.query.offer));
    if (!o) return res.json({ items: [] });
    if (o.category) { where.push('category=?'); args.push(o.category); }
    if (o.brand) { where.push('brand=?'); args.push(o.brand); }
  }
  const offers = q.all('SELECT * FROM offers WHERE active=1');
  const items = q.all(`SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY stock>0 DESC, id LIMIT 60`, ...args).map((p) => ({ ...prod(p), offer: offerFor(p, offers) }));
  res.json({ items });
});
r.get('/products/:id', (req, res) => {
  const p = q.get('SELECT * FROM products WHERE id=? AND active=1', Number(req.params.id));
  if (!p) throw notFound();
  res.json({ product: { ...prod(p), offer: offerFor(p, q.all('SELECT * FROM offers WHERE active=1')) } });
});
r.get('/serviceable', (req, res) => {
  if (!isPin(String(req.query.pin))) throw bad('Enter a valid 6-digit PIN code');
  res.json({ deliverable: isServiceable(String(req.query.pin)) });
});
r.post('/quote', (req, res) => res.json(quote(req.body.items, req.body.pin)));

function cleanAddress(a) {
  const x = { name: str(a?.name, 80), phone: str(a?.phone, 15).replace(/\D/g, ''), line1: str(a?.line1, 200), city: str(a?.city, 60), pin: str(a?.pin, 6) };
  if (!x.name || !x.line1 || !x.city) throw bad('Please complete your delivery address');
  if (!/^[6-9]\d{9}$/.test(x.phone.slice(-10))) throw bad('Enter a valid phone number');
  if (!isPin(x.pin)) throw bad('Enter a valid 6-digit PIN code');
  return x;
}

export const orderRouter = Router();
orderRouter.post('/', (req, res) => {
  const addr = cleanAddress(req.body.address);
  const qt = quote(req.body.items, addr.pin);
  if (!qt.deliverable) throw bad('Delivery is not available for this PIN code. Please change the delivery address.');
  if (qt.issues.length) throw conflict(`Out of stock: ${qt.issues.map((i) => i.name).join(', ')}`);
  const order = tx(() => {
    for (const l of qt.lines) {
      const ch = q.run('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?', l.qty, l.id, l.qty).changes;
      if (ch !== 1) throw conflict(`${l.name} just went out of stock`);
    }
    const no = ref('SKO');
    const info = q.run("INSERT INTO orders(order_no,user_id,items,address,pin,subtotal,discount,delivery_fee,total,status,timeline,created_at) VALUES(?,?,?,?,?,?,?,?,?,'pending_payment',?,?)",
      no, req.user.id, JSON.stringify(qt.lines), JSON.stringify(addr), addr.pin, qt.subtotal, qt.discount, qt.deliveryFee, qt.total, JSON.stringify([{ status: 'created', at: Date.now() }]), Date.now());
    return q.get('SELECT * FROM orders WHERE id=?', Number(info.lastInsertRowid));
  });
  res.json({ kind: 'order', refId: order.id, orderNo: order.order_no, amount: order.total });
});

const orderOut = (o) => ({ id: o.id, orderNo: o.order_no, items: jparse(o.items, []), address: jparse(o.address, {}), subtotal: o.subtotal, discount: o.discount, deliveryFee: o.delivery_fee, total: o.total, status: o.status, timeline: jparse(o.timeline, []), createdAt: o.created_at });
orderRouter.get('/', (req, res) => res.json({ items: q.all('SELECT * FROM orders WHERE user_id=? AND status!=\'cancelled\' ORDER BY id DESC LIMIT 50', req.user.id).map(orderOut) }));
orderRouter.get('/:id', (req, res) => {
  const o = q.get('SELECT * FROM orders WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!o) throw notFound();
  res.json({ order: orderOut(o) });
});
orderRouter.post('/:id/cancel', (req, res) => {
  const o = q.get('SELECT * FROM orders WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!o) throw notFound();
  if (o.status !== 'pending_payment') throw conflict('Only unpaid orders can be cancelled here');
  cancelOrder(o);
  res.json({ ok: true });
});
export { orderOut };
export default r;
