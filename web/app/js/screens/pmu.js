import { h, icon, inr, timeLabel, empty, spinner, toast } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, slotPicker, errBox, withBusy } from '../components.js';
import { reviewCard } from '../booking-flow.js';

// PIN + service → auto-match artist → accept/next → slot → authorize payment (charged only after artist accepts)
export async function pmu() {
  const { items: services } = await api.get('/directory/pmu/services');
  const st = { pin: localStorage.getItem('skirell.pin') || '', serviceId: null, exclude: [], artist: null, slot: null };
  const root = h('div');
  const body = h('div.content.col');
  root.append(pageHead('PMU Booking', { fallback: '#/' }), body);

  const stepSearch = () => {
    const err = errBox();
    const pin = h('input.t', { inputmode: 'numeric', maxlength: 6, placeholder: 'PIN code', value: st.pin });
    const btn = h('button.btn.primary.block.mt16', { onclick: () => withBusy(btn, async () => {
      err.show('');
      if (!/^[1-9]\d{5}$/.test(pin.value)) return err.show('Enter a valid 6-digit PIN code');
      if (!st.serviceId) return err.show('Select a PMU service');
      st.pin = pin.value; localStorage.setItem('skirell.pin', st.pin); st.exclude = [];
      await match(err);
    }) }, 'Find an artist');
    body.replaceChildren(h('label.f', { style: { marginTop: 0 } }, 'Your PIN code'), pin, h('label.f', 'Select service'),
      ...services.map((s) => h('button.opt' + (st.serviceId === s.id ? '.on' : ''), { onclick: (e) => { st.serviceId = s.id; stepSearch(); } }, h('div.grow', h('b', s.name), h('div.small.muted', s.description), h('div.small.muted', `${s.duration_min} min`)), h('b', inr(s.price)))),
      err, btn);
  };
  async function match(err) {
    const r = await api.get(`/directory/pmu/match?pin=${st.pin}&serviceId=${st.serviceId}&exclude=${st.exclude.join(',')}`);
    if (!r.artist) {
      body.replaceChildren(empty('🔎', st.exclude.length ? 'No more eligible artists' : 'No eligible artist available', 'Change your PIN code or service and try again.', h('button.btn.primary.mt12', { onclick: stepSearch }, 'Change PIN code or service')));
      return;
    }
    st.artist = r.artist; st.service = r.service;
    stepArtist(r.remaining);
  }
  const stepArtist = (remaining) => {
    const a = st.artist;
    body.replaceChildren(h('p.muted.small', 'We matched you with the best-rated artist near you.'),
      h('div.card.col.gap8', h('div.row.between', h('b', a.name), h('span.badge.ok', `⭐ ${a.rating}`)), h('div', a.studio), h('div.small.muted', a.studio_address), h('div.small.muted', `${a.experience} yrs experience`), h('p.small', a.bio), h('span.pill', `${st.service.name} · ${inr(st.service.price)}`)),
      h('h3', 'Continue with this artist?'),
      h('button.btn.primary.block', { onclick: stepSlot }, 'Yes, continue'),
      h('button.btn.ghost.block', { onclick: async () => { st.exclude.push(a.id); try { await match(); } catch (e) { toast(e.message, 'bad'); } } }, remaining ? 'No, show next artist' : 'No, look for another'),
      h('button.linkbtn', { onclick: stepSearch }, '← Change PIN code or service'));
  };
  async function stepSlot() {
    const a = st.artist;
    const first = await api.get(`/directory/slots?kind=pmu&targetId=${a.id}`);
    const review = h('div');
    const picker = slotPicker({ days: first.days, labelFn: timeLabel, loadSlots: async (day) => (await api.get(`/directory/slots?kind=pmu&targetId=${a.id}&day=${day}`)).slots,
      onPick: (s) => { st.slot = s; review.replaceChildren(s ? reviewCard({ title: 'Review & authorize payment', lines: [['Artist', a.name], ['Studio', `${a.studio}, ${a.studio_address}`], ['Service', st.service.name], ['When', new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })]], amount: st.service.price, cta: `Authorize ${inr(st.service.price)} & send request`, payload: { kind: 'pmu', targetId: a.id, serviceId: st.service.id, slot: s }, note: 'Your card/UPI is only authorized now. You are charged ONLY if the artist accepts your request. If they decline or do not respond in time, the hold is released.' }) : ''); } });
    body.replaceChildren(h('h3', `Pick a slot with ${a.name}`), picker, review, h('button.linkbtn', { onclick: () => stepArtist(0) }, '← Back'));
  }
  stepSearch();
  return root;
}
