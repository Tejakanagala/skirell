import { h, icon, sheet } from './ui.js';
import { api, session, setUnauthHandler } from './api.js';
import { route, startRouter, go } from './router.js';
import { cart } from './cart.js';
import { login, register, forgot } from './screens/auth.js';
import { home } from './screens/home.js';
import { analysis, analysisReport, progress, compare } from './screens/analysis.js';
import { curate, planResult } from './screens/curate.js';
import { myPlan } from './screens/plan.js';
import { clinics } from './screens/clinics.js';
import { clinicDetail, clinicBook, clinicBooked } from './screens/clinic-detail.js';
import { consult, consultDetail } from './screens/consult.js';
import { pmu } from './screens/pmu.js';
import { bookings } from './screens/bookings.js';
import { shop, product, cartScreen, checkout, orderDone, orders } from './screens/shop.js';
import { icLabel, icBarcode } from './screens/ingredient-capture.js';
import { icHome, icManual, icSearch, icReview, icResult, icHistory, icHistoryItem, icSaved } from './screens/ingredients.js';
import { portal } from './screens/portal.js';
import { notifications, profile } from './screens/misc.js';

// Any protected action → login → back to the originally tapped option (next=…)
const P = { auth: true };
route('/', home);
route('/login', login, { hideTabs: true });
route('/register', register, { hideTabs: true });
route('/forgot', forgot, { hideTabs: true });
route('/analysis', analysis, P);
route('/analysis/result', analysisReport, P);
route('/analysis/report/:id', analysisReport, P);
route('/progress', progress, P);
route('/compare', compare, P);
route('/curate', curate, P);
route('/curate/plan', planResult, P);
route('/plan', myPlan, P);
route('/clinics', clinics, P);
route('/clinics/:id', clinicDetail, P);
route('/clinics/:id/book', clinicBook, P);
route('/clinic-booked/:id', clinicBooked, P);
route('/consult', consult, P);
route('/consult/:id', consultDetail, P);
route('/pmu', pmu, P);
route('/bookings', bookings, P);
route('/shop', shop, P);
route('/shop/product/:id', product, P);
route('/cart', cartScreen, P);
route('/checkout', checkout, P);
route('/order-done/:id', orderDone, P);
route('/orders', orders, P);
// Ingredient Check: open to guests (server enforces limits); history/saved need a login
route('/ingredients', icHome);
route('/ingredients/manual', icManual);
route('/ingredients/search', icSearch);
route('/ingredients/label', icLabel);
route('/ingredients/barcode', icBarcode);
route('/ingredients/review', icReview);
route('/ingredients/result', icResult);
route('/ingredients/history', icHistory, P);
route('/ingredients/history/:id', icHistoryItem, P);
route('/ingredients/saved', icSaved, P);
route('/portal', portal, P);
route('/notifications', notifications, P);
route('/profile', profile, P);

setUnauthHandler(() => go(`#/login?next=${encodeURIComponent(location.hash)}`));

// ---- bottom tab bar ----
const tabs = [['#/', 'Home', 'home'], ['#/bookings', 'My Bookings', 'calendar'], ['#/portal', 'Clinic Portal', 'portal']];
function drawTabs() {
  const cur = location.hash.split('?')[0] || '#/';
  document.getElementById('tabbar').replaceChildren(...tabs.map(([href, label, ic]) => h('a' + (cur === href || (href !== '#/' && cur.startsWith(href)) ? '.on' : ''), { href }, icon(ic), label)));
}
document.addEventListener('routed', () => { drawTabs(); drawTop(); });

// ---- top bar (hamburger · logo · bell) rendered on Home only ----
let unread = 0;
async function refreshBadge() {
  if (!session.token) { unread = 0; return; }
  try { unread = (await api.get('/home')).unread; } catch { unread = 0; }
}
function drawTop() {
  document.getElementById('topbar')?.remove();
  const onHome = (location.hash || '#/') === '#/' || location.hash === '';
  if (!onHome) return;
  const bar = h('div.topbar#topbar',
    h('button.iconbtn', { 'aria-label': 'Menu', onclick: openDrawer }, icon('menu')),
    h('div.brand', h('div.w', h('span', { style: { display: 'block', fontSize: '12px', opacity: .6, marginBottom: '-2px' } }, '🌿'), 'SKIRELL'), h('div.s', 'SKIN · HAIR · AESTHETICS')),
    h('button.iconbtn', { 'aria-label': 'Notifications', onclick: () => go(session.token ? '#/notifications' : '#/login?next=%23%2Fnotifications') }, icon('bell'), unread ? h('span.dot', unread > 9 ? '9+' : unread) : null));
  document.getElementById('view').before(bar);
}
function openDrawer() {
  const ov = document.getElementById('overlay');
  const close = () => { ov.replaceChildren(); };
  const link = (href, ic, label) => h('a', { href, onclick: close }, icon(ic), label);
  const u = session.user;
  ov.replaceChildren(h('div.scrim', { style: { alignItems: 'stretch', justifyContent: 'flex-start' }, onclick: (e) => e.target.classList.contains('scrim') && close() },
    h('div.drawer', h('div.brand', { style: { textAlign: 'left', margin: '0 0 14px 10px' } }, h('div.w', 'SKIRELL'), h('div.s', 'SKIN · HAIR · AESTHETICS')),
      session.token ? [h('div.small.muted', { style: { margin: '0 10px 8px' } }, u?.name ? `${u.name} · +91 ${u.mobile}` : 'Signed in'), link('#/profile', 'user', 'Profile'), link('#/plan', 'layers', 'My Plan'), link('#/progress', 'sparkle', 'My Progress'), link('#/bookings', 'calendar', 'My Bookings'), link('#/orders', 'orders', 'My Orders'), link('#/cart', 'cart', `Cart${cart.count() ? ` (${cart.count()})` : ''}`),
        h('button.m', { onclick: () => { close(); session.set(null); session.user = null; document.dispatchEvent(new CustomEvent('authchange')); go('#/'); } }, icon('logout'), 'Log out')]
        : [link('#/login', 'user', 'Log in'), link('#/register', 'sparkle', 'Create account')])));
}
document.addEventListener('authchange', async () => { await refreshBadge(); });
document.addEventListener('badge', async () => { await refreshBadge(); drawTop(); });

async function boot() {
  if (session.token) { try { session.user = (await api.get('/me')).user; } catch {} }
  await refreshBadge();
  startRouter();
}
boot();
