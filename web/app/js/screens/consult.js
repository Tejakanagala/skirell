import { h, icon, inr, timeLabel } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, slotPicker } from '../components.js';
import { reviewCard } from '../booking-flow.js';

export async function consult() {
  const { items } = await api.get('/directory/doctors');
  return h('div', pageHead('Online Consultation'), h('div.content.col',
    h('p.muted', 'Video consult with a dermatologist from home.'),
    items.map((d) => h('div.card.col.gap8', h('div.row.between', h('div', h('b', d.name), h('div.small.muted', `${d.speciality} · ${d.experience} yrs`)), h('span.badge.info', inr(d.fee))),
      h('p.small', d.bio), h('div.small.muted', `⭐ ${d.rating} · ${d.languages}`), h('button.btn.primary.block', { onclick: () => go(`#/consult/${d.id}`) }, 'Book video consult'))),
    h('div.note', 'Online consultations are not for emergencies. If you have severe pain, swelling, fever or a rapidly spreading rash, visit a clinic or hospital immediately.')));
}

export async function consultDetail({ params }) {
  const { items } = await api.get('/directory/doctors');
  const d = items.find((x) => x.id === Number(params.id));
  if (!d) return go('#/consult');
  const first = await api.get(`/directory/slots?kind=consult&targetId=${d.id}`);
  const reason = h('textarea.t', { placeholder: 'Describe your concern, how long you’ve had it, and anything you’ve tried…', maxlength: 600 });
  const review = h('div');
  let slot = null;
  const draw = () => review.replaceChildren(slot ? reviewCard({ title: 'Review booking', lines: [['Doctor', d.name], ['When', new Date(slot).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })], ['Fee', inr(d.fee)]], amount: d.fee, payload: { kind: 'consult', targetId: d.id, slot, reason: reason.value }, note: 'You will get a reminder and a video link in My Bookings.' }) : '');
  reason.addEventListener('input', draw);
  const picker = slotPicker({ days: first.days, labelFn: timeLabel, loadSlots: async (day) => (await api.get(`/directory/slots?kind=consult&targetId=${d.id}&day=${day}`)).slots, onPick: (s) => { slot = s; draw(); } });
  return h('div', pageHead(d.name, { fallback: '#/consult' }), h('div.content.col',
    h('div.card', h('div.small.muted', d.speciality), h('p', d.bio), h('div.small.muted', `${d.experience} yrs · ⭐ ${d.rating} · ${d.languages}`)),
    h('h3', 'Select date & time'), picker, h('label.f', 'Reason for consultation'), reason, review));
}
