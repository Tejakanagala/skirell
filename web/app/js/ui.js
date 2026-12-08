// Tiny DOM helpers. Text is always inserted via text nodes (no innerHTML with user data).
export function h(sel, attrs, ...kids) {
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
  const el = document.createElement(m[1] || 'div');
  for (const t of (m[2] || '').match(/[.#][\w-]+/g) || []) t[0] === '.' ? el.classList.add(t.slice(1)) : (el.id = t.slice(1));
  if (attrs && (attrs.nodeType || typeof attrs !== 'object' || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('aria-') && typeof v === 'boolean') { el.setAttribute(k, String(v)); continue; } // aria-pressed="false" must stay present
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') v.split(' ').filter(Boolean).forEach((c) => el.classList.add(c));
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

const ICONS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  clinic: '<path d="M5 20V9l7-5 7 5v11zM12 10v6M9 13h6"/>', bag: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
  brush: '<path d="M4 20c4 0 5-2 5-4M9 16l9-10 2 2-10 9zM16 8l2 2"/>', sparkle: '<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8zM18 3v3M16.5 4.5h3"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8"/>', layers: '<path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>', clipboard: '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V4h6v1M9 11h6M9 15h4"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
  dots: '<path d="M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01"/>', leaf: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15zM5 19l8-8"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>', check: '<path d="M5 12.5l4.5 4.5L19 7"/>', chev: '<path d="M9 5l7 7-7 7"/>', back: '<path d="M15 5l-7 7 7 7"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', portal: '<path d="M4 20V8l8-4 8 4v12M9 20v-6h6v6M9 10h.01M15 10h.01"/>',
  cart: '<path d="M3 4h2l2 12h11l2-8H6M9 20h.01M17 20h.01"/>', search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>', flame: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>',
  logout: '<path d="M10 4H5v16h5M14 8l5 4-5 4M19 12H9"/>', trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', orders: '<path d="M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10"/>',
  locate: '<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>', keypad: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 8h.01M12 8h.01M15 8h.01M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>', star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  nav: '<path d="M4 12l16-8-8 16-2-6z"/>', phone: '<path d="M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z"/>',
};
export function icon(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'i ' + cls);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || ''; // static, trusted strings only
  return s;
}

export const inr = (paise) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const tz = { timeZone: 'Asia/Kolkata' };
export const fmtSlot = (iso) => new Date(iso).toLocaleString('en-IN', { ...tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
export const fmtDate = (t) => new Date(t).toLocaleDateString('en-IN', { ...tz, day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDateTime = (t) => new Date(t).toLocaleString('en-IN', { ...tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const dayParts = (day) => { const d = new Date(day + 'T12:00:00+05:30'); return { dow: d.toLocaleDateString('en-IN', { ...tz, weekday: 'short' }), dom: d.toLocaleDateString('en-IN', { ...tz, day: 'numeric' }), mon: d.toLocaleDateString('en-IN', { ...tz, month: 'short' }) }; };
export const timeLabel = (hhmm) => { const [H, M] = hhmm.split(':').map(Number); return `${H % 12 || 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`; };

export function toast(msg, kind = '') {
  const t = h('div.toast' + (kind ? '.' + kind : ''), { role: 'status' }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 3600);
}

export function sheet(content, { center = false, onClose } = {}) {
  const ov = document.getElementById('overlay');
  const close = () => { scrim.remove(); onClose?.(); };
  const scrim = h('div.scrim', { onclick: (e) => e.target === scrim && close() }, h('div.sheet' + (center ? '.center' : ''), { role: 'dialog', 'aria-modal': 'true' }, typeof content === 'function' ? content(close) : content));
  ov.append(scrim);
  return close;
}
export function confirmSheet(title, body, okLabel = 'Confirm', danger = false) {
  return new Promise((res) => {
    let done = false;
    const fin = (v, close) => { if (!done) { done = true; res(v); } close?.(); };
    sheet((close) => h('div.col', h('h3', title), h('p.muted', body), h('div.row', h('button.btn.ghost.grow', { onclick: () => fin(false, close) }, 'Cancel'), h('button.btn.grow' + (danger ? '.danger' : '.primary'), { onclick: () => fin(true, close) }, okLabel))), { center: true, onClose: () => fin(false) });
  });
}

export const spinner = () => h('div.spinner', { role: 'progressbar', 'aria-label': 'Loading' });
export const empty = (emoji, title, sub, action) => h('div.empty', h('div.big', emoji), h('h3', title), sub && h('p', sub), action);

export function ring(score, size = 96) {
  const r = 40, c = 2 * Math.PI * r, off = c * (1 - Math.min(100, score) / 100);
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 100 100');
  s.innerHTML = `<circle cx="50" cy="50" r="${r}" fill="none" stroke="#e6dcf0" stroke-width="9"/><circle cx="50" cy="50" r="${r}" fill="none" stroke="#9a87bc" stroke-width="9" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}"/>`;
  return s;
}

// Authenticated image (selfies are private → fetched with the bearer token)
export function authImg(url, token, alt = '') {
  const img = h('img', { alt });
  fetch(url, { headers: { authorization: `Bearer ${token}` } }).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => { img.src = URL.createObjectURL(b); }).catch(() => img.remove());
  return img;
}

// "Today, 4:30 pm" / "Tomorrow, 10:00 am" / "Fri, 12 Dec, 11:00 am" (Asia/Kolkata)
export function friendlySlot(iso) {
  const key = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const k = key(iso), time = new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
  const day = k === key(Date.now()) ? 'Today' : k === key(Date.now() + 86400e3) ? 'Tomorrow' : new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
  return `${day}, ${time}`;
}
