import { h, icon, inr, fmtSlot, empty, toast, confirmSheet, fmtDateTime } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead } from '../components.js';
import { pay } from '../pay.js';

const STATUS = {
  confirmed: ['Confirmed', 'ok'], pending_acceptance: ['Pending acceptance', 'warn'], pending_payment: ['Awaiting payment', 'warn'], charge_failed: ['Payment failed', 'bad'],
  completed: ['Completed', 'info'], cancelled: ['Cancelled', 'bad'], expired: ['Expired – not charged', 'bad'], declined: ['Declined – not charged', 'bad'],
};
const KIND = { clinic: ['clinic', 'Clinic visit'], consult: ['video', 'Online consultation'], pmu: ['brush', 'PMU'] };
const mapsUrl = (t) => `https://www.google.com/maps/dir/?api=1&destination=${t.lat},${t.lng}`;

export async function bookings({ query }) {
  const root = h('div');
  const draw = async () => {
    const { items } = await api.get('/bookings');
    const upcoming = items.filter((b) => ['confirmed', 'pending_acceptance', 'charge_failed'].includes(b.status)).sort((a, b) => Date.parse(a.slot) - Date.parse(b.slot));
    const past = items.filter((b) => !upcoming.includes(b));
    const orders = (await api.get('/orders')).items;
    root.replaceChildren(pageHead('My Bookings', { fallback: '#/', right: h('button.iconbtn', { 'aria-label': 'Refresh', onclick: draw }, '↻') }), h('div.content.col',
      h('div.row', h('button.pill.on', 'Bookings'), h('button.pill', { onclick: () => go('#/orders') }, `Orders${orders.length ? ` (${orders.length})` : ''}`)),
      !items.length && empty('📅', 'No bookings yet', 'Book a clinic visit, PMU session or online consultation.', h('button.btn.primary.mt12', { onclick: () => go('#/clinics') }, 'Find a Clinic')),
      upcoming.length > 0 && h('h3', 'Upcoming'), upcoming.map((b) => card(b, draw, String(b.id) === query.new)),
      past.length > 0 && h('h3', 'Past'), past.map((b) => card(b, draw))));
  };
  await draw();
  const t = setInterval(() => { if (!document.body.contains(root)) clearInterval(t); else if (document.querySelector('[data-pending="1"]')) draw(); }, 30000);
  return root;
}

function card(b, redraw, isNew) {
  const [lab, cls] = STATUS[b.status] || [b.status, 'info'];
  const [ic, kindLabel] = KIND[b.kind];
  const start = Date.parse(b.slot), now = Date.now();
  const canJoin = b.kind === 'consult' && b.status === 'confirmed' && now > start - 10 * 60e3 && now < start + 60 * 60e3;
  const acts = [];
  if (b.target?.lat && ['confirmed', 'completed'].includes(b.status)) acts.push(h('a.btn.small', { href: mapsUrl(b.target), target: '_blank', rel: 'noopener' }, icon('nav'), 'Get Directions'));
  if (b.kind === 'consult' && b.status === 'confirmed') acts.push(canJoin ? h('a.btn.small.primary', { href: b.meetingUrl, target: '_blank', rel: 'noopener' }, icon('video'), 'Join video consultation') : h('button.btn.small', { disabled: true }, 'Join opens 10 min before'));
  if (b.status === 'charge_failed') acts.push(h('button.btn.small.primary', { onclick: async () => { try { const r = await pay('booking', b.id); if (r?.ok) { toast('Payment successful', 'ok'); redraw(); } } catch (e) { toast(e.message, 'bad'); } } }, 'Resolve payment & retry'));
  if (['confirmed', 'pending_acceptance'].includes(b.status)) acts.push(h('button.btn.small.danger', { onclick: async () => {
    if (!(await confirmSheet('Cancel booking?', b.status === 'pending_acceptance' ? 'Your payment hold will be released. You will not be charged.' : 'If eligible, your payment will be refunded.', 'Cancel booking', true))) return;
    try { const r = await api.post(`/bookings/${b.id}/cancel`); toast(r.refunded ? 'Cancelled – refund initiated' : 'Cancelled', 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); }
  } }, 'Cancel'));
  if (['expired', 'declined'].includes(b.status) && b.kind === 'pmu') acts.push(h('button.btn.small.primary', { onclick: () => go('#/pmu') }, 'Choose another artist'));
  return h('div.card.col.gap8' + (isNew ? '.new' : ''), { 'data-pending': b.status === 'pending_acceptance' ? '1' : null, style: isNew ? { borderColor: 'var(--brand)', boxShadow: '0 0 0 3px rgba(154,135,188,.25)' } : null },
    h('div.row.between', h('span.small.muted', icon(ic), ` ${kindLabel}`), h('span.badge.' + cls, lab)),
    h('b', b.title), b.target?.name && h('div.small.muted', [b.target.name, b.target.address].filter(Boolean).join(' · ')), b.target?.doctor && h('div.small', icon('user'), ` ${b.target.doctor}`),
    h('div', fmtSlot(b.slot)), h('div.small.muted', `Ref ${b.ref} · ${inr(b.amount)}`),
    b.status === 'pending_acceptance' && h('div.note', `Waiting for the artist. You’re charged only if they accept. Expires ${fmtDateTime(b.expiresAt)}.`),
    b.status === 'charge_failed' && h('div.note', 'The artist accepted but the charge failed. Retry payment to secure your slot.'),
    isNew && b.status === 'confirmed' && h('div.note', '✅ Booking confirmed. Details are below.'), acts.length > 0 && h('div.row', { style: { flexWrap: 'wrap' } }, acts));
}
