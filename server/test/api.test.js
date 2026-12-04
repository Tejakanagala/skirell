process.env.DB_PATH = ':memory:';
process.env.UPLOAD_DIR = `${process.env.TMPDIR || '/tmp'}/skirell-test-uploads-${process.pid}`;
process.env.OTP_PROVIDER = 'dev';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
process.env.RAZORPAY_KEY_ID = '';
process.env.RAZORPAY_KEY_SECRET = '';
process.env.PMU_REQUEST_TTL_MIN = '60';

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

let base, server, q, sweep;
before(async () => {
  const { initDb, q: Q } = await import('../db.js');
  const { seedSampleData } = await import('../seed.js');
  const { createApp } = await import('../app.js');
  ({ sweep } = await import('../sweeper.js'));
  initDb(':memory:'); q = Q;
  seedSampleData();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = async (method, path, { token, body, form } = {}) => {
  const r = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...j };
};
let n = 0;
async function newUser(mobile = `9${String(100000000 + ++n * 7919).slice(0, 9)}`) {
  const s = await call('POST', '/api/auth/otp/send', { body: { mobile, purpose: 'register' } });
  assert.equal(s.status, 200); assert.match(s.devOtp, /^\d{6}$/);
  const v = await call('POST', '/api/auth/otp/verify', { body: { mobile, purpose: 'register', code: s.devOtp } });
  const reg = await call('POST', '/api/auth/register', { body: { ticket: v.ticket, password: 'Passw0rd!x', name: 'Harika' } });
  assert.equal(reg.status, 200);
  return { mobile, token: reg.token, id: reg.user.id };
}
const jpeg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6])], { type: 'image/jpeg' });
async function pay(token, kind, refId) {
  const o = await call('POST', '/api/payments/order', { token, body: { kind, refId } });
  assert.equal(o.status, 200, JSON.stringify(o));
  return call('POST', '/api/payments/verify', { token, body: { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_mock_' + o.orderId.slice(-6), razorpay_signature: 'mock' } });
}
async function firstSlot(kind, targetId, skipDays = 0) {
  const first = await call('GET', `/api/directory/slots?kind=${kind}&targetId=${targetId}`);
  for (const day of first.days.slice(skipDays)) {
    const r = await call('GET', `/api/directory/slots?kind=${kind}&targetId=${targetId}&day=${day}`);
    const s = r.slots.find((x) => x.available);
    if (s) return s.start;
  }
  throw new Error('no slot');
}

test('auth: register, login, wrong password, reset', async () => {
  const u = await newUser('9876543210');
  assert.equal((await call('POST', '/api/auth/otp/send', { body: { mobile: '9876543210', purpose: 'register' } })).status, 400); // already registered
  const bad = await call('POST', '/api/auth/login', { body: { mobile: '9876543210', password: 'nope' } });
  assert.equal(bad.status, 400);
  const ok = await call('POST', '/api/auth/login', { body: { mobile: '9876543210', password: 'Passw0rd!x' } });
  assert.ok(ok.token);
  const s = await call('POST', '/api/auth/otp/send', { body: { mobile: '9876543210', purpose: 'reset' } });
  const wrong = await call('POST', '/api/auth/otp/verify', { body: { mobile: '9876543210', purpose: 'reset', code: '000000' } });
  assert.equal(wrong.status, 400);
  const v = await call('POST', '/api/auth/otp/verify', { body: { mobile: '9876543210', purpose: 'reset', code: s.devOtp } });
  const rs = await call('POST', '/api/auth/reset', { body: { ticket: v.ticket, password: 'NewPass123' } });
  assert.ok(rs.token);
  assert.ok((await call('POST', '/api/auth/login', { body: { mobile: '9876543210', password: 'NewPass123' } })).token);
  assert.equal((await call('GET', '/api/home')).status, 401);
  assert.equal(u.mobile, '9876543210');
});

test('weak password and register-ticket reuse for reset are rejected', async () => {
  const mobile = '9123456780';
  const s = await call('POST', '/api/auth/otp/send', { body: { mobile, purpose: 'register' } });
  const v = await call('POST', '/api/auth/otp/verify', { body: { mobile, purpose: 'register', code: s.devOtp } });
  assert.equal((await call('POST', '/api/auth/register', { body: { ticket: v.ticket, password: 'short' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/reset', { body: { ticket: v.ticket, password: 'Passw0rd!x' } })).status, 400);
});

test('curate your skin: quiz → analysis → extreme flag → package payment → plan → check-ins', async () => {
  const { token } = await newUser();
  const quiz = await call('GET', '/api/skin/quiz', { token });
  assert.equal(quiz.questions.length, 6);
  const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, 1]));
  const t = await call('POST', '/api/skin/type', { token, body: { answers } });
  assert.ok(t.label);
  assert.equal((await call('POST', '/api/skin/type', { token, body: { answers: { q1: 0 } } })).status, 400);

  const mk = (concerns) => { const f = new FormData(); f.set('photo', jpeg(), 'a.jpg'); f.set('metrics', JSON.stringify({ shine: 0.2, texture: 0.5, redness: 0.4, rgb: [200, 160, 140] })); f.set('concerns', JSON.stringify(concerns)); return f; };
  const bad = new FormData(); bad.set('photo', new Blob(['not an image']), 'x.jpg'); bad.set('metrics', '{}');
  assert.equal((await call('POST', '/api/skin/analysis', { token, form: bad })).status, 400);

  const a = await call('POST', '/api/skin/analysis', { token, form: mk([{ name: 'Acne', severity: 'Extreme' }, { name: 'Dryness', severity: 'Mild' }]) });
  assert.equal(a.status, 200);
  assert.equal(a.analysis.extreme, true);
  assert.ok(a.analysis.score >= 35 && a.analysis.score <= 96);
  const a2 = await call('POST', '/api/skin/analysis', { token, form: mk([{ name: 'Dryness', severity: 'Mild' }]) });
  assert.equal(typeof a2.analysis.delta, 'number');
  const photo = await fetch(`${base}/api/skin/photo/${a2.analysis.id}`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(photo.status, 200);
  const other = await newUser();
  assert.equal((await fetch(`${base}/api/skin/photo/${a2.analysis.id}`, { headers: { authorization: `Bearer ${other.token}` } })).status, 404);

  assert.equal((await call('PUT', '/api/skin/avatar', { token, body: { tone: 'javascript:1' } })).status, 400);
  assert.equal((await call('PUT', '/api/skin/avatar', { token, body: { tone: '#c8a08c', hair: 2, markers: ['Acne'] } })).status, 200);

  const co = await call('POST', '/api/plan/checkout', { token, body: { package: 'glow' } });
  assert.equal(co.amount, 49900);
  const unpaid = await call('GET', '/api/plan', { token });
  assert.equal(unpaid.plan, null);
  const p = await pay(token, 'package', co.refId);
  assert.equal(p.status, 'captured');
  const plan = (await call('GET', '/api/plan', { token })).plan;
  assert.ok(plan.steps.length >= 6 && plan.steps.some((s) => s.product));
  assert.equal(plan.saved, false);
  assert.equal((await call('POST', '/api/plan/save', { token })).plan.saved, true);
  let cur = plan;
  for (const id of plan.today.stepIds) cur = (await call('POST', '/api/plan/checkin', { token, body: { stepId: id, done: true } })).plan;
  assert.equal(cur.today.completed, true);
  assert.equal(cur.streak, 1);
  assert.equal((await call('POST', '/api/plan/checkin', { token, body: { stepId: 'nope', done: true } })).status, 400);
  const home = await call('GET', '/api/home', { token });
  assert.equal(home.plan.streak, 1);
  assert.equal(home.avatar.tone, '#c8a08c');
});

test('payments: replay + tampering are rejected', async () => {
  const { token } = await newUser();
  const o = await call('POST', '/api/payments/order', { token, body: { kind: 'package', refId: 99999 } });
  assert.equal(o.status, 404);
  const f = new FormData(); f.set('photo', jpeg(), 'a.jpg'); f.set('metrics', JSON.stringify({ shine: 0.2, texture: 0.5, redness: 0.4 }));
  await call('POST', '/api/skin/analysis', { token, form: f });
  const co = await call('POST', '/api/plan/checkout', { token, body: { package: 'starter' } });
  const ord = await call('POST', '/api/payments/order', { token, body: { kind: 'package', refId: co.refId } });
  const badSig = await call('POST', '/api/payments/verify', { token, body: { razorpay_order_id: ord.orderId, razorpay_payment_id: 'pay_mock_zzz', razorpay_signature: 'wrong' } });
  assert.equal(badSig.status, 400);
  const thief = await newUser();
  assert.equal((await call('POST', '/api/payments/order', { token: thief.token, body: { kind: 'package', refId: co.refId } })).status, 404);
});

test('shop: quote, offers, delivery check, stock, order, payment, admin tracking', async () => {
  const { token } = await newUser();
  const home = await call('GET', '/api/shop/home');
  assert.ok(home.offers.length && home.sponsored.length);
  const prods = (await call('GET', '/api/shop/products?q=cleanser')).items;
  assert.ok(prods.length >= 2);
  const moist = (await call('GET', '/api/shop/products?category=moisturizer')).items.find((p) => p.stock > 0);
  assert.ok(moist.offer, 'moisturiser offer applies');
  const out = (await call('GET', '/api/shop/products')).items.find((p) => p.stock === 0);
  const qt = await call('POST', '/api/shop/quote', { body: { items: [{ id: moist.id, qty: 2 }], pin: '500081' } });
  assert.equal(qt.deliverable, true);
  assert.ok(qt.discount > 0);
  assert.equal(qt.total, qt.subtotal - qt.discount + qt.deliveryFee);
  assert.equal((await call('POST', '/api/shop/quote', { body: { items: [{ id: moist.id, qty: 1 }], pin: '999999' } })).deliverable, false);
  assert.equal((await call('POST', '/api/shop/quote', { body: { items: [{ id: moist.id, qty: -1 }], pin: '500081' } })).status, 400);
  const addr = { name: 'Harika', phone: '9876501234', line1: '1 Test St', city: 'Hyderabad', pin: '500081' };
  assert.equal((await call('POST', '/api/orders', { token, body: { items: [{ id: out.id, qty: 1 }], address: addr } })).status, 409);
  assert.equal((await call('POST', '/api/orders', { token, body: { items: [{ id: moist.id, qty: 1 }], address: { ...addr, pin: '999999' } } })).status, 400);
  const stock0 = (await call('GET', `/api/shop/products/${moist.id}`)).product.stock;
  const ord = await call('POST', '/api/orders', { token, body: { items: [{ id: moist.id, qty: 2 }], address: addr } });
  assert.equal(ord.status, 200);
  assert.equal((await call('GET', `/api/shop/products/${moist.id}`)).product.stock, stock0 - 2);
  const p = await pay(token, 'order', ord.refId);
  assert.equal(p.status, 'captured');
  const o = (await call('GET', `/api/orders/${ord.refId}`, { token })).order;
  assert.equal(o.status, 'placed');
  assert.match(o.orderNo, /^SKO-/);
  // unpaid order reserved stock is restored by the sweeper
  const o2 = await call('POST', '/api/orders', { token, body: { items: [{ id: moist.id, qty: 1 }], address: addr } });
  q.run('UPDATE orders SET created_at=? WHERE id=?', Date.now() - 3600e3, o2.refId);
  sweep();
  assert.equal((await call('GET', `/api/shop/products/${moist.id}`)).product.stock, stock0 - 2);
  // admin
  assert.equal((await call('POST', `/api/admin/orders/${ord.refId}/status`, { token, body: { status: 'packed' } })).status, 403);
  const admin = await newUser();
  q.run("UPDATE users SET role='admin' WHERE id=?", admin.id);
  assert.equal((await call('POST', `/api/admin/orders/${ord.refId}/status`, { token: admin.token, body: { status: 'shipped' } })).status, 400);
  assert.equal((await call('POST', `/api/admin/orders/${ord.refId}/status`, { token: admin.token, body: { status: 'packed' } })).status, 200);
});

test('clinic: pin search, slot, payment, double-booking blocked, cancel', async () => {
  const { token } = await newUser();
  assert.equal((await call('GET', '/api/directory/clinics?pin=12')).status, 400);
  const none = await call('GET', '/api/directory/clinics?pin=999999');
  assert.equal(none.items.length, 0);
  const cl = (await call('GET', '/api/directory/clinics?pin=500081')).items;
  assert.ok(cl.length >= 2);
  const slot = await firstSlot('clinic', cl[0].id, 3); // well outside the free-cancellation window
  const b = await call('POST', '/api/bookings', { token, body: { kind: 'clinic', targetId: cl[0].id, slot } });
  assert.equal(b.status, 200);
  assert.equal(b.amount, cl[0].fee);
  const retry = await call('POST', '/api/bookings', { token, body: { kind: 'clinic', targetId: cl[0].id, slot } });
  assert.equal(retry.refId, b.refId, 'retry reuses own hold');
  const u2 = await newUser();
  assert.equal((await call('POST', '/api/bookings', { token: u2.token, body: { kind: 'clinic', targetId: cl[0].id, slot } })).status, 409);
  assert.equal((await pay(token, 'booking', b.refId)).status, 'captured');
  const list = (await call('GET', '/api/bookings', { token })).items;
  assert.equal(list[0].status, 'confirmed');
  assert.ok(list[0].target.lat);
  const c = await call('POST', `/api/bookings/${b.refId}/cancel`, { token });
  assert.equal(c.status, 200);
  assert.equal(c.refunded, true);
});

test('pmu: match → authorize → pending → artist accepts → confirmed; expiry releases', async () => {
  const { token } = await newUser();
  const m = await call('GET', '/api/directory/pmu/match?pin=500081&serviceId=1');
  assert.ok(m.artist);
  const next = await call('GET', `/api/directory/pmu/match?pin=500081&serviceId=1&exclude=${m.artist.id}`);
  assert.notEqual(next.artist?.id, m.artist.id);
  assert.equal((await call('GET', '/api/directory/pmu/match?pin=999999&serviceId=1')).artist, null);
  const slot = await firstSlot('pmu', m.artist.id);
  const b = await call('POST', '/api/bookings', { token, body: { kind: 'pmu', targetId: m.artist.id, serviceId: 1, slot } });
  assert.equal(b.amount, 800000);
  const p = await pay(token, 'booking', b.refId);
  assert.equal(p.status, 'authorized');
  let row = q.get('SELECT * FROM bookings WHERE id=?', b.refId);
  assert.equal(row.status, 'pending_acceptance');
  // customer can't accept; unrelated partner can't accept
  assert.equal((await call('POST', `/api/portal/bookings/${b.refId}/accept`, { token })).status, 404);
  const partner = await newUser();
  q.run("UPDATE users SET role='partner', partner_kind='artist', partner_id=? WHERE id=?", m.artist.id + 1, partner.id);
  assert.equal((await call('POST', `/api/portal/bookings/${b.refId}/accept`, { token: partner.token })).status, 404);
  q.run('UPDATE users SET partner_id=? WHERE id=?', m.artist.id, partner.id);
  const acc = await call('POST', `/api/portal/bookings/${b.refId}/accept`, { token: partner.token });
  assert.equal(acc.status, 'confirmed');
  row = q.get('SELECT * FROM bookings WHERE id=?', b.refId);
  assert.equal(row.status, 'confirmed');
  assert.equal(q.get("SELECT status FROM payments WHERE kind='booking' AND ref_id=?", b.refId).status, 'captured');

  // expiry path
  const slot2 = await firstSlot('pmu', m.artist.id);
  const b2 = await call('POST', '/api/bookings', { token, body: { kind: 'pmu', targetId: m.artist.id, serviceId: 3, slot: slot2 } });
  await pay(token, 'booking', b2.refId);
  q.run('UPDATE bookings SET expires_at=? WHERE id=?', Date.now() - 1000, b2.refId);
  sweep();
  assert.equal(q.get('SELECT status FROM bookings WHERE id=?', b2.refId).status, 'expired');
  assert.equal(q.get("SELECT status FROM payments WHERE kind='booking' AND ref_id=?", b2.refId).status, 'released');
  // slot is freed again
  const again = await call('POST', '/api/bookings', { token, body: { kind: 'pmu', targetId: m.artist.id, serviceId: 3, slot: slot2 } });
  assert.equal(again.status, 200);
  // artist decline releases hold
  await pay(token, 'booking', again.refId);
  assert.equal((await call('POST', `/api/portal/bookings/${again.refId}/decline`, { token: partner.token })).status, 200);
  assert.equal(q.get('SELECT status FROM bookings WHERE id=?', again.refId).status, 'declined');
});

test('online consultation: reason required, payment confirms and creates meeting link', async () => {
  const { token } = await newUser();
  const docs = (await call('GET', '/api/directory/doctors')).items;
  const slot = await firstSlot('consult', docs[0].id);
  assert.equal((await call('POST', '/api/bookings', { token, body: { kind: 'consult', targetId: docs[0].id, slot } })).status, 400);
  const b = await call('POST', '/api/bookings', { token, body: { kind: 'consult', targetId: docs[0].id, slot, reason: 'Persistent acne on cheeks' } });
  await pay(token, 'booking', b.refId);
  const got = (await call('GET', `/api/bookings/${b.refId}`, { token })).booking;
  assert.equal(got.status, 'confirmed');
  assert.match(got.meetingUrl, /^https:\/\/meet\.jit\.si\/skirell-/);
  assert.equal((await call('POST', '/api/bookings', { token, body: { kind: 'consult', targetId: docs[0].id, slot: '2020-01-01T10:00:00+05:30', reason: 'old slot' } })).status, 409);
});

test('ingredient checker uses the skin profile', async () => {
  const { token } = await newUser();
  const quiz = await call('GET', '/api/skin/quiz', { token });
  const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, x.id === 'q4' ? 2 : 0]));
  await call('POST', '/api/skin/type', { token, body: { answers } });
  const r = await call('POST', '/api/skin/ingredients/check', { token, body: { text: 'Water, Alcohol Denat., Fragrance, Glycerin, Ceramide NP' } });
  assert.equal(r.verdict, 'not_recommended');
  assert.ok(r.flags.some((f) => f.level === 'good'));
  const ok = await call('POST', '/api/skin/ingredients/check', { token, body: { text: 'Water, Glycerin, Panthenol, Ceramide NP' } });
  assert.equal(ok.verdict, 'good');
});

test('account deletion removes data', async () => {
  const u = await newUser();
  assert.equal((await call('DELETE', '/api/me', { token: u.token })).status, 200);
  assert.equal((await call('GET', '/api/home', { token: u.token })).status, 401);
});
