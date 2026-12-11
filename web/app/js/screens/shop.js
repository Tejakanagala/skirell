import { h, icon, inr, toast, empty, spinner, fmtDateTime } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, errBox, withBusy } from '../components.js';
import { cart } from '../cart.js';
import { pay } from '../pay.js';
import { adBanner } from './home.js';

const cartBtn = () => h('button.iconbtn', { 'aria-label': 'Cart', onclick: () => go('#/cart') }, icon('cart'), cart.count() ? h('span.dot', cart.count()) : null);
const EMOJI = { cleanser: '🧼', serum: '💧', moisturizer: '🧴', sunscreen: '☀️', treatment: '🌙', mask: '🫧', hair: '💆' };

const productCard = (p) => h('button.card.prod', { style: { textAlign: 'left' }, onclick: () => go(`#/shop/product/${p.id}`) },
  h('div.pimg', { style: { '--h': p.hue } }, EMOJI[p.category] || '🧴'), h('div.small.muted', p.brand), h('b', { style: { fontSize: '13.5px' } }, p.name),
  h('div', h('span.price', inr(p.offer ? Math.round(p.price * (100 - p.offer.percent) / 100) : p.price)), h('span.mrp', inr(p.mrp))), p.offer && h('span.off', `${p.offer.percent}% off · ${p.offer.title}`),
  p.stock === 0 ? h('span.badge.warn', 'Out of stock') : p.stock < 10 && h('span.small', { style: { color: 'var(--warn)' } }, `Only ${p.stock} left`));

export async function shop({ query }) {
  const home = await api.get('/shop/home');
  const state = { q: query.q || '', category: query.category || '', brand: query.brand || '', offer: query.offer || '' };
  const grid = h('div.pgrid');
  const title = h('h3');
  const search = h('input.t', { type: 'search', placeholder: 'Search products, brands, concerns…', value: state.q });
  async function load() {
    grid.replaceChildren(spinner());
    const qs = new URLSearchParams(Object.entries(state).filter(([, v]) => v)).toString();
    const { items } = await api.get('/shop/products?' + qs);
    const f = state.offer ? home.offers.find((o) => String(o.id) === String(state.offer))?.title : state.brand || state.category || (state.q && `Results for “${state.q}”`);
    title.textContent = f || 'Browse products';
    grid.replaceChildren(...(items.length ? items.map(productCard) : [empty('🔍', 'No products found', 'Try a different search.')]));
  }
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.q = search.value.trim(); load(); }, 300); });

  // rotating offers
  let i = 0;
  const slides = home.offers.map((o, k) => h('div.slide' + (k === 0 ? '.on' : ''), { style: { '--h': o.hue }, onclick: () => { state.offer = o.id; state.brand = state.category = state.q = ''; search.value = ''; load(); window.scrollTo({ top: 0 }); } }, h('b', o.title), h('span', o.subtitle), h('div.small', { style: { marginTop: '8px' } }, 'Tap to shop →')));
  const dots = h('div.dots', slides.map((_, k) => h('i' + (k === 0 ? '.on' : ''))));
  const rot = setInterval(() => { if (!document.body.contains(grid)) return clearInterval(rot); slides[i].classList.remove('on'); dots.children[i].classList.remove('on'); i = (i + 1) % slides.length; slides[i].classList.add('on'); dots.children[i].classList.add('on'); }, 4000);

  const chip = (label, key, val) => h('button.pill' + (state[key] === val ? '.on' : ''), { onclick: () => { const on = state[key] === val; Object.assign(state, { category: '', brand: '', offer: '', q: '' }); search.value = ''; if (!on) state[key] = val; shopChips(); load(); } }, label);
  const chips = h('div.chips');
  const shopChips = () => chips.replaceChildren(h('button.pill' + (!state.category && !state.brand && !state.offer ? '.on' : ''), { onclick: () => { Object.assign(state, { category: '', brand: '', offer: '', q: '' }); search.value = ''; shopChips(); load(); } }, 'All'), ...home.categories.map((c) => chip(c[0].toUpperCase() + c.slice(1), 'category', c)));
  shopChips();
  const root = h('div', pageHead('Shop Products', { fallback: '#/', right: cartBtn() }), h('div.content.col', search,
    slides.length > 0 && h('div', h('div.carousel', slides), dots),
    home.sponsored.length > 0 && h('div', h('div.small.muted', { style: { marginBottom: '6px' } }, 'SPONSORED BRANDS'), h('div.sponsored', home.sponsored.map((b) => h('div.sp', { style: { '--h': b.hue }, onclick: () => { Object.assign(state, { brand: b.name, category: '', offer: '', q: '' }); shopChips(); load(); window.scrollTo({ top: 0 }); } }, h('div.tag', 'Sponsored'), h('b', b.name), h('div.small.muted', b.tagline))))),
    ...(home.ads || []).map(adBanner),
    chips, title, grid));
  await load();
  return root;
}

export async function product({ params }) {
  const { product: p } = await api.get(`/shop/products/${params.id}`);
  let qty = 1;
  const eff = p.offer ? Math.round(p.price * (100 - p.offer.percent) / 100) : p.price;
  const qtyEl = h('b', '1');
  return h('div', pageHead(p.brand, { fallback: '#/shop', right: cartBtn() }), h('div.content.col',
    h('div.pimg.big', { style: { '--h': p.hue } }, EMOJI[p.category] || '🧴'),
    h('div', h('h2', p.name), h('div.small.muted', `${p.size} · ${p.category}`)),
    h('div.row', h('span.price', { style: { fontSize: '22px' } }, inr(eff)), h('span.mrp', inr(p.mrp)), p.offer && h('span.badge.ok', `${p.offer.percent}% off`)),
    p.offer && h('div.small.off', `Offer: ${p.offer.title} – applied at checkout`),
    p.stock > 0 ? h('span.badge.ok', p.stock < 10 ? `Only ${p.stock} in stock` : 'In stock') : h('span.badge.warn', 'Out of stock'),
    h('p', p.description),
    h('div.card.flat', h('b', 'Ingredients'), h('p.small.muted', p.ingredients), h('button.linkbtn', { onclick: () => go(`#/ingredients/review?shop=${p.id}`) }, 'Understand these ingredients →')),
    p.stock > 0 ? h('div.row', h('div.row', h('button.btn.small', { onclick: () => { qty = Math.max(1, qty - 1); qtyEl.textContent = qty; } }, '−'), qtyEl, h('button.btn.small', { onclick: () => { qty = Math.min(Math.min(10, p.stock), qty + 1); qtyEl.textContent = qty; } }, '+')),
      h('button.btn.primary.grow', { onclick: () => { cart.add(p.id, qty); toast('Added to cart', 'ok'); } }, icon('cart'), 'Add to cart'))
      : h('button.btn.ghost.block', { onclick: () => go('#/shop') }, 'Browse other products')));
}

async function quoteFor(pin) {
  return api.post('/shop/quote', { items: cart.items(), pin: pin || undefined });
}

export async function cartScreen() {
  const root = h('div');
  const draw = async () => {
    if (!cart.items().length) { root.replaceChildren(pageHead('Cart', { fallback: '#/shop' }), h('div.content', empty('🛒', 'Your cart is empty', null, h('button.btn.primary.mt12', { onclick: () => go('#/shop') }, 'Shop products')))); return; }
    let q;
    try { q = await quoteFor(); } catch (e) { cart.clear(); return draw(); }
    root.replaceChildren(pageHead('Cart', { fallback: '#/shop' }), h('div.content.col',
      q.lines.map((l) => h('div.card.flat.item', h('div.grow', h('div.small.muted', l.brand), h('b', l.name), l.offer && h('div.off', l.offer), h('div.row.mt8', h('button.btn.small', { onclick: () => { cart.set(l.id, l.qty - 1); draw(); } }, '−'), h('b', l.qty), h('button.btn.small', { onclick: () => { cart.set(l.id, l.qty + 1); draw(); } }, '+'), h('button.linkbtn', { onclick: () => { cart.remove(l.id); draw(); } }, 'Remove'))), h('b', inr(l.lineTotal - l.discount)))),
      q.issues.length > 0 && h('div.flag.avoid', `Low stock: ${q.issues.map((i) => `${i.name} (${i.stock} left)`).join(', ')}`),
      h('div.card', h('div.kv', h('span', 'Subtotal'), h('span', inr(q.subtotal))), q.discount > 0 && h('div.kv', h('span.off', 'Offer discount'), h('span.off', '− ' + inr(q.discount))), h('div.kv', h('span', 'Delivery'), h('span', q.deliveryFee ? inr(q.deliveryFee) : 'FREE')), h('div.kv.total', h('span', 'Total'), h('span', inr(q.total))), q.deliveryFee > 0 && h('div.small.muted', `Free delivery above ${inr(q.freeDeliveryAbove)}`)),
      h('button.btn.primary.block', { disabled: q.issues.length > 0, onclick: () => go('#/checkout') }, 'Enter delivery address')));
  };
  await draw();
  return root;
}

export async function checkout() {
  if (!cart.items().length) return go('#/cart');
  const saved = JSON.parse(localStorage.getItem('skirell.addr') || '{}');
  const f = { name: h('input.t', { value: saved.name || '', placeholder: 'Full name', autocomplete: 'name' }), phone: h('input.t', { value: saved.phone || '', inputmode: 'numeric', maxlength: 10, placeholder: '10-digit phone', autocomplete: 'tel-national' }),
    line1: h('input.t', { value: saved.line1 || '', placeholder: 'House no., street, area', autocomplete: 'street-address' }), city: h('input.t', { value: saved.city || '', placeholder: 'City', autocomplete: 'address-level2' }),
    pin: h('input.t', { value: saved.pin || localStorage.getItem('skirell.pin') || '', inputmode: 'numeric', maxlength: 6, placeholder: 'PIN code', autocomplete: 'postal-code' }) };
  const err = errBox(), summary = h('div'), payBtn = h('button.btn.primary.block.mt12.hidden', 'Pay');
  let quote = null;
  const address = () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
  async function check() {
    err.show('');
    if (!/^[1-9]\d{5}$/.test(f.pin.value)) return err.show('Enter a valid 6-digit PIN code');
    quote = await quoteFor(f.pin.value);
    if (!quote.deliverable) { summary.replaceChildren(h('div.flag.avoid', `Delivery isn’t available to PIN ${f.pin.value} yet. Please change the delivery address.`)); payBtn.classList.add('hidden'); return; }
    summary.replaceChildren(h('div.flag.good', `✓ Delivery available to ${f.pin.value}`), h('div.card.mt12', h('h3', 'Review'), quote.lines.map((l) => h('div.kv', h('span', `${l.name} × ${l.qty}`), h('span', inr(l.lineTotal)))),
      h('div.kv', h('span', 'Subtotal'), h('span', inr(quote.subtotal))), quote.discount > 0 && h('div.kv', h('span.off', 'Discounts'), h('span.off', '− ' + inr(quote.discount))), h('div.kv', h('span', 'Delivery fee'), h('span', quote.deliveryFee ? inr(quote.deliveryFee) : 'FREE')), h('div.kv.total', h('span', 'Total'), h('span', inr(quote.total)))));
    payBtn.textContent = `Pay ${inr(quote.total)}`; payBtn.classList.remove('hidden');
  }
  const checkBtn = h('button.btn.primary.block.mt16', { onclick: () => withBusy(checkBtn, async () => { try { await check(); } catch (e) { err.show(e.message); } }) }, 'Check delivery & review');
  payBtn.onclick = () => withBusy(payBtn, async () => {
    err.show('');
    try {
      localStorage.setItem('skirell.addr', JSON.stringify(address()));
      const o = await api.post('/orders', { items: cart.items(), address: address() });
      const res = await pay('order', o.refId);
      if (res?.ok) { cart.clear(); go(`#/order-done/${o.refId}`); } else err.show('Payment was not completed. Items are held for 30 minutes – tap Pay to retry.');
    } catch (e) { err.show(e.message); }
  });
  return h('div', pageHead('Delivery', { fallback: '#/cart' }), h('div.content',
    h('label.f', { style: { marginTop: 0 } }, 'Name'), f.name, h('label.f', 'Phone'), f.phone, h('label.f', 'Address'), f.line1, h('div.row', h('div.grow', h('label.f', 'City'), f.city), h('div.grow', h('label.f', 'PIN code'), f.pin)),
    err, checkBtn, summary, payBtn));
}

export async function orderDone({ params }) {
  const { order: o } = await api.get(`/orders/${params.id}`);
  return h('div', pageHead('Order confirmed', { fallback: '#/' }), h('div.content.col',
    h('div.card.center', h('div', { style: { fontSize: '42px' } }, '🎉'), h('h2', 'Order confirmed'), h('p.muted', 'Your order ID'), h('h1', { style: { letterSpacing: '.05em' } }, o.orderNo), h('p.small.muted', `${inr(o.total)} paid`)),
    h('button.btn.primary.block', { onclick: () => go('#/orders') }, 'Track delivery in My Orders'), h('button.btn.ghost.block', { onclick: () => go('#/shop') }, 'Continue shopping')));
}

const FLOW = ['placed', 'packed', 'shipped', 'delivered'];
export async function orders() {
  const { items } = await api.get('/orders');
  return h('div', pageHead('My Orders', { fallback: '#/bookings' }), h('div.content.col',
    !items.length && empty('📦', 'No orders yet', null, h('button.btn.primary.mt12', { onclick: () => go('#/shop') }, 'Shop products')),
    items.filter((o) => o.status !== 'pending_payment').map((o) => {
      const at = FLOW.indexOf(o.status);
      return h('div.card.col.gap8', h('div.row.between', h('b', o.orderNo), h('span.badge.info', o.status)), h('div.small.muted', fmtDateTime(o.createdAt)),
        o.items.map((l) => h('div.small', `${l.name} × ${l.qty}`)), h('div.kv.total', h('span', 'Total'), h('span', inr(o.total))),
        o.status !== 'cancelled' && h('div.tl', FLOW.map((s, i) => h('div.st' + (i <= at ? '.on' : ''), h('i'), s[0].toUpperCase() + s.slice(1)))),
        h('div.small.muted', `Deliver to: ${o.address.name}, ${o.address.line1}, ${o.address.city} – ${o.address.pin}`));
    })));
}
