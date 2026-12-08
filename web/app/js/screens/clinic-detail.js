import { h, icon, inr, friendlySlot, timeLabel, empty, fmtSlot } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, slotPicker } from '../components.js';
import { reviewCard } from '../booking-flow.js';
import { journeyScene } from '../illustration.js';

export const directionsUrl = (t) => (t?.lat != null && t?.lng != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${t.lat},${t.lng}`
  : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([t?.name, t?.address, t?.city].filter(Boolean).join(', '))}`);
const stars = (r) => h('span', h('span', { style: { color: '#e0a321', fontWeight: 700 } }, '★ ' + r.toFixed(1)));

// ------------------------------------------------------------------ clinic details
export async function clinicDetail({ params }) {
  const { clinic: c, doctors, reviews } = await api.get(`/directory/clinics/${params.id}`);
  const book = (doctorId) => go(`#/clinics/${c.id}/book${doctorId ? `?doctor=${doctorId}` : ''}`);
  return h('div', pageHead(c.name, { fallback: '#/clinics' }),
    c.sample && h('div.testnote', { style: { margin: '0 16px 10px' } }, 'Demo listing – sample clinic, doctors and reviews for testing.'),
    h('div.dhero', { style: { '--h': c.hue ?? 280 } }, h('h1', c.name), h('div', [c.area, c.city].filter(Boolean).join(' · ')),
      h('div.row.mt8', { style: { flexWrap: 'wrap' } }, c.reviewCount ? h('span.pill', `★ ${c.rating.toFixed(1)} · ${c.reviewCount} review${c.reviewCount > 1 ? 's' : ''}`) : h('span.pill', 'No reviews yet'), h('span.pill', `${inr(c.fee)} consultation`), ...c.categories.map((x) => h('span.pill', x)))),
    h('div.dsec', h('div.card.flat.col.gap8', h('div', icon('pin'), ` ${c.address}, ${c.city} – ${c.pin}`), c.hours && h('div.small.muted', c.hours),
      c.phone && h('a.small', { href: `tel:${c.phone.replace(/[^+\d]/g, '')}` }, icon('phone'), ` ${c.phone}`),
      h('a.btn.small.ghost', { href: directionsUrl(c), target: '_blank', rel: 'noopener', style: { alignSelf: 'flex-start' } }, icon('nav'), 'Get directions'))),
    h('div.dsec', h('h3', 'About'), h('p', c.description || 'Skin care clinic.')),
    c.services.length > 0 && h('div.dsec', h('h3', 'Services'), h('div.pills', c.services.map((s) => h('span.pill', s)))),
    h('div.dsec', h('h3', 'Doctors'), doctors.length ? doctors.map((d) => h('div.docc', h('div.av', d.name.replace(/^Dr\.?\s*/i, '')[0]), h('div', { style: { flex: 1, minWidth: 0 } }, h('b', d.name), h('div.small.muted', [d.speciality, d.experience ? `${d.experience} yrs` : null].filter(Boolean).join(' · ')),
      h('div.small', d.nextSlot ? ['Next: ', h('b', friendlySlot(d.nextSlot))] : h('span.muted', 'No slots in the next 2 weeks'))), h('button.btn.small.primary', { disabled: !d.nextSlot, onclick: () => book(d.id) }, 'Book'))) : h('p.muted', 'Book directly with the clinic.')),
    h('div.dsec', h('h3', 'Availability'), c.nextSlot ? h('div.card.flat', h('div', 'Next available appointment'), h('b', { style: { fontSize: '17px' } }, friendlySlot(c.nextSlot)), h('div.small.muted.mt8', 'Choose your doctor and time on the next step.')) : h('div.card.flat.muted', 'No appointments open in the next 2 weeks. Check again soon or try another clinic.')),
    h('div.dsec', h('h3', 'Reviews'), reviews.length ? h('div.card.flat', reviews.map((r) => h('div.rev', h('div.row.between', h('b', r.author || 'Customer'), stars(r.rating)), r.body && h('p.small', { style: { margin: '4px 0 0' } }, r.body)))) : h('p.muted', 'No reviews yet.')),
    h('div.cta-bar', h('button.btn.primary.block', { disabled: !c.nextSlot, onclick: () => book() }, c.nextSlot ? `Book appointment · ${inr(c.fee)}` : 'No slots available')));
}

// ------------------------------------------------------------------ doctor → time → review & pay
export async function clinicBook({ params, query }) {
  const { clinic: c, doctors } = await api.get(`/directory/clinics/${params.id}`);
  const first = await api.get(`/directory/slots?kind=clinic&targetId=${c.id}`);
  const st = { doctor: doctors.find((d) => String(d.id) === query.doctor)?.id ?? (doctors.length === 1 ? doctors[0].id : null), slot: null };
  const steps = h('div.stepper'), docBox = h('div.dsec'), slotBox = h('div.dsec'), reviewBox = h('div.dsec');
  const needsDoctor = doctors.length > 0;

  function drawSteps() {
    const s1 = !needsDoctor || st.doctor, s2 = !!st.slot;
    steps.replaceChildren(...(needsDoctor ? [h('span' + (s1 ? '.ok' : '.on'), '1 · Doctor')] : []), h('span' + (s2 ? '.ok' : s1 ? '.on' : ''), `${needsDoctor ? 2 : 1} · Time`), h('span' + (s2 ? '.on' : ''), `${needsDoctor ? 3 : 2} · Pay`));
  }
  function drawDoctors() {
    if (!needsDoctor) { docBox.replaceChildren(); return; }
    docBox.replaceChildren(h('h3', 'Choose your doctor'), ...doctors.map((d) => h('button.docopt' + (st.doctor === d.id ? '.on' : ''), { 'data-doctor': d.id, onclick: () => { st.doctor = d.id; st.slot = null; drawAll(); } },
      h('div.av', { style: { width: '42px', height: '42px', borderRadius: '50%', background: 'var(--pill)', display: 'grid', placeItems: 'center', fontWeight: 700, color: 'var(--brand2)', flex: 'none' } }, d.name.replace(/^Dr\.?\s*/i, '')[0]),
      h('div', { style: { flex: 1 } }, h('b', d.name), h('div.small.muted', d.speciality), h('div.small', d.nextSlot ? `Next: ${friendlySlot(d.nextSlot)}` : 'No slots soon')))));
  }
  function drawSlots() {
    if (needsDoctor && !st.doctor) { slotBox.replaceChildren(); return; }
    const dq = st.doctor ? `&doctorId=${st.doctor}` : '';
    slotBox.replaceChildren(h('h3', 'Pick a time'), slotPicker({ days: first.days, labelFn: timeLabel,
      loadSlots: async (day) => (await api.get(`/directory/slots?kind=clinic&targetId=${c.id}&day=${day}${dq}`)).slots,
      onPick: (s) => { st.slot = s; drawReview(); drawSteps(); } }));
  }
  function drawReview() {
    if (!st.slot) { reviewBox.replaceChildren(); return; }
    const doc = doctors.find((d) => d.id === st.doctor);
    reviewBox.replaceChildren(reviewCard({ title: 'Review & pay', lines: [['Clinic', c.name], doc && ['Doctor', doc.name], ['When', new Date(st.slot).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })], ['Consultation fee', inr(c.fee)]].filter(Boolean),
      amount: c.fee, payload: { kind: 'clinic', targetId: c.id, doctorId: st.doctor || undefined, slot: st.slot }, note: 'Free cancellation until 4 hours before your appointment.' }));
  }
  function drawAll() { drawSteps(); drawDoctors(); drawSlots(); drawReview(); }
  drawAll();
  return h('div', pageHead(`Book · ${c.name}`, { fallback: `#/clinics/${c.id}` }), steps, docBox, slotBox, reviewBox, h('div', { style: { height: '24px' } }));
}

// ------------------------------------------------------------------ confirmation: avatar arrives at the clinic
export async function clinicBooked({ params }) {
  const [{ booking: b }, cfg, prof] = await Promise.all([api.get(`/bookings/${params.id}`), api.get('/payments/config').catch(() => ({})), api.get('/skin/profile').catch(() => ({}))]);
  if (b.kind !== 'clinic' || b.status !== 'confirmed') {
    return h('div', pageHead('Booking', { fallback: '#/bookings' }), h('div.content', empty('⏳', 'Booking not confirmed yet', b.status === 'pending_payment' ? 'Your payment is still pending. Your slot is held for a few minutes.' : 'Check My Bookings for the latest status.', h('button.btn.primary.mt12', { onclick: () => go('#/bookings') }, 'Open My Bookings'))));
  }
  const t = b.target || {};
  const scene = journeyScene({ mode: 'arrive', compact: true, avatar: prof.profile?.avatar || null, label: 'Illustration: you arrive at the clinic' });
  return h('div', pageHead('Booking confirmed', { fallback: '#/bookings' }),
    h('div', { style: { padding: '0 16px' } }, scene),
    h('div.dsec', { style: { textAlign: 'center' } }, h('h1', 'You’re booked! 🎉'), h('p.muted', { style: { margin: '2px 0 0' } }, `See you at ${t.name}`)),
    h('div.dsec', h('div.card.col.gap8', { 'data-testid': 'appointment' },
      h('div.small.muted', 'Appointment'), h('b', { style: { fontSize: '19px' } }, fmtSlot(b.slot)),
      t.doctor && h('div', icon('user'), ` ${t.doctor}`), h('div', icon('pin'), ` ${t.name}${t.address ? `, ${t.address}` : ''}${t.city ? `, ${t.city}` : ''}`),
      h('div.small.muted', `Ref ${b.ref} · ${inr(b.amount)} paid`), cfg.gateway === 'mock' && h('div.testnote', 'Test booking – no real payment was taken.')),
      h('a.btn.primary.block.mt12', { 'data-testid': 'directions', href: directionsUrl(t), target: '_blank', rel: 'noopener' }, icon('nav'), 'Get directions'),
      h('div.row.mt12', h('button.btn.ghost.grow', { onclick: () => go('#/bookings') }, 'My Bookings'), h('button.btn.ghost.grow', { onclick: () => go('#/') }, 'Home')),
      h('p.small.muted.center.mt12', 'Free cancellation until 4 hours before your appointment, from My Bookings.')));
}
