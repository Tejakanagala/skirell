import { h, icon, toast, inr, ring } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, selfiePicker, errBox, withBusy, analysisCard, uploadAnalysis, consentBox } from '../components.js';
import { avatarEl, HAIR_STYLES, HAIR_COLORS } from '../avatar.js';
import { pay } from '../pay.js';
import { cart } from '../cart.js';

let wiz = null;
const freshWiz = () => ({ step: 'quiz', qi: 0, answers: {}, skin: null, photo: {}, analysis: null, concerns: {}, details: { sunscreen: 'sometimes', budget: 'mid', using: '', actives: '', allergies: '', pregnant: false }, avatar: null, pkg: 'glow' });
const STEPS = ['quiz', 'type', 'photo', 'concerns', 'extreme', 'details', 'avatar', 'package'];
const LABEL = { quiz: 'Skin type', type: 'Skin type', photo: 'Selfie', concerns: 'Concerns', extreme: 'Advice', details: 'Routine', avatar: 'Avatar', package: 'Package' };

export async function curate({ query }) {
  if (!wiz || !query.resume) {
    wiz = freshWiz();
    if (query.fast) {
      const [{ profile }, { analysis }] = await Promise.all([api.get('/skin/profile'), api.get('/skin/analysis/latest')]);
      if (profile?.skinType && analysis) {
        wiz.skin = { label: profile.label, skinType: profile.skinType, sensitive: profile.sensitive };
        wiz.analysis = analysis;
        wiz.concerns = Object.fromEntries(analysis.concerns.map((c) => [c.name, c.severity]));
        wiz.step = analysis.concerns.length ? 'details' : 'concerns';
      } else if (analysis && !profile?.skinType) wiz.step = 'quiz';
    }
  }
  const root = h('div');
  const draw = async () => {
    const idx = Math.max(0, STEPS.indexOf(wiz.step));
    root.replaceChildren(
      pageHead('Curate Your Skin', { fallback: '#/' }),
      h('div.content', h('div.row.between.small.muted', h('span', LABEL[wiz.step]), h('span', `Step ${Math.min(idx + 1, 7)} of 7`)), h('div.progress.mt8', h('i', { style: { width: `${((idx + 1) / 8) * 100}%` } })), h('div.mt16', await views[wiz.step]())));
    window.scrollTo(0, 0);
  };
  const next = (s) => { wiz.step = s; draw(); };

  const views = {
    async quiz() {
      const { questions } = await api.get('/skin/quiz');
      const q = questions[wiz.qi];
      return h('div.col', h('h2', q.text), q.options.map((o, i) => h('button.opt' + (wiz.answers[q.id] === i ? '.on' : ''), { onclick: async () => {
        wiz.answers[q.id] = i;
        if (wiz.qi < questions.length - 1) { wiz.qi++; draw(); } else {
          try { wiz.skin = await api.post('/skin/type', { answers: wiz.answers }); next('type'); } catch (e) { toast(e.message, 'bad'); }
        }
      } }, o)),
      h('div.row.between', wiz.qi > 0 ? h('button.linkbtn', { onclick: () => { wiz.qi--; draw(); } }, '← Previous') : h('span'), h('span.small.muted', `Question ${wiz.qi + 1} of ${questions.length}`)));
    },
    type() {
      const t = wiz.skin;
      const blurb = { oily: 'Your skin produces extra oil. Lightweight, oil-free products work best.', dry: 'Your skin needs extra moisture and barrier support.', normal: 'Your skin is fairly balanced. Focus on protection and maintenance.', combination: 'Oily T-zone with drier cheeks. Balanced, lightweight hydration works well.' }[t.skinType];
      return h('div.col', h('div.card.center', h('div.small.muted', 'Your estimated skin type'), h('h1', { style: { margin: '6px 0' } }, t.label), h('p.muted', blurb), t.sensitive && h('p.small', 'We’ll pick gentle, fragrance-free options for your sensitive skin.')),
        h('button.btn.primary.block', { onclick: () => next('photo') }, 'Continue – upload face photo'));
    },
    async photo() {
      const err = errBox();
      if (!wiz.analysis) {
        const latest = await api.get('/skin/analysis/latest');
        if (latest.count > 0) wiz.analysis = latest.analysis; // already analysed → reuse (a new check is a paid re-check)
      }
      if (wiz.analysis) return h('div.col', h('p.muted', 'We’ll use your latest skin analysis.'), analysisCard(wiz.analysis, { compact: true }), h('button.btn.primary.block', { onclick: () => next('concerns') }, 'Continue'),
        h('button.btn.ghost.block', { onclick: () => go('#/analysis') }, 'Take a new selfie (paid re-check)'));
      const st = await api.get('/skin/analysis/status');
      const btn = h('button.btn.primary.block', { disabled: !wiz.photo.result, onclick: () => withBusy(btn, async () => {
        try { wiz.analysis = (await uploadAnalysis(wiz.photo, wiz.photo.consent)).analysis; next('concerns'); } catch (e) { err.show(e.message); }
      }) }, 'Continue');
      return h('div.col', h('h2', 'Upload a face photo'), h('span.badge.ok', { style: { alignSelf: 'flex-start' } }, '🎁 Your first analysis is free'), selfiePicker(wiz.photo, () => { btn.disabled = false; }), consentBox(wiz.photo, st), err, btn);
    },
    concerns() {
      const err = errBox();
      const box = h('div.col');
      const SEV = ['Mild', 'Moderate', 'Severe', 'Extreme'];
      let list = null;
      const drawList = () => box.replaceChildren(...list.map((c) => h('div.card.flat', h('div.row.between', h('b', c), wiz.concerns[c] ? h('button.linkbtn', { onclick: () => { delete wiz.concerns[c]; drawAll(); } }, 'Remove') : null),
        h('div.pills.mt8', SEV.map((s) => h('button.pill' + (wiz.concerns[c] === s ? '.on' : ''), { onclick: () => { wiz.concerns[c] = s; drawAll(); } }, s))))));
      const names = ['Acne', 'Dark spots', 'Pigmentation', 'Dullness', 'Dryness', 'Uneven texture', 'Redness', 'Open pores', 'Fine lines', 'Dark circles', 'Barrier damage', 'Hair fall', 'Dandruff'];
      const picker = h('div.pills');
      const drawAll = () => {
        picker.replaceChildren(...names.map((n) => h('button.pill' + (wiz.concerns[n] ? '.on' : ''), { onclick: () => { if (wiz.concerns[n]) delete wiz.concerns[n]; else wiz.concerns[n] = 'Moderate'; drawAll(); } }, n)));
        list = Object.keys(wiz.concerns); drawList();
      };
      drawAll();
      const btn = h('button.btn.primary.block', { onclick: () => withBusy(btn, async () => {
        err.show('');
        try {
          const concerns = Object.entries(wiz.concerns).map(([name, severity]) => ({ name, severity }));
          wiz.analysis = (await api.put(`/skin/analysis/${wiz.analysis.id}/concerns`, { concerns })).analysis;
          next(wiz.analysis.extreme ? 'extreme' : 'details');
        } catch (e) { err.show(e.message); }
      }) }, 'Continue');
      return h('div.col', h('h2', 'What would you like to improve?'), h('p.muted.small', 'Tap your concerns, then rate how severe each one is. Skip if none.'), picker, box, err, btn);
    },
    extreme() {
      const ex = wiz.analysis.concerns.filter((c) => c.severity === 'Extreme').map((c) => c.name);
      return h('div.col', h('div.card', { style: { background: 'var(--badbg)' } }, h('h2', 'We recommend seeing a dermatologist'), h('p', `You rated ${ex.join(', ')} as Extreme. Severe concerns are best assessed in person or by video by a doctor before starting a routine.`)),
        h('button.btn.primary.block', { onclick: () => go('#/clinics') }, icon('clinic'), 'Find a Clinic'),
        h('button.btn.primary.block', { onclick: () => go('#/consult') }, icon('video'), 'Online Consultation'),
        h('button.btn.ghost.block', { onclick: () => next('details') }, 'Continue with my plan anyway'));
    },
    async details() {
      const { profile } = await api.get('/skin/profile');
      if (profile?.routineDetails) Object.assign(wiz.details, profile.routineDetails);
      const d = wiz.details, err = errBox();
      const using = h('textarea.t', { placeholder: 'e.g. Face wash, moisturiser, sunscreen…', maxlength: 300 }, d.using || '');
      const actives = h('input.t', { value: d.actives || '', placeholder: 'e.g. retinol, glycolic acid, none', maxlength: 200 });
      const allergies = h('input.t', { value: d.allergies || '', placeholder: 'e.g. fragrance, nuts, none', maxlength: 200 });
      const sel = (key, opts) => h('div.pills', opts.map(([v, l]) => h('button.pill' + (d[key] === v ? '.on' : ''), { onclick: (e) => { d[key] = v; e.target.parentNode.querySelectorAll('.pill').forEach((p) => p.classList.remove('on')); e.target.classList.add('on'); } }, l)));
      const preg = h('input', { type: 'checkbox', checked: !!d.pregnant, onchange: (e) => { d.pregnant = e.target.checked; } });
      const btn = h('button.btn.primary.block.mt16', { onclick: () => withBusy(btn, async () => {
        d.using = using.value; d.actives = actives.value; d.allergies = allergies.value;
        try { await api.put('/skin/routine-details', d); next('avatar'); } catch (e) { err.show(e.message); }
      }) }, 'Continue');
      return h('div', h('h2', 'Your current routine'), h('label.f', 'What do you use now?'), using, h('label.f', 'Strong actives you use (retinol, acids…)'), actives, h('label.f', 'Known allergies / sensitivities'), allergies,
        h('label.f', 'Sunscreen use'), sel('sunscreen', [['daily', 'Daily'], ['sometimes', 'Sometimes'], ['never', 'Never']]),
        h('label.f', 'Budget'), sel('budget', [['low', 'Value'], ['mid', 'Mid'], ['high', 'Premium']]),
        h('label.f.row', preg, 'I am pregnant or breastfeeding'), err, btn);
    },
    avatar() {
      const a = wiz.analysis;
      wiz.avatar ??= { tone: a.tone || '#d9a98f', hair: 0, hairColor: HAIR_COLORS[0], markers: a.concerns.map((c) => c.name) };
      const prev = h('div.avatar', { style: { width: '170px', height: '170px', margin: '0 auto', borderRadius: '24px' } });
      const redraw = () => { prev.replaceChildren(avatarEl(wiz.avatar)); };
      redraw();
      const err = errBox();
      const btn = h('button.btn.primary.block', { onclick: () => withBusy(btn, async () => {
        try { await api.put('/skin/avatar', wiz.avatar); next('package'); } catch (e) { err.show(e.message); }
      }) }, 'Looks good – choose package');
      return h('div.col', h('h2', 'Your avatar'), h('p.muted.small', 'Generated from your skin tone and the concerns you picked. It appears on your Home screen.'), prev,
        h('div.pills', { style: { justifyContent: 'center' } }, HAIR_STYLES.map((n, i) => h('button.pill' + (wiz.avatar.hair === i ? '.on' : ''), { onclick: (e) => { wiz.avatar.hair = i; e.target.parentNode.querySelectorAll('.pill').forEach((p) => p.classList.remove('on')); e.target.classList.add('on'); redraw(); } }, n))),
        h('div.row', { style: { justifyContent: 'center' } }, HAIR_COLORS.map((c) => h('button', { 'aria-label': 'Hair colour ' + c, style: { width: '30px', height: '30px', borderRadius: '50%', border: wiz.avatar.hairColor === c ? '3px solid var(--brand)' : '2px solid #fff', background: c, cursor: 'pointer' }, onclick: (e) => { wiz.avatar.hairColor = c; e.target.parentNode.querySelectorAll('button').forEach((b) => { b.style.border = '2px solid #fff'; }); e.target.style.border = '3px solid var(--brand)'; redraw(); } }))),
        err, btn);
    },
    async package() {
      const { packages } = await api.get('/plan/packages');
      const err = errBox();
      const list = h('div.col');
      const drawList = () => list.replaceChildren(...packages.map((p) => h('button.pkg' + (wiz.pkg === p.id ? '.on' : ''), { onclick: () => { wiz.pkg = p.id; drawList(); } },
        p.popular && h('span.pop', 'Most popular'), h('div.row.between', h('b', `${p.name} · ${p.weeks} weeks`), h('b', inr(p.price))), h('div.small.muted', p.tagline), h('ul', p.features.map((f) => h('li', f))))));
      drawList();
      const btn = h('button.btn.primary.block', { onclick: () => withBusy(btn, async () => {
        err.show('');
        try {
          const co = await api.post('/plan/checkout', { package: wiz.pkg });
          const res = await pay('package', co.refId);
          if (res?.ok) { toast('Payment successful', 'ok'); go('#/curate/plan'); } else err.show('Payment was not completed. You can retry.');
        } catch (e) { err.show(e.message); }
      }) }, 'Pay & build my plan');
      return h('div.col', h('h2', 'Choose your package'), list, err, btn, h('p.small.muted.center', 'Secure payment via Razorpay (UPI, cards, netbanking, wallets).'));
    },
  };
  await draw();
  return root;
}

// Recommended products + daily routine, then Save My Plan
export async function planResult() {
  const { plan } = await api.get('/plan');
  if (!plan) return go('#/curate');
  const prods = [...new Map(plan.steps.filter((s) => s.product).map((s) => [s.product.id, s.product])).values()];
  const err = errBox();
  const btn = h('button.btn.primary.block', { onclick: () => withBusy(btn, async () => {
    try { await api.post('/plan/save'); toast('Plan saved to Home', 'ok'); go('#/'); } catch (e) { err.show(e.message); }
  }) }, plan.saved ? 'Go to Home' : 'Save My Plan');
  return h('div', pageHead('Your plan is ready', { fallback: '#/' }),
    h('div.content.col',
      h('div.card.center', h('div', { style: { fontSize: '34px' } }, '🎉'), h('h2', `${plan.packageName} plan · ${plan.weeks} weeks`), h('p.muted', 'Built from your skin type, analysis and concerns.')),
      h('h3', 'Recommended products'),
      prods.length ? prods.map((p) => productRow(p)) : h('p.muted', 'No products matched right now.'),
      h('h3', 'Your daily routine'), routineList(plan.steps), err, btn));
}
export const productRow = (p) => h('div.card.flat.item', h('div.thumb', { style: { '--h': p.hue } }, '🧴'), h('div.grow', h('div.small.muted', p.brand), h('b', p.name), h('div.small', `${p.size} · ${inr(p.price)}`)),
  p.stock > 0 ? h('button.btn.small', { onclick: () => { cart.add(p.id); toast('Added to cart', 'ok'); } }, 'Add') : h('span.badge.warn', 'Out of stock'));
export const routineList = (steps) => h('div.col', ['AM', 'PM', 'WEEKLY'].map((w) => steps.some((s) => s.when === w) && h('div.card.flat', h('b', w === 'AM' ? '☀️ Morning' : w === 'PM' ? '🌙 Evening' : '🗓 Weekly'),
  steps.filter((s) => s.when === w).map((s) => h('div.mt8', h('div', h('b', s.title), s.product && h('span.muted', ` · ${s.product.name}`)), h('div.small.muted', s.how))))));
