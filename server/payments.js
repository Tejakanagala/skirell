import { q, tx } from './db.js';
import * as gw from './razorpay.js';
import { HttpError, bad, conflict, notFound, jparse, forbidden } from './util.js';
import { config } from './config.js';
import { notify } from './notify.js';
import { packageName, buildRoutine } from './routine.js';
import crypto from 'node:crypto';

const DONE_PAY = ['captured', 'authorized'];

// ---------- payable loading (amount ALWAYS comes from DB, never from the client) ----------
export function loadPayable(kind, id) {
  if (kind === 'package') {
    const r = q.get('SELECT * FROM plan_purchases WHERE id=?', id);
    return r && { userId: r.user_id, amount: r.amount, payable: r.status === 'pending_payment', desc: `Skirell ${packageName(r.package)} plan`, manual: false };
  }
  if (kind === 'analysis') {
    const r = q.get('SELECT * FROM analysis_credits WHERE id=?', id);
    return r && { userId: r.user_id, amount: r.amount, payable: r.status === 'pending_payment', desc: 'Skirell skin re-check (AI analysis)', manual: false };
  }
  if (kind === 'order') {
    const r = q.get('SELECT * FROM orders WHERE id=?', id);
    return r && { userId: r.user_id, amount: r.total, payable: r.status === 'pending_payment', desc: `Skirell order ${r.order_no}`, manual: false };
  }
  if (kind === 'booking') {
    const r = q.get('SELECT * FROM bookings WHERE id=?', id);
    return r && { userId: r.user_id, amount: r.amount, payable: ['pending_payment', 'charge_failed'].includes(r.status), desc: r.title || `Skirell booking ${r.ref}`, manual: r.kind === 'pmu' };
  }
  return null;
}

export async function createPaymentOrder(user, kind, refId) {
  const p = loadPayable(kind, refId);
  if (!p || p.userId !== user.id) throw notFound('Nothing to pay for');
  if (!p.payable) throw conflict('This item is no longer payable');
  if (!(p.amount > 0)) throw bad('Invalid amount');
  const rzp = await gw.createOrder({ amount: p.amount, receipt: `${kind}-${refId}-${Date.now() % 1e6}`, notes: { kind, refId: String(refId), userId: String(user.id) }, manual: p.manual });
  const r = q.run('INSERT INTO payments(user_id,kind,ref_id,amount,rzp_order_id,status,manual,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)', user.id, kind, refId, p.amount, rzp.id, 'created', p.manual ? 1 : 0, Date.now(), Date.now());
  return {
    gateway: gw.gatewayMode(), keyId: config.razorpay.keyId || 'mock', orderId: rzp.id, amount: p.amount, currency: 'INR',
    name: 'Skirell', description: p.desc, paymentId: Number(r.lastInsertRowid), authorizeOnly: p.manual,
    prefill: { contact: user.mobile, name: user.name || '' },
  };
}

export async function verifyPayment(user, { razorpay_order_id: orderId, razorpay_payment_id: payId, razorpay_signature: sig }) {
  if (!orderId || !payId || !sig) throw bad('Missing payment details');
  const pay = q.get('SELECT * FROM payments WHERE rzp_order_id=?', orderId);
  if (!pay || pay.user_id !== user.id) throw notFound('Payment not found');
  if (!gw.verifySignature(orderId, payId, sig)) {
    q.run("UPDATE payments SET status='failed',updated_at=? WHERE id=? AND status='created'", Date.now(), pay.id);
    throw bad('Payment signature verification failed');
  }
  return finalize(pay, payId);
}

// shared by client verify + webhook. Idempotent.
export async function finalize(pay, rzpPaymentId) {
  if (pay.status === 'captured' || (pay.status === 'authorized' && pay.rzp_payment_id === rzpPaymentId)) return summary(pay.id);
  const rp = await gw.fetchPayment(rzpPaymentId, { orderId: pay.rzp_order_id, amount: pay.amount, manual: !!pay.manual });
  if (rp.order_id !== pay.rzp_order_id || Number(rp.amount) !== pay.amount) throw bad('Payment does not match order');
  let status = rp.status;
  if (status === 'failed') {
    q.run("UPDATE payments SET status='failed',rzp_payment_id=?,updated_at=? WHERE id=?", rzpPaymentId, Date.now(), pay.id);
    throw new HttpError(402, 'Payment failed. Please retry.');
  }
  if (status === 'authorized' && !pay.manual) {
    await gw.capture(rzpPaymentId, pay.amount);
    status = 'captured';
  }
  if (!DONE_PAY.includes(status)) throw new HttpError(402, `Payment not completed (${status})`);
  tx(() => {
    const cur = q.get('SELECT * FROM payments WHERE id=?', pay.id);
    if (cur.status === 'captured') return;
    q.run('UPDATE payments SET status=?, rzp_payment_id=?, updated_at=? WHERE id=?', status, rzpPaymentId, Date.now(), pay.id);
    fulfill(cur.kind, cur.ref_id, status);
  });
  if (pay.kind === 'booking' && status === 'authorized') {
    const b = q.get('SELECT * FROM bookings WHERE id=?', pay.ref_id);
    if (b?.accepted_at) await capturePmu(b.id); // artist had already accepted; retry the charge
  }
  return summary(pay.id);
}

function summary(paymentId) {
  const p = q.get('SELECT * FROM payments WHERE id=?', paymentId);
  return { ok: true, status: p.status, kind: p.kind, refId: p.ref_id, amount: p.amount };
}

// ---------- fulfilment ----------
function fulfill(kind, refId, payStatus) {
  if (kind === 'package') {
    const pp = q.get('SELECT * FROM plan_purchases WHERE id=?', refId);
    if (pp.status === 'paid') return;
    q.run("UPDATE plan_purchases SET status='paid' WHERE id=?", refId);
    createPlan(pp);
    notify(pp.user_id, 'Plan activated', `Your ${packageName(pp.package)} plan is ready. Save it to add it to Home.`, '#/curate/plan');
  } else if (kind === 'analysis') {
    q.run("UPDATE analysis_credits SET status='paid' WHERE id=? AND status='pending_payment'", refId);
  } else if (kind === 'order') {
    const o = q.get('SELECT * FROM orders WHERE id=?', refId);
    if (o.status !== 'pending_payment') return;
    const tl = jparse(o.timeline, []);
    tl.push({ status: 'placed', at: Date.now() });
    q.run("UPDATE orders SET status='placed', timeline=? WHERE id=?", JSON.stringify(tl), refId);
    notify(o.user_id, 'Order confirmed', `Order ${o.order_no} is confirmed.`, '#/orders');
  } else if (kind === 'booking') {
    const b = q.get('SELECT * FROM bookings WHERE id=?', refId);
    if (!['pending_payment', 'charge_failed'].includes(b.status)) return;
    if (b.kind === 'pmu') {
      if (b.accepted_at) return; // capture happens right after in finalize()
      q.run("UPDATE bookings SET status='pending_acceptance', expires_at=?, updated_at=? WHERE id=?", Date.now() + config.pmuTtlMin * 60e3, Date.now(), refId);
      notify(b.user_id, 'Request sent', `Waiting for the artist to accept. You are charged only if they accept (${b.ref}).`, '#/bookings');
    } else {
      confirmBooking(b);
    }
  }
}

function confirmBooking(b) {
  const meeting = b.kind === 'consult' ? `https://meet.jit.si/skirell-${b.ref}-${crypto.randomBytes(5).toString('hex')}` : null;
  q.run("UPDATE bookings SET status='confirmed', meeting_url=COALESCE(meeting_url,?), updated_at=? WHERE id=?", meeting, Date.now(), b.id);
  notify(b.user_id, 'Booking confirmed', `${b.title} – ${b.ref}`, '#/bookings');
}

function createPlan(pp) {
  const prof = q.get('SELECT * FROM skin_profiles WHERE user_id=?', pp.user_id);
  const an = q.get('SELECT * FROM analyses WHERE user_id=? ORDER BY id DESC LIMIT 1', pp.user_id);
  const concerns = jparse(an?.concerns, []);
  const routine = buildRoutine({ skinType: prof?.skin_type || 'normal', sensitive: !!prof?.sensitive, concerns, packageId: pp.package });
  q.run('INSERT INTO plans(user_id,package,weeks,analysis_id,routine,products,created_at) VALUES(?,?,?,?,?,?,?)', pp.user_id, pp.package, routine.weeks, an?.id ?? null, JSON.stringify(routine.steps), JSON.stringify(routine.productIds), Date.now());
}

// ---------- PMU: authorize now, capture when artist accepts ----------
export async function acceptPmu(bookingId) {
  const b = q.get('SELECT * FROM bookings WHERE id=?', bookingId);
  if (!b || b.kind !== 'pmu') throw notFound();
  if (b.status !== 'pending_acceptance') throw conflict('This request is no longer pending');
  if (b.expires_at && b.expires_at < Date.now()) throw conflict('This request has expired');
  q.run('UPDATE bookings SET accepted_at=?, updated_at=? WHERE id=?', Date.now(), Date.now(), b.id);
  return capturePmu(b.id);
}

export async function capturePmu(bookingId) {
  const b = q.get('SELECT * FROM bookings WHERE id=?', bookingId);
  const pay = q.get("SELECT * FROM payments WHERE kind='booking' AND ref_id=? AND status='authorized' ORDER BY id DESC LIMIT 1", bookingId);
  if (!pay) return failCharge(b);
  try {
    await gw.capture(pay.rzp_payment_id, pay.amount);
  } catch (e) {
    console.error('PMU capture failed', bookingId, e?.error || e?.message || e);
    return failCharge(b);
  }
  tx(() => {
    q.run("UPDATE payments SET status='captured', updated_at=? WHERE id=?", Date.now(), pay.id);
    confirmBooking(q.get('SELECT * FROM bookings WHERE id=?', bookingId));
  });
  return { status: 'confirmed' };
}

function failCharge(b) {
  q.run("UPDATE bookings SET status='charge_failed', updated_at=? WHERE id=?", Date.now(), b.id);
  notify(b.user_id, 'Payment could not be charged', `The artist accepted ${b.ref} but the charge failed. Retry payment to secure your slot.`, '#/bookings');
  return { status: 'charge_failed' };
}

// release hold: artist declined / request expired. Authorized-but-uncaptured payments are
// auto-refunded by Razorpay (see docs/OPERATIONS.md); we mark them released.
export function releaseBooking(b, newStatus, why) {
  tx(() => {
    q.run('UPDATE bookings SET status=?, updated_at=? WHERE id=?', newStatus, Date.now(), b.id);
    q.run("UPDATE payments SET status='released', updated_at=? WHERE kind='booking' AND ref_id=? AND status='authorized'", Date.now(), b.id);
    notify(b.user_id, 'Request not accepted', `${why} No money was charged. You can choose another artist.`, '#/pmu', `rel-${b.id}`);
  });
}

export async function refundBooking(b) {
  const pay = q.get("SELECT * FROM payments WHERE kind='booking' AND ref_id=? AND status='captured' ORDER BY id DESC LIMIT 1", b.id);
  if (!pay) return false;
  await gw.refund(pay.rzp_payment_id, pay.amount);
  q.run("UPDATE payments SET status='refunded', updated_at=? WHERE id=?", Date.now(), pay.id);
  return true;
}

// ---------- webhook ----------
export async function handleWebhook(event) {
  const type = event?.event;
  const pe = event?.payload?.payment?.entity;
  if (!pe?.order_id) return;
  const pay = q.get('SELECT * FROM payments WHERE rzp_order_id=?', pe.order_id);
  if (!pay) return;
  if (type === 'payment.failed') {
    q.run("UPDATE payments SET status='failed', updated_at=? WHERE id=? AND status='created'", Date.now(), pay.id);
  } else if (['payment.authorized', 'payment.captured', 'order.paid'].includes(type)) {
    await finalize(pay, pe.id).catch((e) => console.error('webhook finalize', e?.message));
  }
}

export function assertOwner(user, row) {
  if (!row || row.user_id !== user.id) throw forbidden();
}
