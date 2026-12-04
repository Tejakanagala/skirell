import { h, icon, inr, empty, spinner } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, slotPicker, errBox } from '../components.js';
import { reviewCard } from '../booking-flow.js';
import { timeLabel } from '../ui.js';

export function clinics({ query }) {
  const pin = h('input.t', { inputmode: 'numeric', maxlength: 6, placeholder: 'Enter your PIN code', value: query.pin || localStorage.getItem('skirell.pin') || '' });
  const out = h('div.col.mt16');
  const err = errBox();
  async function search() {
    err.show('');
    if (!/^[1-9]\d{5}$/.test(pin.value)) return err.show('Enter a valid 6-digit PIN code');
    localStorage.setItem('skirell.pin', pin.value);
    out.replaceChildren(spinner());
    try {
      const { items } = await api.get(`/directory/clinics?pin=${pin.value}`);
      out.replaceChildren(...(items.length ? [h('div.small.muted', `${items.length} clinic${items.length > 1 ? 's' : ''} near ${pin.value}`), ...items.map((c) => clinicCard(c, pin.value))] : [empty('📍', 'No clinics available for this PIN code', 'Try another PIN code nearby, or book an online consultation.', h('div.col.mt12', h('button.btn.ghost', { onclick: () => { pin.focus(); pin.select(); } }, 'Try another PIN code'), h('button.btn.primary', { onclick: () => go('#/consult') }, icon('video'), 'Online Consultation')))]));
    } catch (e) { out.replaceChildren(); err.show(e.message); }
  }
  pin.addEventListener('keydown', (e) => e.key === 'Enter' && search());
  if (pin.value.length === 6) search();
  return h('div', pageHead('Find a Clinic'), h('div.content', h('label.f', { style: { marginTop: 0 } }, 'Your PIN code'), h('div.row', pin, h('button.btn.primary', { onclick: search }, icon('search'), 'Search')), err, out));
}

const clinicCard = (c, pin) => h('div.card.col.gap8', h('div.row.between', h('b', c.name), h('span.badge.info', inr(c.fee))), h('div.small.muted', icon('pin'), ` ${c.address}, ${c.city} – ${c.pin}`),
  h('p.small', c.description), h('div.small.muted', c.hours), h('button.btn.primary.block', { onclick: () => go(`#/clinics/${c.id}`) }, 'Select clinic & slot'));

export async function clinicDetail({ params }) {
  const { clinic: c } = await api.get(`/directory/clinics/${params.id}`);
  const first = await api.get(`/directory/slots?kind=clinic&targetId=${c.id}`);
  const review = h('div');
  let slot = null;
  const picker = slotPicker({
    days: first.days, labelFn: timeLabel,
    loadSlots: async (day) => (await api.get(`/directory/slots?kind=clinic&targetId=${c.id}&day=${day}`)).slots,
    onPick: (s) => {
      slot = s;
      review.replaceChildren(s ? reviewCard({ title: 'Review appointment', lines: [['Clinic', c.name], ['When', new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })], ['Consultation fee', inr(c.fee)]], amount: c.fee, payload: { kind: 'clinic', targetId: c.id, slot: s }, note: 'Free cancellation until 4 hours before your appointment.' }) : '');
    },
  });
  return h('div', pageHead(c.name, { fallback: '#/clinics' }), h('div.content.col',
    h('div.card', h('p', c.description), h('div.small.muted', `${c.address}, ${c.city} – ${c.pin}`), h('div.small.muted', c.hours), h('div.small.muted', 'Fee: ' + inr(c.fee))),
    h('h3', 'Select appointment slot'), picker, review));
}
