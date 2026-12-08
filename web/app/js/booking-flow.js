import { h, inr, toast, icon, fmtSlot } from './ui.js';
import { api } from './api.js';
import { pay } from './pay.js';
import { go } from './router.js';
import { withBusy, errBox } from './components.js';

// Creates the booking hold on the server (amount from DB) → pays → lands in My Bookings
export async function checkoutBooking(payload) {
  const b = await api.post('/bookings', payload);
  const res = await pay('booking', b.refId);
  if (res?.ok) { go(payload.kind === 'clinic' ? `#/clinic-booked/${b.refId}` : `#/bookings?new=${b.refId}`); return true; }
  return false;
}

export function reviewCard({ title, lines, amount, cta, payload, note }) {
  const err = errBox();
  const btn = h('button.btn.primary.block.mt12', { onclick: () => withBusy(btn, async () => {
    err.show('');
    try { if (!(await checkoutBooking(payload))) err.show('Payment was not completed. Your slot is held for 15 minutes – tap again to retry.'); } catch (e) { err.show(e.message); }
  }) }, cta || `Pay ${inr(amount)}`);
  return h('div.card', h('h3', title), lines.map(([k, v]) => h('div.kv', h('span.muted', k), h('b', v))), h('div.kv.total', h('span', 'Total'), h('span', inr(amount))), note && h('p.small.muted', note), err, btn);
}
export const slotLine = (iso) => fmtSlot(iso);
