process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.UPLOAD_DIR = `${process.env.TMPDIR || '/tmp'}/skirell-test-uploads-${process.pid}`;
process.env.OTP_PROVIDER = 'dev';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
process.env.RAZORPAY_KEY_ID = '';
process.env.RAZORPAY_KEY_SECRET = '';
process.env.PMU_REQUEST_TTL_MIN = '60';
process.env.AI_PROVIDER = 'anthropic';
process.env.ANTHROPIC_API_KEY = 'test-key';

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

let base, server, q, sweep;
before(async () => {
  const { initDb, q: Q } = await import('../db.js');
  const { seedSampleData, seedCore } = await import('../seed.js');
  const { createApp } = await import('../app.js');
  ({ sweep } = await import('../sweeper.js'));
  initDb(':memory:'); q = Q;
  seedCore(); seedSampleData();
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
import bcrypt from 'bcryptjs';
let sn = 0;
async function newStaff(role) {
  const email = `${role}${++sn}@skirell.test`;
  q.run('INSERT INTO staff(email,name,password_hash,role,created_at) VALUES(?,?,?,?,?)', email, role + sn, bcrypt.hashSync('StaffPass123', 4), role, Date.now());
  const l = await call('POST', '/api/staff/auth/login', { body: { email, password: 'StaffPass123', portal: role === 'superadmin' ? 'superadmin' : 'staff' } });
  assert.equal(l.status, 200, JSON.stringify(l));
  return { token: l.token, email, id: l.staff.id };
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
  const blocked = await call('POST', '/api/skin/analysis', { token, form: mk([{ name: 'Dryness', severity: 'Mild' }]) });
  assert.equal(blocked.status, 402, 'second analysis requires payment');
  const ck = await call('POST', '/api/skin/analysis/checkout', { token });
  assert.equal((await pay(token, 'analysis', ck.refId)).status, 'captured');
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
  // staff updates order status (immediate, logged)
  const emp = await newStaff('employee');
  assert.equal((await call('POST', `/api/staff/orders/${ord.refId}/status`, { token, body: { status: 'packed' } })).status, 401, 'customer token is not a staff token');
  assert.equal((await call('POST', `/api/staff/orders/${ord.refId}/status`, { token: emp.token, body: { status: 'shipped' } })).status, 400);
  assert.equal((await call('POST', `/api/staff/orders/${ord.refId}/status`, { token: emp.token, body: { status: 'packed' } })).status, 200);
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

test('analysis: first free, re-check paid per use, regions + report stored, compare + progress', async () => {
  const { token } = await newUser();
  const regions = [{ x: 0.4, y: 0.5, r: 0.08, type: 'Redness', s: 2.1 }, { x: 2, y: -1, r: 9, type: 'bogus', label: '<b>x</b>' }];
  const mk = (extra = {}) => { const f = new FormData(); f.set('photo', jpeg(), 'a.jpg'); f.set('metrics', JSON.stringify({ shine: 0.2, texture: 0.6, redness: 0.5, rgb: [200, 160, 140], regions })); for (const [k, v] of Object.entries(extra)) f.set(k, v); return f; };
  const st0 = await call('GET', '/api/skin/analysis/status', { token });
  assert.equal(st0.free, true);
  assert.equal((await call('POST', '/api/skin/analysis/checkout', { token })).status, 400, 'no checkout for the free first check');
  const a1 = await call('POST', '/api/skin/analysis', { token, form: mk() });
  assert.equal(a1.status, 200);
  assert.equal(a1.analysis.regions.length, 2);
  assert.ok(a1.analysis.regions.every((r) => r.x >= 0 && r.x <= 1 && r.r <= 0.2), 'regions clamped');
  assert.equal(a1.analysis.regions[1].type, 'Area of attention');
  assert.equal(a1.analysis.report.provider, 'estimate');
  assert.ok(a1.analysis.report.recommendations.some((x) => x.type === 'curate'));
  const st1 = await call('GET', '/api/skin/analysis/status', { token });
  assert.equal(st1.free, false); assert.equal(st1.price, 9900); assert.equal(st1.creditAvailable, false);
  assert.equal((await call('POST', '/api/skin/analysis', { token, form: mk() })).status, 402);
  const ck = await call('POST', '/api/skin/analysis/checkout', { token });
  assert.equal(ck.amount, 9900);
  assert.equal((await call('POST', '/api/skin/analysis', { token, form: mk() })).status, 402, 'unpaid credit does not unlock');
  await pay(token, 'analysis', ck.refId);
  assert.equal((await call('GET', '/api/skin/analysis/status', { token })).creditAvailable, true);
  const a2 = await call('POST', '/api/skin/analysis', { token, form: mk() });
  assert.equal(a2.status, 200);
  assert.equal((await call('POST', '/api/skin/analysis', { token, form: mk() })).status, 402, 'credit is single-use');
  const h = await call('GET', '/api/skin/analysis/history', { token });
  assert.equal(h.items.length, 2);
  assert.ok(h.items[0].createdAt <= h.items[1].createdAt, 'history oldest→newest for the progress chart');
  const cmp = await call('GET', `/api/skin/compare?a=${a2.analysis.id}&b=${a1.analysis.id}`, { token });
  assert.equal(cmp.before.id, a1.analysis.id, 'compare orders before/after by time');
  assert.ok(cmp.changes.length >= 5 && cmp.summary.includes('score'));
  const other = await newUser();
  assert.equal((await call('GET', `/api/skin/compare?a=${a1.analysis.id}&b=${a2.analysis.id}`, { token: other.token })).status, 404);
  assert.equal((await call('GET', `/api/skin/analysis/${a1.analysis.id}`, { token: other.token })).status, 404);
});

test('AI path: used only with explicit consent, falls back safely', async () => {
  const real = globalThis.fetch;
  let aiCalls = 0, mode = 'ok';
  globalThis.fetch = async (url, opts) => {
    if (!String(url).includes('api.anthropic.com')) return real(url, opts);
    aiCalls++;
    if (mode === 'fail') return new Response('boom', { status: 500 });
    const body = String(opts.body);
    const payload = body.includes('BEFORE')
      ? { summary: 'Redness is calmer and skin looks smoother.', changes: [{ area: 'Cheeks', direction: 'better', note: 'Less red' }] }
      : { headline: 'Combination skin with mild redness', summary: 'Your cheeks look slightly red.', problems: [{ name: 'Redness', severity: 'Mild', note: 'Cheeks' }], strengths: ['Even tone'], areas: [{ x: 0.3, y: 0.55, r: 0.09, label: 'Left cheek', note: 'Redness' }, { x: 9, y: 9, r: 1, label: 'x' }], see_doctor: false };
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Here you go: ' + JSON.stringify(payload) }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const { token } = await newUser();
    const mk = (consent) => { const f = new FormData(); f.set('photo', jpeg(), 'a.jpg'); f.set('metrics', JSON.stringify({ shine: 0.2, texture: 0.4, redness: 0.3 })); if (consent) f.set('aiConsent', '1'); return f; };
    const noConsent = await call('POST', '/api/skin/analysis', { token, form: mk(false) });
    assert.equal(noConsent.analysis.report.provider, 'estimate');
    assert.equal(aiCalls, 0, 'no photo leaves the server without consent');
    const ck = await call('POST', '/api/skin/analysis/checkout', { token }); await pay(token, 'analysis', ck.refId);
    const ai = await call('POST', '/api/skin/analysis', { token, form: mk(true) });
    assert.equal(ai.analysis.report.provider, 'ai');
    assert.equal(aiCalls, 1);
    assert.equal(ai.analysis.regions[0].label, 'Left cheek');
    assert.ok(ai.analysis.regions.every((r) => r.x <= 1 && r.r <= 0.2));
    const cmp = await call('GET', `/api/skin/compare?a=${noConsent.analysis.id}&b=${ai.analysis.id}`, { token });
    assert.equal(cmp.provider, 'ai'); assert.match(cmp.summary, /calmer/);
    // provider failure → estimate fallback, request still succeeds
    mode = 'fail';
    const ck2 = await call('POST', '/api/skin/analysis/checkout', { token }); await pay(token, 'analysis', ck2.refId);
    const fb = await call('POST', '/api/skin/analysis', { token, form: mk(true) });
    assert.equal(fb.status, 200); assert.equal(fb.analysis.report.provider, 'estimate');
  } finally { globalThis.fetch = real; }
});

test('staff: employee changes need super-admin approval; everything is audited', async () => {
  const emp = await newStaff('employee'), sup = await newStaff('superadmin');
  // portals are separate logins
  assert.equal((await call('POST', '/api/staff/auth/login', { body: { email: emp.email, password: 'StaffPass123', portal: 'superadmin' } })).status, 403);
  assert.equal((await call('POST', '/api/staff/auth/login', { body: { email: sup.email, password: 'StaffPass123', portal: 'staff' } })).status, 403);
  assert.equal((await call('POST', '/api/staff/auth/login', { body: { email: emp.email, password: 'wrong' } })).status, 400);
  const customer = await newUser();
  assert.equal((await call('GET', '/api/staff/me', { token: customer.token })).status, 401);
  assert.equal((await call('GET', '/api/home', { token: emp.token })).status, 401, 'staff token is not a customer token');

  const meta = await call('GET', '/api/staff/meta', { token: emp.token });
  assert.ok(meta.resources.find((r) => r.key === 'products').fields.some((f) => f.key === 'price' && f.type === 'money'));

  // new product proposal → pending, not live
  const newProd = { sku: 'TST-1', brand: 'Luma Labs', name: 'Test Serum', category: 'serum', price: 49900, mrp: 59900, stock: 12, size: '30 ml', tags: 'dry, hydration' };
  assert.equal((await call('POST', '/api/staff/data/products', { token: emp.token, body: { action: 'create', values: { ...newProd, price: 70000 } } })).status, 400, 'MRP < price rejected');
  assert.equal((await call('POST', '/api/staff/data/products', { token: emp.token, body: { action: 'create', values: { ...newProd, category: 'weird' } } })).status, 400);
  const sub = await call('POST', '/api/staff/data/products', { token: emp.token, body: { action: 'create', values: newProd } });
  assert.equal(sub.applied, false); assert.equal(sub.status, 'pending');
  assert.equal((await call('GET', '/api/shop/products?q=Test%20Serum')).items.length, 0, 'not live before approval');
  assert.equal((await call('POST', `/api/staff/requests/${sub.requestId}/approve`, { token: emp.token })).status, 403, 'employee cannot approve');
  const pend = await call('GET', '/api/staff/requests?status=pending', { token: sup.token });
  const item = pend.items.find((x) => x.id === sub.requestId);
  assert.equal(item.action, 'create'); assert.ok(item.diff.some((d) => d.key === 'price' && d.to === 49900));
  assert.equal((await call('POST', `/api/staff/requests/${sub.requestId}/approve`, { token: sup.token, body: {} })).status, 200);
  const live = (await call('GET', '/api/shop/products?q=Test%20Serum')).items;
  assert.equal(live.length, 1); assert.deepEqual(live[0].tags, ['dry', 'hydration']);
  assert.equal((await call('POST', `/api/staff/requests/${sub.requestId}/approve`, { token: sup.token, body: {} })).status, 409, 'cannot decide twice');

  // price change: pending → rejected needs a reason → nothing changes
  const pid = live[0].id;
  const upd = await call('POST', '/api/staff/data/products', { token: emp.token, body: { action: 'update', id: pid, values: { price: 39900 } } });
  assert.equal((await call('GET', `/api/shop/products/${pid}`)).product.price, 49900);
  assert.equal((await call('POST', `/api/staff/requests/${upd.requestId}/reject`, { token: sup.token, body: {} })).status, 400);
  assert.equal((await call('POST', `/api/staff/requests/${upd.requestId}/reject`, { token: sup.token, body: { note: 'Too low' } })).status, 200);
  assert.equal((await call('GET', `/api/shop/products/${pid}`)).product.price, 49900);
  const mine = await call('GET', '/api/staff/requests', { token: emp.token });
  assert.equal(mine.items.find((x) => x.id === upd.requestId).note, 'Too low');
  // approved price change goes live; deactivate hides the product
  const upd2 = await call('POST', '/api/staff/data/products', { token: emp.token, body: { action: 'update', id: pid, values: { price: 45900 } } });
  await call('POST', `/api/staff/requests/${upd2.requestId}/approve`, { token: sup.token, body: {} });
  assert.equal((await call('GET', `/api/shop/products/${pid}`)).product.price, 45900);
  const del = await call('POST', '/api/staff/data/products', { token: emp.token, body: { action: 'delete', id: pid } });
  await call('POST', `/api/staff/requests/${del.requestId}/approve`, { token: sup.token, body: {} });
  assert.equal((await call('GET', `/api/shop/products/${pid}`)).status, 404);
  assert.equal((await call('POST', '/api/shop/quote', { body: { items: [{ id: pid, qty: 1 }], pin: '500081' } })).status, 400, 'inactive product cannot be bought');

  // super admin edits apply directly; employee sees no audit log
  const direct = await call('POST', '/api/staff/data/offers', { token: sup.token, body: { action: 'create', values: { title: 'Direct Offer', percent: 5 } } });
  assert.equal(direct.applied, true);
  assert.equal((await call('GET', '/api/staff/audit', { token: emp.token })).status, 403);
  const log = await call('GET', '/api/staff/audit', { token: sup.token });
  const acts = log.items.map((x) => x.action);
  for (const a of ['login', 'submit', 'approve', 'reject', 'direct_create']) assert.ok(acts.includes(a), 'audit has ' + a);
  assert.ok(log.items.some((x) => x.action === 'submit' && x.actor_name === `employee${emp.email.match(/\d+/)[0]}`));
});

test('staff: onboarding a clinic creates a partner login; settings drive pricing; package edit', async () => {
  const emp = await newStaff('employee'), sup = await newStaff('superadmin');
  const clinic = { name: 'Onboard Clinic', pin: '500081', city: 'Hyderabad', address: '1 Main Rd', fee: 55000, hours: 'Mon–Sat', _partner: { mobile: '9000011111', password: 'Partner#2024' } };
  const s1 = await call('POST', '/api/staff/data/clinics', { token: emp.token, body: { action: 'create', values: clinic } });
  const view = (await call('GET', '/api/staff/requests?status=pending', { token: sup.token })).items.find((x) => x.id === s1.requestId);
  assert.equal(view.partnerLogin, '9000011111');
  assert.ok(!JSON.stringify(view).includes('Partner#2024') && !JSON.stringify(view).includes('$2'), 'no password/hash leaks to reviewers');
  assert.equal((await call('GET', '/api/directory/clinics?pin=500081')).items.some((c) => c.name === 'Onboard Clinic'), false);
  await call('POST', `/api/staff/requests/${s1.requestId}/approve`, { token: sup.token, body: {} });
  const cl = (await call('GET', '/api/directory/clinics?pin=500081')).items.find((c) => c.name === 'Onboard Clinic');
  assert.ok(cl);
  const pl = await call('POST', '/api/auth/login', { body: { mobile: '9000011111', password: 'Partner#2024' } });
  assert.equal(pl.user.role, 'partner');
  assert.equal(q.get('SELECT partner_id p FROM users WHERE mobile=?', '9000011111').p, cl.id);

  // settings → analysis price
  const rows = (await call('GET', '/api/staff/data/settings', { token: emp.token })).rows;
  assert.ok(rows.find((r) => r.key === 'analysis_price'));
  const s2 = await call('POST', '/api/staff/data/settings', { token: emp.token, body: { action: 'update', id: 'analysis_price', values: { value: 14900 } } });
  await call('POST', `/api/staff/requests/${s2.requestId}/approve`, { token: sup.token, body: {} });
  const u = await newUser();
  const f = new FormData(); f.set('photo', jpeg(), 'a.jpg'); f.set('metrics', JSON.stringify({ shine: 0.2, texture: 0.4, redness: 0.3 }));
  await call('POST', '/api/skin/analysis', { token: u.token, form: f });
  assert.equal((await call('GET', '/api/skin/analysis/status', { token: u.token })).price, 14900);
  assert.equal((await call('GET', '/api/public/pricing')).analysisPrice, 14900);
  assert.equal((await call('POST', '/api/staff/data/settings', { token: emp.token, body: { action: 'update', id: 'nope', values: { value: 1 } } })).status, 404);

  // package price edit
  const s3 = await call('POST', '/api/staff/data/packages', { token: emp.token, body: { action: 'update', id: 'glow', values: { price: 59900 } } });
  await call('POST', `/api/staff/requests/${s3.requestId}/approve`, { token: sup.token, body: {} });
  assert.equal((await call('GET', '/api/plan/packages', { token: u.token })).packages.find((p) => p.id === 'glow').price, 59900);
  // staff management
  assert.equal((await call('POST', '/api/staff/staff-users', { token: emp.token, body: { email: 'x@y.co', password: 'longenough1' } })).status, 403);
  assert.equal((await call('POST', '/api/staff/staff-users', { token: sup.token, body: { email: 'new.emp@skirell.test', password: 'longenough1', name: 'New' } })).status, 200);
  const staffRows = (await call('GET', '/api/staff/staff-users', { token: sup.token })).items;
  const ne = staffRows.find((x) => x.email === 'new.emp@skirell.test');
  await call('PUT', `/api/staff/staff-users/${ne.id}`, { token: sup.token, body: { active: false } });
  assert.equal((await call('POST', '/api/staff/auth/login', { body: { email: 'new.emp@skirell.test', password: 'longenough1', portal: 'staff' } })).status, 400, 'disabled employee cannot log in');
});

test('public: partner enquiry creates a lead for staff; honeypot ignored', async () => {
  assert.equal((await call('POST', '/api/public/partner-enquiry', { body: { name: 'Dr X', mobile: '123' } })).status, 400);
  assert.equal((await call('POST', '/api/public/partner-enquiry', { body: { name: 'Dr X', business: 'X Clinic', kind: 'clinic', mobile: '9876543211', city: 'Pune', message: 'Hi' } })).status, 200);
  await call('POST', '/api/public/partner-enquiry', { body: { name: 'Bot', mobile: '9876543212', website: 'spam.com' } });
  const emp = await newStaff('employee');
  const leads = (await call('GET', '/api/staff/leads', { token: emp.token })).items;
  assert.ok(leads.some((l) => l.name === 'Dr X' && l.status === 'new'));
  assert.ok(!leads.some((l) => l.name === 'Bot'));
});
