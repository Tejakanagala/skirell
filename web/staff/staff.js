import { h, toast, sheet, inr, confirmSheet, fmtDateTime, spinner, empty } from '/app/js/ui.js';

const PORTAL = document.body.dataset.portal; // 'staff' (employees) | 'superadmin'
const SUPER = PORTAL === 'superadmin';
const KEY = `skirell.${PORTAL}.token`;
const root = document.getElementById('staff-root');
let token = localStorage.getItem(KEY), me = null, meta = [], stats = {};

async function api(method, path, body) {
  const r = await fetch('/api/staff' + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }).catch(() => { throw new Error('Network error'); });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && token) { logout(); throw new Error('Session expired'); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}
function logout() { token = null; me = null; localStorage.removeItem(KEY); render(); }

// ---------- formatting ----------
const fmt = (fd, v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (fd?.type === 'money') return inr(v);
  if (fd?.type === 'bool') return v ? '✓ Yes' : 'No';
  if (Array.isArray(v)) return v.join(', ') || '—';
  const s = String(v);
  return s.length > 70 ? s.slice(0, 70) + '…' : s;
};
const resOf = (key) => meta.find((r) => r.key === key);
const fieldOf = (res, k) => res.fields.find((f) => f.key === k);

// ---------- login ----------
function loginView() {
  const err = h('div.err');
  const email = h('input.t', { type: 'email', autocomplete: 'username', placeholder: 'you@skirell.com' });
  const pw = h('input.t', { type: 'password', autocomplete: 'current-password', placeholder: 'Password' });
  const btn = h('button.btn.primary.block.mt16', { onclick: async () => {
    err.textContent = ''; btn.disabled = true;
    try {
      const r = await fetch('/api/staff/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: email.value, password: pw.value, portal: PORTAL }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Login failed');
      token = j.token; localStorage.setItem(KEY, token); render();
    } catch (e) { err.textContent = e.message; } finally { btn.disabled = false; }
  } }, 'Sign in');
  pw.addEventListener('keydown', (e) => e.key === 'Enter' && btn.click());
  return h('div.s-login', h('div.brand', { style: { textAlign: 'center', marginBottom: '18px' } }, h('div.w', { style: { fontSize: '26px' } }, 'SKIRELL'), h('div.s', SUPER ? 'SUPER ADMIN' : 'STAFF BACK OFFICE')),
    h('div.card', h('h2', SUPER ? 'Super Admin sign in' : 'Employee sign in'), h('label.f', 'Email'), email, h('label.f', 'Password'), pw, err, btn),
    h('p.small.muted', { style: { textAlign: 'center', marginTop: '14px' } }, SUPER ? 'Employee? ' : 'Super Admin? ', h('a', { href: SUPER ? '/staff/' : '/superadmin/' }, SUPER ? 'Go to staff sign in' : 'Go to Super Admin sign in')));
}

// ---------- layout ----------
function nav(cur) {
  const link = (href, label, cnt) => h('a' + (cur === href ? '.on' : ''), { href: '#' + href }, h('span', label), cnt ? h('span.cnt', cnt) : null);
  return h('nav.s-nav',
    link('/', 'Dashboard'),
    SUPER ? link('/approvals', 'Approvals', stats.pendingRequests) : link('/mine', 'My submissions', stats.myPending),
    SUPER && link('/activity', 'Activity log'), SUPER && link('/employees', 'Employees'),
    h('h4', 'Operations'), link('/orders', 'Orders'), link('/bookings', 'Bookings'), link('/leads', 'Partner enquiries', stats.newLeads),
    h('h4', 'Catalogue & pricing'), ...meta.map((r) => link('/r/' + r.key, r.label)));
}
async function render() {
  if (!token) return root.replaceChildren(loginView());
  try {
    if (!me) { me = (await api('GET', '/me')).staff; meta = (await api('GET', '/meta')).resources; }
    stats = await api('GET', '/stats');
  } catch { return root.replaceChildren(loginView()); }
  if (me.role !== (SUPER ? 'superadmin' : 'employee')) { logout(); return; }
  const cur = location.hash.slice(1) || '/';
  const main = h('main.s-main', spinner());
  root.replaceChildren(
    h('div.s-top', h('div.brand', h('div.w', 'SKIRELL ', h('span.small.muted', SUPER ? 'Super Admin' : 'Staff'))), h('div.row', h('span.small.muted', me.name || me.email), h('button.btn.small.ghost', { onclick: logout }, 'Sign out'))),
    h('div.s-wrap', nav(cur), main));
  try { main.replaceChildren(await page(cur)); } catch (e) { main.replaceChildren(h('div.card', h('p', e.message), h('button.btn.primary', { onclick: render }, 'Retry'))); }
}
window.addEventListener('hashchange', render);

async function page(cur) {
  if (cur === '/') return dashboard();
  if (cur === '/approvals' && SUPER) return requests('pending', true);
  if (cur === '/mine') return requests('', false);
  if (cur === '/activity' && SUPER) return activity();
  if (cur === '/employees' && SUPER) return employees();
  if (cur === '/orders') return orders();
  if (cur === '/bookings') return bookings();
  if (cur === '/leads') return leads();
  if (cur.startsWith('/r/')) return resourcePage(cur.slice(3));
  return dashboard();
}
const head = (t, sub, ...right) => h('div.s-bar', h('div', h('h1', t), sub && h('div.s-sub', sub)), h('div.row', ...right));

// ---------- dashboard ----------
function dashboard() {
  const st = (n, l) => h('div.s-stat', h('b', n), h('span', l));
  return h('div', head(`Welcome, ${me.name || me.email}`, SUPER ? 'Review employee changes, then approve what goes live.' : 'Your catalogue/pricing changes are sent to the Super Admin for approval before they go live. Orders are updated immediately.'),
    h('div.s-cards', st(stats.customers, 'Customers'), st(stats.analyses, 'Skin analyses'), st(stats.ordersOpen, 'Open orders'), st(stats.bookingsUpcoming, 'Upcoming bookings'), st(inr(stats.revenue), 'Captured revenue'), st(stats.newLeads, 'New partner enquiries'),
      SUPER ? st(stats.pendingRequests, 'Awaiting your approval') : st(stats.myPending, 'My pending submissions')),
    SUPER && stats.pendingRequests > 0 && h('a.btn.primary', { href: '#/approvals' }, `Review ${stats.pendingRequests} pending change${stats.pendingRequests > 1 ? 's' : ''}`));
}

// ---------- generic resource CRUD ----------
async function resourcePage(key) {
  const res = resOf(key);
  if (!res) return empty('?', 'Unknown section');
  const { rows } = await api('GET', '/data/' + key);
  const cols = res.list.map((k) => fieldOf(res, k) || { key: k, label: k[0].toUpperCase() + k.slice(1), type: 'str' });
  const submitLabel = SUPER ? 'Save (applies immediately)' : 'Submit for approval';
  const doSubmit = async (body, close) => {
    const r = await api('POST', '/data/' + key, body);
    toast(r.applied ? 'Saved and live' : `Submitted for approval (#${r.requestId})`, 'ok'); close?.(); render();
  };
  const actions = (row) => h('div.s-actions',
    h('button.btn.small', { onclick: () => form(res, row, doSubmit, submitLabel) }, res.special === 'settings' ? 'Change' : 'Edit'),
    res.special !== 'settings' && (row.active === 0
      ? h('button.btn.small', { onclick: () => doSubmit({ action: 'restore', id: row.id }) }, 'Restore')
      : h('button.btn.small.danger', { onclick: async () => { if (await confirmSheet(res.hardDelete ? 'Remove?' : 'Deactivate?', res.hardDelete ? 'This record will be removed.' : 'It disappears from the app (can be restored).', res.hardDelete ? 'Remove' : 'Deactivate', true)) doSubmit({ action: 'delete', id: row.id }); } }, res.hardDelete ? 'Remove' : 'Deactivate')));
  return h('div', head(res.label, SUPER ? 'Changes you make here apply immediately and are logged.' : 'Your changes are submitted to the Super Admin and go live only after approval.',
    res.special !== 'settings' && h('button.btn.primary', { onclick: () => form(res, null, doSubmit, submitLabel) }, '+ Add new')),
    rows.length ? h('table.s', h('thead', h('tr', ...cols.map((c) => h('th', c.label.replace(/\s*\(.*\)/, ''))), h('th', 'Status'), h('th', ''))),
      h('tbody', rows.map((row) => h('tr' + (row.active === 0 ? '.off' : ''), ...cols.map((c) => h('td', fmt(c, row[c.key]))), h('td', row.active === 0 ? h('span.badge.bad', 'Inactive') : h('span.badge.ok', 'Active')), h('td', actions(row)))))) : empty('📭', 'Nothing here yet'));
}

async function form(res, row, submit, submitLabel) {
  const editing = !!row;
  const els = {}, extra = {};
  const lists = {};
  for (const f of res.fields.filter((x) => x.type === 'idlist' || x.type === 'ref')) lists[f.key] = (await api('GET', '/data/' + f.from)).rows.filter((r) => r.active !== 0);
  const input = (f) => {
    const v = row ? row[f.key] : undefined;
    if (f.type === 'text') return (els[f.key] = h('textarea.t', { rows: 3 }, v ?? ''));
    if (f.type === 'bool') return (els[f.key] = h('input', { type: 'checkbox', checked: !!v }));
    if (f.type === 'enum') return (els[f.key] = h('select.t', (f.req && editing ? [] : [h('option', { value: '' }, '— none —')]), ...f.options.map((o) => h('option', { value: o, selected: v === o }, o))));
    if (f.type === 'ref') return (els[f.key] = h('select.t', ...lists[f.key].map((r) => h('option', { value: r.id, selected: v === r.id }, r.name || r.title))));
    if (f.type === 'idlist') { const set = new Set(v || []); const box = h('div.checks', lists[f.key].map((r) => h('label', h('input', { type: 'checkbox', value: r.id, checked: set.has(r.id) }), r.name || r.title))); els[f.key] = box; return box; }
    if (f.type === 'strlist') return (els[f.key] = h('input.t', { value: (v || []).join(', '), placeholder: 'comma separated' }));
    if (f.type === 'money') return (els[f.key] = h('input.t', { type: 'number', step: '0.01', min: 0, value: v != null ? v / 100 : '' }));
    if (f.type === 'int' || f.type === 'num') return (els[f.key] = h('input.t', { type: 'number', step: f.type === 'num' ? 'any' : '1', value: v ?? '' }));
    if (f.type === 'date') return (els[f.key] = h('input.t', { type: 'date', value: v || '' }));
    return (els[f.key] = h('input.t', { value: v ?? '' }));
  };
  const read = (f) => {
    const el = els[f.key];
    if (f.type === 'bool') return el.checked;
    if (f.type === 'ref') return Number(el.value);
    if (f.type === 'idlist') return [...el.querySelectorAll('input:checked')].map((i) => Number(i.value));
    if (f.type === 'money') return el.value === '' ? '' : Math.round(Number(el.value) * 100);
    if (f.type === 'int' || f.type === 'num') return el.value === '' ? '' : Number(el.value);
    return el.value;
  };
  const err = h('div.err');
  sheet((close) => {
    const fields = res.fields.filter((f) => !(editing && f.createOnly));
    const body = h('div.s-form', fields.map((f) => h('div', h('label.f' + (f.req ? '.req' : ''), f.label), input(f), f.help && h('div.hint', f.help))));
    if (res.partner && !editing) {
      extra.mobile = h('input.t', { placeholder: '10-digit mobile (optional)', inputmode: 'numeric', maxlength: 10 });
      extra.password = h('input.t', { type: 'password', placeholder: 'Temporary password (min 8)', autocomplete: 'new-password' });
      body.append(h('div.note', h('b', 'Portal login for this partner (optional)'), h('div.small', 'Lets them sign in to the Clinic Portal in the customer app to accept/handle bookings.'), extra.mobile, h('div.mt8', extra.password)));
    }
    return h('div.col', h('h3', (editing ? 'Edit' : 'Add') + ' – ' + res.label), body, err,
      h('div.row', h('button.btn.ghost.grow', { onclick: close }, 'Cancel'), h('button.btn.primary.grow', { onclick: async (e) => {
        err.textContent = ''; e.target.disabled = true;
        try {
          const values = {};
          for (const f of fields) { const v = read(f); if (editing && JSON.stringify(v) === JSON.stringify(f.type === 'money' ? row[f.key] : f.type === 'strlist' ? (row[f.key] || []).join(', ') : row[f.key] ?? (f.type === 'bool' ? false : ''))) continue; values[f.key] = v; }
          if (editing && !Object.keys(values).length) throw new Error('Nothing changed');
          if (extra.mobile?.value) values._partner = { mobile: extra.mobile.value, password: extra.password.value };
          await submit({ action: editing ? 'update' : 'create', id: row?.id, values }, close);
        } catch (e2) { err.textContent = e2.message; } finally { e.target.disabled = false; }
      } }, submitLabel)));
  }, { });
  document.querySelector('.sheet')?.classList.add('s-sheet');
}

// ---------- change requests (approvals / my submissions) ----------
const STATUS_BADGE = { pending: 'warn', approved: 'ok', rejected: 'bad', cancelled: 'info' };
async function requests(status, decide) {
  let cur = status;
  const wrap = h('div');
  const draw = async () => {
    const { items } = await api('GET', '/requests' + (cur ? `?status=${cur}` : ''));
    wrap.replaceChildren(
      h('div.s-tabs', ['pending', 'approved', 'rejected', ''].map((s) => h('button.pill' + (cur === s ? '.on' : ''), { onclick: () => { cur = s; draw(); } }, s ? s[0].toUpperCase() + s.slice(1) : 'All'))),
      ...(items.length ? items.map((c) => crCard(c, decide, () => { render(); })) : [empty('✅', cur === 'pending' ? 'Nothing waiting' : 'No requests')]));
  };
  await draw();
  return h('div', head(decide ? 'Approvals' : 'My submissions', decide ? 'Employee changes wait here. Nothing goes live until you approve.' : 'Track what you submitted and whether it was approved.'), wrap);
}
function crCard(c, decide, refresh) {
  const res = resOf(c.resource);
  const diffTbl = c.diff?.length ? h('table.diff', c.diff.map((d) => { const fd = fieldOf(res, d.key) || { type: d.type }; return h('tr', h('td', { style: { width: '34%' } }, d.label), h('td', c.action === 'create' ? h('span.to', fmt(fd, d.to)) : [h('span.from', fmt(fd, d.from)), ' → ', h('span.to', fmt(fd, d.to))])); })) : null;
  const act = (path, body, msg) => async () => { try { await api('POST', `/requests/${c.id}/${path}`, body); toast(msg, 'ok'); refresh(); } catch (e) { toast(e.message, 'bad'); } };
  return h('div.cr', h('div.row.between', h('div', h('b', `${c.action[0].toUpperCase() + c.action.slice(1)} · ${c.resourceLabel || c.resource}`), h('div', c.targetName)), h('span.badge.' + STATUS_BADGE[c.status], c.status)),
    h('div.small.muted', `By ${c.staffName} · ${fmtDateTime(c.createdAt)}${c.decidedBy ? ` · decided by ${c.decidedBy} ${fmtDateTime(c.decidedAt)}` : ''}`),
    c.stale && h('div.flag.caution', '⚠ This record changed after the employee prepared this edit. Review carefully.'),
    diffTbl, c.action === 'delete' && h('div.flag.avoid', 'Deactivate – hides it from the app (can be restored)'), c.action === 'restore' && h('div.flag.good', 'Restore – shows it in the app again'),
    c.partnerLogin && h('div.note', `Also creates partner login for mobile ${c.partnerLogin}`), c.note && h('div.note', `Note: ${c.note}`),
    c.status === 'pending' && decide && h('div.row.mt8', h('button.btn.primary', { onclick: act('approve', {}, 'Approved – now live') }, '✓ Approve'),
      h('button.btn.danger', { onclick: () => { const note = h('input.t', { placeholder: 'Reason (shown to the employee)' }); sheet((close) => h('div.col', h('h3', 'Reject change'), note, h('div.row', h('button.btn.ghost.grow', { onclick: close }, 'Cancel'), h('button.btn.danger.grow', { onclick: () => { close(); act('reject', { note: note.value }, 'Rejected')(); } }, 'Reject'))), { center: true }); } }, 'Reject')),
    c.status === 'pending' && !decide && h('button.btn.small.ghost.mt8', { onclick: act('cancel', {}, 'Cancelled') }, 'Cancel submission'));
}

// ---------- audit ----------
async function activity() {
  const { items: staffList } = await api('GET', '/staff-users');
  let actor = '';
  const wrap = h('div');
  const draw = async () => {
    const { items } = await api('GET', '/audit' + (actor ? `?actor=${actor}` : ''));
    wrap.replaceChildren(items.length ? h('table.s', h('thead', h('tr', h('th', 'When'), h('th', 'Who'), h('th', 'Action'), h('th', 'Where'), h('th', 'Details'))), h('tbody', items.map((a) => h('tr', h('td', fmtDateTime(a.created_at)), h('td', a.actor_name), h('td', h('span.badge.info', a.action)), h('td', [a.resource, a.target_id].filter(Boolean).join(' #')), h('td.small', summary(a.detail)))))) : empty('📜', 'No activity yet'));
  };
  const sel = h('select.t', { style: { width: '220px' }, onchange: (e) => { actor = e.target.value; draw(); } }, h('option', { value: '' }, 'Everyone'), ...staffList.map((s) => h('option', { value: s.id }, s.name || s.email)));
  await draw();
  return h('div', head('Activity log', 'Everything staff did: submissions, approvals, order updates, logins.', sel), wrap);
}
function summary(d) {
  if (!d) return '';
  if (d.values) return Object.entries(d.values).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('/') : v}`).join(', ').slice(0, 160);
  return Object.entries(d).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ').slice(0, 160);
}

// ---------- employees ----------
async function employees() {
  const { items } = await api('GET', '/staff-users');
  const email = h('input.t', { type: 'email', placeholder: 'Email' }), name = h('input.t', { placeholder: 'Full name' }), pw = h('input.t', { type: 'password', placeholder: 'Temporary password (min 10 chars)', autocomplete: 'new-password' });
  const err = h('div.err');
  return h('div', head('Employees', 'Create and manage back-office logins.'),
    h('div.card', h('b', 'Add an employee'), h('div.row.mt8', { style: { flexWrap: 'wrap' } }, name, email, pw, h('button.btn.primary', { onclick: async () => { err.textContent = ''; try { await api('POST', '/staff-users', { email: email.value, name: name.value, password: pw.value }); toast('Employee created', 'ok'); render(); } catch (e) { err.textContent = e.message; } } }, 'Create')), err),
    h('table.s.mt16', h('thead', h('tr', h('th', 'Name'), h('th', 'Email'), h('th', 'Role'), h('th', 'Last login'), h('th', 'Status'), h('th', ''))),
      h('tbody', items.map((s) => h('tr' + (s.active ? '' : '.off'), h('td', s.name || '—'), h('td', s.email), h('td', s.role), h('td', s.last_login ? fmtDateTime(s.last_login) : 'never'), h('td', s.active ? h('span.badge.ok', 'Active') : h('span.badge.bad', 'Disabled')),
        h('td', s.role === 'employee' && h('div.s-actions', h('button.btn.small', { onclick: async () => { await api('PUT', `/staff-users/${s.id}`, { active: !s.active }); render(); } }, s.active ? 'Disable' : 'Enable'),
          h('button.btn.small', { onclick: () => { const p = h('input.t', { type: 'password', placeholder: 'New password (min 10)' }); sheet((close) => h('div.col', h('h3', 'Reset password'), p, h('div.row', h('button.btn.ghost.grow', { onclick: close }, 'Cancel'), h('button.btn.primary.grow', { onclick: async () => { try { await api('PUT', `/staff-users/${s.id}`, { password: p.value }); toast('Password reset', 'ok'); close(); } catch (e) { toast(e.message, 'bad'); } } }, 'Save'))), { center: true }); } }, 'Reset password'))))))));
}

// ---------- operations ----------
const FLOW = ['placed', 'packed', 'shipped', 'delivered'];
async function orders() {
  const { items } = await api('GET', '/orders');
  return h('div', head('Orders', 'Update status as you pack and ship. Updates apply immediately and are logged.'), items.length ? h('table.s', h('thead', h('tr', h('th', 'Order'), h('th', 'Items'), h('th', 'Ship to'), h('th', 'Total'), h('th', 'Status'), h('th', ''))),
    h('tbody', items.map((o) => { const n = FLOW[FLOW.indexOf(o.status) + 1]; return h('tr', h('td', h('b', o.orderNo), h('div.small.muted', fmtDateTime(o.createdAt))), h('td.small', o.items.map((l) => `${l.name} × ${l.qty}`).join(', ')), h('td.small', `${o.address.name}, ${o.address.line1}, ${o.address.city} ${o.address.pin} · ${o.address.phone}`), h('td', inr(o.total)), h('td', h('span.badge.info', o.status)),
      h('td', n && h('button.btn.small.primary', { onclick: async () => { try { await api('POST', `/orders/${o.id}/status`, { status: n }); render(); } catch (e) { toast(e.message, 'bad'); } } }, `Mark ${n}`))); }))) : empty('📦', 'No orders yet'));
}
async function bookings() {
  const { items } = await api('GET', '/bookings');
  return h('div', head('Bookings', 'Clinic visits, PMU sessions and online consultations (read-only).'), items.length ? h('table.s', h('thead', h('tr', h('th', 'When'), h('th', 'Booking'), h('th', 'Customer'), h('th', 'Amount'), h('th', 'Status'))),
    h('tbody', items.map((b) => h('tr', h('td', fmtDateTime(Date.parse(b.slot))), h('td', h('b', b.title), h('div.small.muted', b.ref)), h('td.small', `${b.customer.name || ''} ${b.customer.mobile}`), h('td', inr(b.amount)), h('td', h('span.badge.info', b.status.replace('_', ' '))))))) : empty('📅', 'No bookings yet'));
}
async function leads() {
  const { items } = await api('GET', '/leads');
  return h('div', head('Partner enquiries', 'Clinics, artists, doctors and brands who filled the form on skirell.com. Onboard them from Clinics / Artists / Doctors.'), items.length ? h('table.s', h('thead', h('tr', h('th', 'When'), h('th', 'Who'), h('th', 'Type'), h('th', 'Contact'), h('th', 'Message'), h('th', 'Status'))),
    h('tbody', items.map((l) => h('tr', h('td', fmtDateTime(l.created_at)), h('td', h('b', l.name), h('div.small.muted', l.business)), h('td', l.kind), h('td.small', `${l.mobile} · ${l.city || ''}`), h('td.small', l.message || ''),
      h('td', h('select.t', { onchange: async (e) => { await api('POST', `/leads/${l.id}/status`, { status: e.target.value }); toast('Updated', 'ok'); } }, ...['new', 'contacted', 'onboarded', 'rejected'].map((s) => h('option', { value: s, selected: l.status === s }, s)))))))) : empty('📨', 'No enquiries yet'));
}

render();
