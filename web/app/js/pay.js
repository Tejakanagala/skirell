import { api, ApiError } from './api.js';
import { h, sheet, toast, inr } from './ui.js';

let rzpLoading;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return (rzpLoading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = res;
    s.onerror = () => { rzpLoading = null; rej(new ApiError('Could not load the payment window. Check your connection.', 0)); };
    document.head.append(s);
  }));
}

// Pay for an entity the server created (amount comes from the server, never from the client).
// Resolves with the verify result, or null if the user abandoned / payment failed.
export async function pay(kind, refId) {
  const o = await api.post('/payments/order', { kind, refId });
  if (o.gateway === 'mock') return mockPay(o);
  await loadCheckout();
  return new Promise((resolve) => {
    let settled = false;
    const fin = (v) => { if (!settled) { settled = true; resolve(v); } };
    const rz = new window.Razorpay({
      key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency, name: o.name, description: o.description,
      prefill: { contact: o.prefill.contact, name: o.prefill.name },
      theme: { color: '#8d79b2' },
      handler: async (resp) => {
        try { fin(await api.post('/payments/verify', resp)); }
        catch (e) { toast(e.message, 'bad'); fin(null); }
      },
      modal: { ondismiss: () => { api.post('/payments/failed', { orderId: o.orderId }).catch(() => {}); fin(null); } },
    });
    rz.on('payment.failed', (r) => { toast(r?.error?.description || 'Payment failed. Please retry.', 'bad'); api.post('/payments/failed', { orderId: o.orderId }).catch(() => {}); });
    rz.open();
  });
}

// Development-only fake checkout (server in mock mode; blocked by the server in production)
function mockPay(o) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v, close) => { if (!done) { done = true; resolve(v); } close?.(); };
    sheet((close) => h('div.col',
      h('span.badge.warn', 'TEST MODE – no real money'),
      h('h3', 'Mock payment'),
      h('div.kv', h('span', o.description), h('b', inr(o.amount))),
      o.authorizeOnly && h('p.small.muted', 'Authorize-only: you will be charged only after the artist accepts.'),
      h('button.btn.primary.block', { onclick: async (e) => {
        e.target.disabled = true;
        try { fin(await api.post('/payments/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_mock_' + o.orderId.slice(-6), razorpay_signature: 'mock' }), close); }
        catch (err) { toast(err.message, 'bad'); fin(null, close); }
      } }, 'Pay ' + inr(o.amount)),
      h('button.btn.ghost.block', { onclick: () => { api.post('/payments/failed', { orderId: o.orderId }).catch(() => {}); fin(null, close); } }, 'Simulate failure'),
    ), { onClose: () => fin(null) });
  });
}
