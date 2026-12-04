import { h, icon, inr, fmtSlot, fmtDateTime, empty, toast, confirmSheet } from '../ui.js';
import { api, session } from '../api.js';
import { go } from '../router.js';
import { pageHead } from '../components.js';

export async function portal() {
  const d = await api.get('/portal/bookings');
  const isAdmin = session.user?.role === 'admin';
  if (!d.partner) return h('div', pageHead('Clinic Portal', { fallback: '#/' }), h('div.content.col',
    h('div.card.center', h('div', { style: { fontSize: '38px' } }, '🏥'), h('h2', 'For clinics, artists & doctors'), h('p.muted', 'Partners manage appointments, accept PMU requests and track bookings here.'),
      h('p.small', 'Your account is not linked to a partner profile. To list your clinic or studio, contact the Skirell team – we will link your login to your listing.')),
    h('button.btn.ghost.block', { onclick: () => go('#/clinics') }, 'Find a Clinic instead')));
  const root = h('div');
  let tab = 'bookings';
  const draw = async () => {
    const data = await api.get('/portal/bookings');
    const pend = data.items.filter((b) => b.status === 'pending_acceptance');
    const rest = data.items.filter((b) => b.status !== 'pending_acceptance');
    const body = h('div.content.col');
    if (isAdmin) body.append(h('div.row', h('button.pill' + (tab === 'bookings' ? '.on' : ''), { onclick: () => { tab = 'bookings'; draw(); } }, 'Bookings'), h('button.pill' + (tab === 'orders' ? '.on' : ''), { onclick: () => { tab = 'orders'; draw(); } }, 'Shop orders')));
    if (tab === 'orders') body.append(...(await ordersPanel(draw)));
    else {
      if (pend.length) body.append(h('h3', `Requests awaiting your response (${pend.length})`), ...pend.map((b) => row(b, draw)));
      body.append(h('h3', 'All bookings'), ...(rest.length ? rest.map((b) => row(b, draw)) : [empty('📋', 'Nothing here yet')]));
    }
    root.replaceChildren(pageHead(isAdmin ? 'Admin Portal' : 'Clinic Portal', { fallback: '#/', right: h('button.iconbtn', { onclick: draw, 'aria-label': 'Refresh' }, '↻') }), body);
  };
  await draw();
  return root;
}
const BADGE = { confirmed: 'ok', pending_acceptance: 'warn', completed: 'info', charge_failed: 'bad', expired: 'bad', declined: 'bad' };
function row(b, redraw) {
  const act = (path, msg) => async () => { try { const r = await api.post(`/portal/bookings/${b.id}/${path}`); toast(r.status === 'charge_failed' ? 'Accepted, but the charge failed – customer notified to retry' : msg, r.status === 'charge_failed' ? 'bad' : 'ok'); redraw(); } catch (e) { toast(e.message, 'bad'); } };
  return h('div.card.col.gap8', h('div.row.between', h('b', b.title), h('span.badge.' + (BADGE[b.status] || 'info'), b.status.replace('_', ' '))), h('div', fmtSlot(b.slot)), h('div.small.muted', `Ref ${b.ref} · ${inr(b.amount)} · ${b.customer.name || 'Customer'} (${b.customer.mobile})`), b.reason && h('p.small', `“${b.reason}”`),
    b.status === 'pending_acceptance' && h('div', h('div.small.muted', `Respond by ${fmtDateTime(b.expiresAt)}. Customer is charged only when you accept.`), h('div.row.mt8', h('button.btn.primary.grow', { onclick: act('accept', 'Accepted – payment captured') }, 'Accept'), h('button.btn.danger.grow', { onclick: async () => { if (await confirmSheet('Decline request?', 'The customer’s payment hold will be released.', 'Decline', true)) act('decline', 'Declined')(); } }, 'Decline'))),
    b.status === 'confirmed' && h('button.btn.small', { onclick: act('complete', 'Marked completed') }, 'Mark completed'));
}
async function ordersPanel(redraw) {
  const { items } = await api.get('/admin/orders');
  const FLOW = ['placed', 'packed', 'shipped', 'delivered'];
  return items.length ? items.map((o) => { const n = FLOW[FLOW.indexOf(o.status) + 1];
    return h('div.card.col.gap8', h('div.row.between', h('b', o.orderNo), h('span.badge.info', o.status)), h('div.small.muted', `${o.items.map((l) => `${l.name} ×${l.qty}`).join(', ')}`), h('div.small', `${o.address.name}, ${o.address.line1}, ${o.address.city} ${o.address.pin} · ${o.address.phone}`), h('b', inr(o.total)),
      n && h('button.btn.small.primary', { onclick: async () => { try { await api.post(`/admin/orders/${o.id}/status`, { status: n }); redraw(); } catch (e) { toast(e.message, 'bad'); } } }, `Mark ${n}`)); }) : [empty('📦', 'No orders yet')];
}
