// Thin Razorpay wrapper. With no keys configured it falls back to a MOCK gateway (development only).
import Razorpay from 'razorpay';
import crypto from 'node:crypto';
import { config } from './config.js';
import { HttpError } from './util.js';

const hasKeys = () => !!(config.razorpay.keyId && config.razorpay.keySecret);
export const gatewayMode = () => (hasKeys() ? 'razorpay' : 'mock');
export const isTestKey = () => config.razorpay.keyId.startsWith('rzp_test_');

let client;
const rzp = () => (client ??= new Razorpay({ key_id: config.razorpay.keyId, key_secret: config.razorpay.keySecret }));
const rid = (p) => p + crypto.randomBytes(8).toString('hex');
const safeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function assertUsable() {
  if (!hasKeys() && config.isProd) throw new HttpError(503, 'Payments are not configured');
}

export async function createOrder({ amount, receipt, notes, manual }) {
  assertUsable();
  if (!hasKeys()) return { id: rid('order_mock_'), amount, currency: 'INR' };
  // payment_capture: 1 = auto-capture, 0 = authorize only (used for PMU: charge only after artist accepts)
  return rzp().orders.create({ amount, currency: 'INR', receipt, notes, payment_capture: manual ? 0 : 1 });
}

export function verifySignature(orderId, paymentId, signature) {
  if (!hasKeys()) return orderId.startsWith('order_mock_') && paymentId.startsWith('pay_mock_') && signature === 'mock';
  const expected = crypto.createHmac('sha256', config.razorpay.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEq(expected, signature);
}

// returns {id,status,order_id,amount}; mock derives status from the manual flag
export async function fetchPayment(paymentId, { orderId, amount, manual } = {}) {
  if (!hasKeys()) return { id: paymentId, order_id: orderId, amount, status: manual ? 'authorized' : 'captured' };
  return rzp().payments.fetch(paymentId);
}

export async function capture(paymentId, amount) {
  if (!hasKeys()) return { id: paymentId, status: 'captured' };
  return rzp().payments.capture(paymentId, amount, 'INR');
}

export async function refund(paymentId, amount) {
  if (!hasKeys()) return { id: rid('rfnd_mock_'), status: 'processed' };
  return rzp().payments.refund(paymentId, { amount, speed: 'normal' });
}

export function verifyWebhook(rawBody, signature) {
  if (!config.razorpay.webhookSecret || !signature) return false;
  const expected = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(rawBody).digest('hex');
  return safeEq(expected, signature);
}
