import { h, icon, inr, sheet, friendlySlot } from '../ui.js';
import { api, ApiError } from '../api.js';
import { go } from '../router.js';
import { pageHead } from '../components.js';
import { journeyScene, emptyArt, prefersReducedMotion } from '../illustration.js';

// ---- finder state: survives opening a clinic and pressing Back (location, category, radius, sort, scroll) ----
const KEY = 'skirell.finder';
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } };
export const finder = { loc: null, category: 'All', radius: 5, sort: 'recommended', scrollY: 0, revealed: false, ...read() };
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(finder)); } catch {} };
const RADII = [3, 5, 10];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function searchUrl() {
  const p = new URLSearchParams({ radius: finder.radius, category: finder.category, sort: finder.sort });
  if (finder.loc.source === 'gps') { p.set('lat', finder.loc.lat); p.set('lng', finder.loc.lng); } else p.set('pin', finder.loc.pin);
  return '/directory/clinics/search?' + p;
}

export async function clinics() {
  let avatar = null;
  try { avatar = (await api.get('/skin/profile')).profile?.avatar || null; } catch {}
  const root = h('div');

  // ------------------------------------------------------------------ start: illustration + location choices
  function startView(prev) {
    const scene = journeyScene({ mode: 'walk', avatar });
    const msg = h('div.fwarn.hidden', { role: 'alert' });
    const say = (t) => { msg.textContent = t || ''; msg.classList.toggle('hidden', !t); };
    const pin = h('input.t', { inputmode: 'numeric', maxlength: 6, autocomplete: 'postal-code', placeholder: '6-digit PIN code', 'aria-label': 'PIN code', value: prev?.pin || localStorage.getItem('skirell.pin') || '' });
    const pinBtn = h('button.btn.primary', 'Search');
    const pinForm = h('div.pinform.hidden', pin, pinBtn);
    const showPin = () => { pinForm.classList.remove('hidden'); pin.focus({ preventScroll: false }); };
    const locBtn = h('button.btn.primary.block', { 'data-testid': 'use-location' }, icon('locate'), 'Use my location');
    const pinToggle = h('button.btn.ghost.block', { 'data-testid': 'enter-pin', onclick: () => { say(''); showPin(); } }, icon('keypad'), 'Enter PIN code');
    const busy = (on) => { locBtn.disabled = on; pinBtn.disabled = on; pinToggle.disabled = on; };

    async function proceed(loc) {
      busy(true); say('');
      finder.loc = loc; finder.category = prev ? finder.category : 'All'; finder.revealed = false; finder.scrollY = 0;
      try {
        const res = await api.get(searchUrl());
        finder.loc = { ...loc, label: res.origin.label, approx: !!res.origin.approx };
        save();
        scene.finish();
        await scene.drop();                      // map pin drops next to the avatar…
        await sleep(prefersReducedMotion() ? 0 : 150);
        results(res, true);                      // …then the clinic cards are revealed
      } catch (e) {
        finder.loc = prev?.loc || null; save();
        say(e.status === 404 ? 'We don’t cover that area yet. Try a nearby PIN code.' : e.message);
        if (loc.source === 'pin' || e.status === 404) showPin();
        busy(false); locBtn.textContent = ''; locBtn.append(icon('locate'), 'Use my location');
      }
    }
    pinBtn.onclick = () => {
      if (!/^[1-9]\d{5}$/.test(pin.value)) { say('Enter a valid 6-digit PIN code'); pin.focus(); return; }
      localStorage.setItem('skirell.pin', pin.value);
      proceed({ source: 'pin', pin: pin.value });
    };
    pin.addEventListener('keydown', (e) => e.key === 'Enter' && pinBtn.click());

    // Permission is requested ONLY here, on tap.
    locBtn.onclick = () => {
      say('');
      if (!('geolocation' in navigator)) { say('Location isn’t available on this device. Enter your PIN code instead.'); showPin(); return; }
      busy(true); locBtn.textContent = 'Finding you…';
      navigator.geolocation.getCurrentPosition(
        (pos) => { busy(false); locBtn.textContent = ''; locBtn.append(icon('locate'), 'Use my location'); proceed({ source: 'gps', lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) }); },
        (err) => {
          busy(false); locBtn.textContent = ''; locBtn.append(icon('locate'), 'Use my location');
          say(err.code === 1 ? 'Location access is blocked for Skirell. You can allow it in your browser settings – or just enter your PIN code below.' : 'We couldn’t get your location right now. Enter your PIN code instead.');
          showPin();
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
    };

    return h('div', pageHead('Find a Clinic', { fallback: '#/' }), h('div.fhero', scene,
      h('h1', 'Skin care, close to you'), h('p', 'Share your location or a PIN code and we’ll show clinics nearby.'),
      h('div.fbtns', locBtn, pinToggle), pinForm, msg,
      prev?.loc && h('div.center.mt12', h('button.linkbtn', { onclick: () => results(prev.res, false) }, `← Keep ${prev.loc.label || 'current area'}`)),
      h('div.fnote', 'We use your location only to find clinics – it isn’t saved to your account.')));
  }

  // ------------------------------------------------------------------ results
  function results(first, animate) {
    let res = first;
    const list = h('div.flist');
    const chips = h('div.fchips', { role: 'tablist', 'aria-label': 'Categories' });
    const countEl = h('div.fcount', { 'aria-live': 'polite' });
    const radiusEl = h('div.seg', { role: 'group', 'aria-label': 'Distance' });
    const disc = h('div.disc');
    const sortSel = h('select', { 'aria-label': 'Sort clinics', onchange: (e) => { finder.sort = e.target.value; save(); refresh(); } },
      h('option', { value: 'recommended', selected: finder.sort === 'recommended' }, 'Recommended'), h('option', { value: 'nearest', selected: finder.sort === 'nearest' }, 'Nearest first'));
    const areaName = h('b');

    const drawChips = () => chips.replaceChildren(...['All', ...res.categories.map((c) => c.name)].map((n) =>
      h('button.pill' + (finder.category === n ? '.on' : ''), { role: 'tab', 'aria-selected': finder.category === n, 'data-cat': n, onclick: () => { finder.category = n; save(); refresh(); } }, n)));
    const drawRadius = () => radiusEl.replaceChildren(...RADII.map((r) => h('button' + (finder.radius === r ? '.on' : ''), { 'data-radius': r, 'aria-pressed': finder.radius === r, onclick: () => { finder.radius = r; save(); refresh(); } }, `${r} km`)));

    const card = (c, i, reveal) => h('button.ccard' + (reveal ? '.reveal' : ''), { style: { '--i': i, '--h': c.hue ?? 280 }, 'data-clinic': c.id, onclick: () => open(c.id) },
      h('div.top', h('div.tile', icon('clinic')), h('div', { style: { flex: 1, minWidth: 0 } }, h('b', c.name), h('div.small.muted', [c.area, c.city].filter(Boolean).join(' · ') + ` · ${c.distanceKm} km away`))),
      h('div.meta', c.reviewCount ? h('span', h('span.star', '★ ' + c.rating.toFixed(1)), h('span.muted', ` (${c.reviewCount} review${c.reviewCount > 1 ? 's' : ''})`)) : h('span.muted', 'No reviews yet'), h('span', h('b', inr(c.fee)), h('span.muted', ' consultation'))),
      c.nextSlot ? h('div.slot', 'Next available: ', h('b', friendlySlot(c.nextSlot))) : h('div.slot.none', 'No slots in the next 2 weeks'),
      h('span.btn.primary.block', 'View clinic'));

    function empty() {
      const next = RADII.find((r) => r > finder.radius);
      const where = finder.category === 'All' ? `within ${finder.radius} km of ${finder.loc.label || 'you'}` : `for ${finder.category} within ${finder.radius} km`;
      return h('div.card.center', { 'data-testid': 'empty' }, emptyArt(), h('h3', { style: { marginTop: '8px' } }, 'No clinics found'), h('p.muted', `We couldn’t find any clinics ${where}.`),
        h('div.col.mt12', next && h('button.btn.primary', { 'data-testid': 'expand', onclick: () => { finder.radius = next; save(); refresh(); } }, `Expand to ${next} km`),
          finder.category !== 'All' && h('button.btn.ghost', { 'data-testid': 'change-category', onclick: pickCategory }, 'Change category'),
          !next && finder.category === 'All' && h('button.btn.ghost', { onclick: () => changeArea() }, 'Try another PIN code'),
          !next && h('button.btn.ghost', { onclick: () => go('#/consult') }, icon('video'), 'Online consultation')));
    }
    function pickCategory() {
      sheet((close) => h('div.col', h('h3', 'Choose a category'), h('div.pills', ['All', ...res.categories.map((c) => c.name)].map((n) => h('button.pill' + (finder.category === n ? '.on' : ''), { onclick: () => { finder.category = n; save(); close(); refresh(); } }, n))), h('button.btn.ghost', { onclick: close }, 'Cancel')), { center: true });
    }

    function paint(reveal) {
      areaName.textContent = finder.loc.label || 'Your location';
      drawChips(); drawRadius();
      disc.textContent = finder.sort === 'recommended' ? 'Some clinics may appear higher due to paid placement.' : '';
      countEl.textContent = res.total ? `${res.total} clinic${res.total > 1 ? 's' : ''} within ${finder.radius} km${finder.category !== 'All' ? ` · ${finder.category}` : ''}` : '';
      list.classList.remove('busy');
      list.replaceChildren(...(res.items.length ? res.items.map((c, i) => card(c, i, reveal && i < 8)) : [empty()]));
    }
    async function refresh() {
      list.classList.add('busy');
      try { res = await api.get(searchUrl()); finder.loc.label = res.origin.label; save(); paint(false); } catch (e) { list.classList.remove('busy'); list.replaceChildren(h('div.card.center', h('p', e.message), h('button.btn.primary', { onclick: refresh }, 'Retry'))); }
    }
    const open = (id) => { finder.scrollY = window.scrollY; save(); go(`#/clinics/${id}`); };
    function changeArea() { root.replaceChildren(startView({ loc: finder.loc, pin: finder.loc?.pin, res })); window.scrollTo(0, 0); }

    // header: compact illustration (avatar at the clinic, pin placed) – the clinics get the space
    const head = journeyScene({ mode: 'static', compact: true, avatar, label: 'Illustration: you have arrived at a skin clinic' });
    root.replaceChildren(h('div', pageHead('Find a Clinic', { fallback: '#/' }),
      h('div', { style: { padding: '0 16px' } }, head),
      h('div.areaRow', icon('pin'), h('div.grow', h('div.small.muted', finder.loc.source === 'gps' ? 'Near you' : 'Selected area'), areaName), h('button.btn.small.ghost', { 'data-testid': 'change-area', onclick: changeArea }, 'Change')),
      finder.loc.approx && h('div.fcount', { style: { color: '#7a5614' } }, 'Approximate area for this PIN code.'),
      chips, h('div.frow', radiusEl), h('div.sortrow', sortSel, disc), countEl, list));
    paint(animate);
    if (animate) finder.revealed = true;
    save();
    root.scrollY = animate ? 0 : finder.scrollY;
  }

  // ------------------------------------------------------------------ entry
  if (finder.loc) {
    try { const res = await api.get(searchUrl()); finder.loc.label = res.origin.label; results(res, false); }
    catch (e) { finder.loc = null; save(); root.append(startView(null)); }
  } else root.append(startView(null));
  return root;
}
