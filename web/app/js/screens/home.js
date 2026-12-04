import { h, icon, fmtSlot } from '../ui.js';
import { api, session } from '../api.js';
import { go } from '../router.js';
import { analysisCard } from '../components.js';
import { avatarEl } from '../avatar.js';

const TILES = [
  ['Find a Clinic', 'Book a dermatologist near you', 'clinic', '#/clinics', '#f1e1ea'],
  ['Curate Your Skin', 'Get a routine built for you?', 'sparkle', '#/curate', '#efe3f7'],
  ['Shop Products', 'Matched to your skin', 'bag', '#/shop', '#f6e3dc'],
  ['Ingredient Check', 'Is this product safe for you?', 'flask', '#/ingredients', '#f5e7c8'],
  ['PMU Bookings', 'Permanent makeup studios', 'brush', '#/pmu', '#f1dce3'],
  ['My Plan', 'Your routine and check-ins', 'layers', '#/plan', '#ecdcf1'],
];

export const adBanner = (ad) => h('button.adbanner', { style: { '--h': ad.hue ?? 280 }, onclick: () => ad.link && go(ad.link) }, h('small', 'Sponsored'), h('b', ad.title), ad.subtitle && h('span', ad.subtitle));

function tile([title, desc, ic, href, tint], wide) {
  return h('button.svc' + (wide ? '.wide' : ''), { style: { '--tint': tint, '--blob': tint }, onclick: () => go(href) },
    h('span.ic', icon(ic)), h('span.tx', h('b', title), h('span.d', desc)), icon('chev', 'chev'));
}
const services = () => h('div', { style: { marginTop: '18px' } },
  h('h2.section-title', 'Our Services'), h('div.section-sub', 'Personalised skin, hair & Aesthetic solutions for your goals'),
  h('div.svc-grid', TILES.map((t) => tile(t)), tile(['Online Consultation', 'Video consult with a dermatologist', 'video', '#/consult', '#f1dfe0'], true)));

export async function home() {
  if (!session.token) return guestHome();
  const d = await api.get('/home');
  session.user = d.user;
  const first = (d.user.name || '').split(' ')[0] || 'there';
  const avatar = h('div.avatar', d.avatar ? avatarEl(d.avatar) : (d.user.name || '🙂')[0].toUpperCase());
  const root = h('div');
  root.append(
    h('div.hello', avatar,
      h('div.grow', h('h2', `Hello, ${first} 👋`), h('div.sub', 'Let’s check your skin today')),
      h('button.btn.ghost.small', { onclick: () => go('#/analysis') }, icon('camera'), 'Update Selfie')));
  const body = h('div.content');
  if (d.analysis) {
    body.append(analysisCard(d.analysis, { onBuild: () => go('#/curate?fast=1') }),
      h('div.row.mt8', h('button.btn.ghost.small.grow', { onclick: () => go(`#/analysis/report/${d.analysis.id}`) }, icon('clipboard'), 'Full face report'),
        d.analysisCount > 1 ? h('button.btn.ghost.small.grow', { onclick: () => go('#/progress') }, icon('layers'), 'Progress & compare') : h('button.btn.ghost.small.grow', { onclick: () => go('#/analysis') }, icon('camera'), 'Re-check & compare')));
  }
  else body.append(h('div.card.hero-cta', h('div', { style: { fontSize: '34px' } }, '✨'), h('h2', 'Get your skin analysis'), h('p.muted', 'Take a quick selfie to get your Skin Health Score, key findings and focus areas.'), h('button.btn.primary.mt12', { onclick: () => go('#/analysis') }, icon('camera'), 'Get Your Analysis')));

  for (const ad of d.ads || []) body.append(adBanner(ad));
  if (d.hasUnsavedPlan) body.append(h('div.card.mt12', h('div.row', h('span', { style: { fontSize: '26px' } }, '🎉'), h('div.grow', h('b', 'Your plan is ready'), h('div.small.muted', 'Save it to show it on Home')), h('button.btn.primary.small', { onclick: () => go('#/curate/plan') }, 'View'))));
  if (d.plan) {
    const t = d.plan.today, pct = t.total ? Math.round((t.done.length / t.total) * 100) : 0;
    body.append(h('button.card.mt12', { style: { width: '100%', textAlign: 'left', cursor: 'pointer' }, onclick: () => go('#/plan') },
      h('div.row.between', h('b', `My Plan · Week ${d.plan.weekNo}/${d.plan.weeks}`), h('span.pill', icon('flame'), `${d.plan.streak}-day streak`)),
      h('div.progress.mt8', h('i', { style: { width: pct + '%' } })),
      h('div.small.muted.mt8', t.completed ? 'All steps done today 🎉' : `${t.done.length} of ${t.total} steps done today · tap to check off`)));
  }
  if (d.nextBooking) body.append(h('button.card.mt12', { style: { width: '100%', textAlign: 'left', cursor: 'pointer' }, onclick: () => go('#/bookings') },
    h('div.small.muted', d.nextBooking.status === 'pending_acceptance' ? 'Awaiting artist acceptance' : 'Next appointment'), h('b', d.nextBooking.title), h('div.small', fmtSlot(d.nextBooking.slot))));
  body.append(services());
  root.append(body);
  return root;
}

function guestHome() {
  const root = h('div');
  root.append(h('div.hello', h('div.avatar', '🙂'), h('div.grow', h('h2', 'Hello 👋'), h('div.sub', 'Let’s check your skin today')), h('button.btn.primary.small', { onclick: () => go('#/login') }, 'Log in')));
  root.append(h('div.content',
    h('div.card.hero-cta', h('div', { style: { fontSize: '34px' } }, '✨'), h('h2', 'Know your skin'), h('p.muted', 'Get a personalised Skin Health Score, a routine built for you, matched products and dermatologists near you.'),
      h('button.btn.primary.mt12', { onclick: () => go('#/analysis') }, 'Get Your Analysis')),
    services()));
  return root;
}
