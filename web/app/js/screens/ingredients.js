// Ingredient Check ("Know What's Inside"). Guests allowed (server-enforced limits); saving/history need login.
// All text from users/labels/products is rendered as text nodes – never as HTML.
import { h, icon, toast, sheet, spinner, fmtDate, confirmSheet } from '../ui.js';
import { api, session } from '../api.js';
import { go } from '../router.js';
import { pageHead, errBox, withBusy } from '../components.js';
import { prefersReducedMotion } from '../illustration.js';

// ------------------------------------------------------------------ state (kept for Back / refresh within the tab)
const KEY = 'skirell.ic';
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } };
export const st = { text: '', uncertain: [], note: '', testData: false, source: null, product: null, inputMethod: 'manual', productCategory: '', minor: false, allergies: '', useProfile: false, result: null, req: null, idem: null, ...read() };
export const persist = () => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const reset = () => Object.assign(st, { text: '', uncertain: [], note: '', testData: false, source: null, product: null, inputMethod: 'manual', result: null, req: null, idem: null });
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const V1 = '/v1/ingredients';

const VERIFY = { user_entered: ['Entered by you', 'Please check it against the label on your pack.'], retailer_entered: ['From the retailer’s listing', 'Not independently verified – check it against your pack.'], verified: ['Verified formulation', ''], unverified: ['Unverified', 'Please check it against your pack.'] };
const DATA = { sample: ['Sample reference data – not verified', 'warn'], unverified: ['Reference data not yet reviewed', 'warn'], reviewed: ['Reviewed reference data', 'ok'] };
export const friendlyErr = (e) => (e.status === 429 ? e.message + (e.data?.retryAfter && e.data.retryAfter < 600 ? ` (try again in about ${Math.ceil(e.data.retryAfter / 60)} min)` : '') : e.message);

// ------------------------------------------------------------------ home
function scanHero() {
  const d = h('div.ic-hero');
  d.innerHTML = `<svg viewBox="0 0 320 170" role="img" aria-label="A product bottle being scanned">
    <defs><linearGradient id="icb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cbbbe6"/><stop offset="1" stop-color="#9a87bc"/></linearGradient>
    <linearGradient id="ics" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8d79b2" stop-opacity="0"/><stop offset=".5" stop-color="#8d79b2"/><stop offset="1" stop-color="#8d79b2" stop-opacity="0"/></linearGradient></defs>
    <rect x="132" y="14" width="56" height="14" rx="4" fill="#7a6791"/><rect x="142" y="26" width="36" height="12" fill="#b9a3d3"/>
    <rect x="116" y="36" width="88" height="124" rx="22" fill="url(#icb)"/>
    <rect x="128" y="62" width="64" height="62" rx="8" fill="#fffaf7" opacity=".95"/>
    <g fill="#b9a3d3"><rect x="136" y="72" width="40" height="5" rx="2.5"/><rect x="136" y="84" width="48" height="4" rx="2"/><rect x="136" y="94" width="44" height="4" rx="2"/><rect x="136" y="104" width="30" height="4" rx="2"/></g>
    <g class="ic-frame" fill="none" stroke="#8d79b2" stroke-width="3.5" stroke-linecap="round"><path d="M96 56v-14a8 8 0 0 1 8-8h14"/><path d="M224 56v-14a8 8 0 0 0-8-8h-14"/><path d="M96 134v14a8 8 0 0 0 8 8h14"/><path d="M224 134v14a8 8 0 0 1-8 8h-14"/></g>
    <rect class="ic-scan" x="100" y="40" width="120" height="3" rx="1.5" fill="url(#ics)"/>
    <g class="ic-chip c1"><rect x="14" y="40" width="64" height="20" rx="10" fill="#fff" stroke="#e4d9e2"/><text x="46" y="54" font-size="10" text-anchor="middle" fill="#5a4d68">Glycerin</text></g>
    <g class="ic-chip c2"><rect x="238" y="70" width="70" height="20" rx="10" fill="#fff" stroke="#e4d9e2"/><text x="273" y="84" font-size="10" text-anchor="middle" fill="#5a4d68">Niacinamide</text></g>
    <g class="ic-chip c3"><rect x="24" y="112" width="52" height="20" rx="10" fill="#fff" stroke="#e4d9e2"/><text x="50" y="126" font-size="10" text-anchor="middle" fill="#5a4d68">Aqua</text></g></svg>`;
  return d;
}

const TILES = [
  ['Scan ingredient label', 'Use your camera', 'camera', '#/ingredients/label?mode=camera'],
  ['Upload label photo', 'From your gallery', 'search', '#/ingredients/label?mode=upload'],
  ['Scan product barcode', 'Find it instantly', 'keypad', '#/ingredients/barcode'],
  ['Search a product', 'By brand or name', 'bag', '#/ingredients/search'],
  ['Paste ingredients', 'Type or paste a list', 'clipboard', '#/ingredients/manual'],
  ['Recent checks', 'Your history', 'layers', '#/ingredients/history'],
  ['Saved products', 'Your shortlist', 'star', '#/ingredients/saved'],
];

export async function icHome() {
  const usage = api.get(`/v1/ingredients/usage`).catch(() => null);
  const root = h('div', pageHead('Ingredient Check', { fallback: '#/' }));
  const info = h('div.ic-usage');
  root.append(h('div.content.col',
    h('div.card.ic-top', scanHero(), h('h1', 'Know What’s Inside'), h('p.muted', 'Understand the ingredients in your skincare and haircare products.')),
    h('div.ic-grid', TILES.map(([t, d, ic, href]) => h('button.ic-tile', { onclick: () => go(href) },
      h('span.ic-ico', icon(ic)), h('b', t), h('span.small.muted', d)))),
    info,
    h('div.note', 'Ingredient Check explains what ingredients are and what they are used for. It is general information, not medical advice, and it does not guarantee that a product is suitable or safe for you. We never ask for photos of your face here.')));
  const u = await usage;
  if (u) {
    const m = u.manualChecks;
    info.append(h('div.card.flat', h('div.row.between', h('span', 'Checks used today'), h('b', `${m.used} of ${m.limit}`)),
      u.subject === 'guest' && h('div.small.muted.mt8', 'You’re using Ingredient Check as a guest. ', h('button.linkbtn', { onclick: () => go('#/login?next=%23%2Fingredients') }, 'Log in'), ' to save reports and keep a history.'),
      u.reference && u.reference.approved === 0 && h('div.small.mt8', { style: { color: '#7a5614' } }, 'Reference data in this build is sample data and has not been reviewed by experts yet.')));
  }
  return root;
}

// ------------------------------------------------------------------ manual entry
export function icManual() {
  const ta = h('textarea.t', { rows: 7, maxlength: 6000, placeholder: 'e.g. Aqua, Glycerin, Niacinamide, Phenoxyethanol, Parfum…', 'aria-label': 'Ingredient list', style: { minHeight: '150px' } }, st.text);
  const count = h('div.small.muted');
  const upd = () => { const n = ta.value.split(/[,\n;]+/).filter((x) => x.trim()).length; count.textContent = n ? `About ${n} ingredient${n > 1 ? 's' : ''} detected` : 'Separate ingredients with commas or new lines.'; };
  ta.addEventListener('input', upd); upd();
  const cat = h('select.t', { 'aria-label': 'Product type' }, h('option', { value: '' }, 'Not sure / skip'), ...[['face_care', 'Face care'], ['body_care', 'Body care'], ['hair_care', 'Hair care'], ['sun_care', 'Sun care'], ['cleanser', 'Cleanser'], ['other', 'Other']].map(([v, l]) => h('option', { value: v, selected: st.productCategory === v }, l)));
  const allergies = h('input.t', { placeholder: 'e.g. fragrance, lanolin (optional)', maxlength: 300, value: st.allergies, 'aria-label': 'Ingredients I react to' });
  const useProfile = session.token ? h('input', { type: 'checkbox', checked: st.useProfile }) : null;
  const minor = h('input', { type: 'checkbox', checked: st.minor });
  const err = errBox();
  const go1 = h('button.btn.primary.block', { onclick: () => {
    if (!ta.value.trim()) { err.show('Please enter at least one ingredient.'); return; }
    Object.assign(st, { text: ta.value, uncertain: [], note: '', testData: false, source: null, product: null, inputMethod: 'manual', productCategory: cat.value, allergies: allergies.value, minor: minor.checked, useProfile: !!useProfile?.checked, result: null });
    persist(); go('#/ingredients/review');
  } }, icon('check'), 'Review ingredients');
  return h('div', pageHead('Paste ingredients', { fallback: '#/ingredients' }), h('div.content.col',
    h('label.f', { style: { marginTop: 0 } }, 'Ingredient list from the pack'), ta, count,
    h('details.card.flat', h('summary', { style: { cursor: 'pointer', fontWeight: 600 } }, 'Personalise this check (optional)'),
      h('label.f', 'Product type'), cat, h('label.f', 'Ingredients I react to'), allergies, h('div.hint', 'Used only for this check. Not stored unless you save the report.'),
      useProfile && h('label.row.mt12', { style: { fontSize: '14px' } }, useProfile, 'Also use the sensitivities saved in my profile'),
      h('label.row.mt12', { style: { fontSize: '14px' } }, minor, 'I am under 18')),
    err, go1));
}

// ------------------------------------------------------------------ product search
export function icSearch({ query }) {
  const input = h('input.t', { type: 'search', placeholder: 'Search by brand or product name', 'aria-label': 'Search products', autofocus: true });
  const out = h('div.col.mt12', { 'aria-live': 'polite' });
  let t, seq = 0;
  async function run() {
    const term = input.value.trim(), my = ++seq;
    if (term.length < 2) { out.replaceChildren(h('p.muted.small', 'Type at least 2 letters.')); return; }
    out.replaceChildren(spinner());
    try {
      const r = await api.get(`/v1/products/search?q=${encodeURIComponent(term)}&limit=12`);
      if (my !== seq) return;
      out.replaceChildren(...(r.items.length ? r.items.map(productCard) : [h('div.card.center', h('div', { style: { fontSize: '34px' } }, '🔎'), h('b', 'No products found'), h('p.muted.small', 'Try a different spelling, or paste the ingredient list from your pack.'), h('button.btn.primary', { onclick: () => go('#/ingredients/manual') }, 'Paste ingredients'))]));
    } catch (e) { if (my === seq) out.replaceChildren(h('div.fwarn', friendlyErr(e))); }
  }
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 350); });
  return h('div', pageHead('Search a product', { fallback: '#/ingredients' }), h('div.content', input, out,
    h('p.small.muted.mt12', 'Results come from Skirell’s own catalogue. Ingredient lists can change – always check the pack in your hand.')));
}
const productCard = (p) => h('button.card.flat.ic-prod', { onclick: () => openProduct(p.source, p.ref) },
  h('div', { style: { flex: 1, minWidth: 0, textAlign: 'left' } }, h('div.small.muted', p.brand || ''), h('b', p.name), h('div.small.muted', p.category || '')), icon('chev', 'chev'));
async function openProduct(source, ref) {
  try {
    const { product } = await api.get(`/v1/products/${source}/${ref}`);
    if (!product.ingredientsText) { toast('This product has no ingredient list on file. Paste it from the pack.'); return go('#/ingredients/manual'); }
    Object.assign(st, { uncertain: [], note: '', testData: false, text: product.ingredientsText, source: { source: product.source, ref: product.ref }, product: { name: product.name, brand: product.brand, verification: product.verification }, inputMethod: 'product', result: null });
    persist(); go('#/ingredients/review');
  } catch (e) { toast(friendlyErr(e), 'bad'); }
}

// ------------------------------------------------------------------ confirm (user verifies what was understood)
export async function icReview({ query }) {
  if (query.shop) { await openProduct('shop', query.shop); return h('div', spinner()); }   // openProduct navigates back here with the list loaded
  if (!st.text.trim()) return go('#/ingredients');
  let rows = [], busy = 0;
  const list = h('div.col.gap8'), summary = h('div.small.muted'), err = errBox();
  const analyseBtn = h('button.btn.primary.block', { onclick: () => withBusy(analyseBtn, doAnalyse) }, icon('sparkle'), 'Analyse ingredients');

  async function preview(text) {
    const my = ++busy;
    try {
      const r = await api.post(`${'/v1/ingredients'}/preview`, { ...(text != null ? { ingredients: text } : {}), ...(st.source && text == null ? { source: st.source } : {}) });
      if (my !== busy) return;
      rows = r.items; draw(r.counts);
    } catch (e) { err.show(friendlyErr(e)); }
  }
  const textOf = () => rows.map((r) => r.original).filter((x) => x.trim()).join('\n');
  function draw(counts) {
    summary.textContent = `${counts.identified} recognised · ${counts.unidentified} not recognised${counts.duplicates ? ` · ${counts.duplicates} repeated` : ''}`;
    analyseBtn.disabled = !rows.length;
    list.replaceChildren(...rows.map((r, i) => {
      const bad = r.status === 'unidentified', dup = r.status === 'duplicate', unsure = (st.uncertain || []).includes(r.original);
      const inp = h('input.t', { value: r.original, 'aria-label': `Ingredient ${i + 1}`, onchange: (e) => { st.uncertain = (st.uncertain || []).filter((x) => x !== r.original); persist(); rows[i] = { ...r, original: e.target.value }; if (!e.target.value.trim()) rows.splice(i, 1); refresh(); } });
      return h('div.ic-row' + (unsure ? '.unsure' : bad ? '.bad' : dup ? '.dup' : ''), h('span.ic-n', String(i + 1)), h('div', { style: { flex: 1, minWidth: 0 } }, inp,
        unsure && h('div.small.ic-unsure', 'Hard to read – please check this against your label.'),
        r.status === 'identified' && h('div.small.muted', '✓ Recognised as ', h('b', r.name)), dup && h('div.small', `Repeated – already listed as #${r.duplicateOf}`),
        bad && h('div.small', { style: { color: '#7a5614' } }, 'Not recognised – check the spelling against the label.', (r.suggestions || []).length > 0 && h('span', ' Did you mean: ', ...r.suggestions.map((s) => h('button.pill', { style: { marginLeft: '4px' }, onclick: () => { rows[i] = { ...r, original: s.name }; refresh(); } }, s.name))))),
        h('button.iconbtn', { 'aria-label': `Remove ingredient ${i + 1}`, onclick: () => { rows.splice(i, 1); refresh(); } }, icon('close')));
    }));
  }
  const refresh = () => { const t = textOf(); if (!t.trim()) { rows = []; draw({ identified: 0, unidentified: 0, duplicates: 0 }); return; } preview(t); };

  async function doAnalyse() {
    err.show('');
    const items = rows.map((r) => r.original.trim()).filter(Boolean);
    const body = { items, inputMethod: st.inputMethod, ...(st.source ? { source: st.source } : {}), ...(st.productCategory ? { productCategory: st.productCategory } : {}), minor: st.minor, language: 'en' };
    const al = st.allergies.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 20);
    if (al.length) { body.allergies = al; body.personalize = true; }
    if (st.useProfile && session.token) body.useProfile = true;
    try {
      st.result = await api.post(`${V1}/analyze`, body); st.req = body; st.idem = rid(); persist();
      go('#/ingredients/result');
    } catch (e) { err.show(friendlyErr(e)); if (e.status === 429) toast('You have reached the limit for now.', 'bad'); }
  }

  const prod = st.product;
  const root = h('div', pageHead('Check the list', { fallback: '#/ingredients' }), h('div.content.col',
    prod && h('div.card.flat', h('div.small.muted', prod.brand || ''), h('b', prod.name), h('div.small.muted', (VERIFY[prod.verification] || VERIFY.unverified).join(' – '))),
    st.testData && h('div.note.warn', { style: { marginTop: 0 } }, h('b', 'Test data. '), 'This text came from the test reader, not from your photo. Do not rely on it.'),
    st.inputMethod === 'label_photo' && !st.testData && h('div.note', { style: { marginTop: 0 } }, 'Read from your photo on this device. Highlighted lines were hard to read. ', st.note),
    st.inputMethod === 'barcode' && h('div.note', { style: { marginTop: 0 } }, 'Found by barcode. Formulations change between versions and countries – please compare this list with the pack in your hand.'),
    h('div.note', { style: { marginTop: 0 } }, 'Please check that this matches the label. Fix any spelling, remove extra lines or add anything missing. We never guess unreadable text.'),
    summary, list,
    h('button.btn.ghost.block', { onclick: () => { rows.push({ original: '', status: 'unidentified', suggestions: [] }); draw({ identified: rows.filter((r) => r.status === 'identified').length, unidentified: rows.filter((r) => r.status === 'unidentified').length, duplicates: 0 }); list.lastElementChild?.querySelector('input')?.focus(); } }, '+ Add an ingredient'),
    err, analyseBtn));
  await preview(st.text);
  return root;
}

// ------------------------------------------------------------------ result
const countUp = (el, to) => { if (prefersReducedMotion() || to < 2) { el.textContent = to; return; } const t0 = performance.now(); const f = (t) => { const k = Math.min(1, (t - t0) / 650); el.textContent = Math.round(to * k); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); };
const LEVEL = { info: ['info', 'icon:sparkle'], note: ['note', 'icon:clipboard'], attention: ['attention', 'icon:shield'] };

export function icResult() {
  if (!st.result) return go('#/ingredients');
  return renderResult(st.result, { live: true });
}
function renderResult(r, { live = false, savedAt = null } = {}) {
  const prod = r.formulation?.product, verify = VERIFY[r.formulation?.verification] || VERIFY.unverified, data = DATA[r.dataStatus] || DATA.unverified;
  const num = (label, key, cls) => { const v = h('b', '0'); setTimeout(() => countUp(v, r.counts[key]), 150); return h('div.ic-stat' + (cls ? '.' + cls : ''), v, h('span', label)); };
  const srcById = Object.fromEntries((r.evidence?.sources || []).map((s) => [s.id, s]));

  const header = h('div.card', h('div.small.muted', prod?.brand || (savedAt ? `Saved ${fmtDate(savedAt)}` : 'Your ingredient list')), h('h2', prod?.name || st.product?.name || 'Ingredient report'),
    h('div.pills.mt8', h('span.pill', verify[0]), h('span.badge.' + data[1], data[0]), h('span.pill', r.evidence.lastReviewedAt ? `Evidence reviewed ${fmtDate(r.evidence.lastReviewedAt)}` : 'No reviewed evidence yet')),
    verify[1] && h('p.small.muted.mt8', verify[1]),
    h('div.ic-stats', num('Recognised', 'identified'), num('Not recognised', 'unidentified', r.counts.unidentified ? 'warn' : ''), r.counts.duplicates ? num('Repeated', 'duplicates') : null),
    h('div.ic-cloud', r.ingredients.filter((i) => i.status === 'identified').map((i, k) => h('span.ic-pop', { style: { '--i': Math.min(k, 24) } }, i.ingredient.name))));

  const fnd = h('div.col.gap8', r.findings.map((f) => {
    const [cls] = LEVEL[f.level] || LEVEL.info, personal = /allergy/.test(f.type);
    const src = (f.evidenceIds || []).map((id) => srcById[id]).filter(Boolean);
    return h('div.ic-find.' + cls, h('div.row.between', h('b', personal ? 'For you' : f.level === 'attention' ? 'Worth checking' : f.level === 'note' ? 'Good to know' : 'About this list'), f.basis === 'unreviewed' && h('span.badge.warn', 'Sample data')),
      h('div', f.message), src.map((s) => s.sourceUrl ? h('a.small', { href: s.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, `Source: ${s.sourceName}`) : h('span.small.muted', `Source: ${s.sourceName}`)));
  }));
  const ev = h('div.card.flat', h('b', 'Evidence'), h('p.small', r.evidence.status === 'none_reviewed' ? 'No reviewed safety evidence is loaded for these ingredients yet, so this report describes what the ingredients are used for – it does not say whether they suit you.'
    : r.evidence.status === 'partial' ? `Reviewed evidence is available for ${r.evidence.ingredientsWithEvidence} of ${r.evidence.ingredientsTotal} recognised ingredients.` : 'Reviewed evidence is available for all recognised ingredients.'),
    r.evidence.sources.length > 0 && h('div.col.gap8', r.evidence.sources.map((s) => h('div.small', s.sourceUrl ? h('a', { href: s.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, s.sourceName) : s.sourceName, ` · ${s.quality} quality${s.jurisdiction ? ` · ${s.jurisdiction}` : ''}`))));

  const cards = r.ingredients.map((i) => ingredientCard(i, r));
  const limits = h('details.card.flat', { open: true }, h('summary', { style: { cursor: 'pointer', fontWeight: 600 } }, 'Important limitations'), h('ul.tips', r.limitations.map((l) => h('li', l))));
  const react = h('details.card.flat', h('summary', { style: { cursor: 'pointer', fontWeight: 600 } }, 'Had a reaction to a product?'), h('p.small', r.safetyNote));

  const actions = h('div.col.gap8',
    live && h('button.btn.primary.block', { onclick: saveAnalysis }, icon('check'), 'Save analysis'),
    live && h('button.btn.ghost.block', { onclick: saveProductSheet }, icon('star'), 'Save product'),
    live && h('button.btn.ghost.block', { onclick: (e) => withBusy(e.currentTarget, explainSheet) }, icon('sparkle'), 'Explain in plain language'),
    h('button.btn.ghost.block', { disabled: true, title: 'Coming in a later update' }, icon('layers'), 'Check with my routine – coming soon'),
    h('button.btn.ghost.block', { onclick: () => reportSheet(null, prod) }, icon('clipboard'), 'Report incorrect information'),
    h('button.btn.ghost.block', { onclick: () => go('#/consult') }, icon('video'), 'Consult a dermatologist'),
    h('button.btn.ghost.block', { onclick: () => { reset(); persist(); go('#/ingredients'); } }, icon('camera'), 'Check another product'));

  async function explainSheet() {
    try {
      const { items, note, state, provider } = await api.post(`${V1}/explain`, { items: st.req?.items, ...(st.source ? { source: st.source } : {}), ...(st.productCategory ? { productCategory: st.productCategory } : {}), language: 'en' });
      sheet((close) => h('div.col', h('h3', 'In plain language'),
        state === 'ok' ? h('div.col.gap8', items.map((it) => h('div.ic-find.info', h('div', it.text), it.reworded && h('div.small.muted', 'Reworded by AI from the reviewed sentence: “' + it.original + '”'),
          (it.sources || []).map((x) => (x.url ? h('a.small', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, `Source: ${x.name}`) : h('span.small.muted', `Source: ${x.name}`)))))) : h('p.small', note),
        state === 'ok' && h('p.small.muted', note), provider === 'anthropic' && h('p.small.muted', 'AI only rephrases reviewed statements; it adds no new information.'), h('button.btn.ghost.block', { onclick: close }, 'Close')), { center: true });
    } catch (er) { toast(friendlyErr(er), 'bad'); }
  }
  async function saveAnalysis(e) {
    if (!session.token) { toast('Please log in to save your analysis.'); return go('#/login?next=%23%2Fingredients%2Fresult'); }
    await withBusy(e.currentTarget, async () => {
      try { await api.post(`${V1}/save`, { ...st.req, name: st.product?.name }, { 'Idempotency-Key': st.idem || rid() }); toast('Saved to your history', 'ok'); } catch (er) { toast(friendlyErr(er), 'bad'); }
    });
  }
  function saveProductSheet() {
    if (!session.token) { toast('Please log in to save products.'); return go('#/login?next=%23%2Fingredients%2Fresult'); }
    const name = h('input.t', { placeholder: 'Product name', maxlength: 100, value: st.product?.name || '' });
    sheet((close) => h('div.col', h('h3', 'Save this product'), name, h('div.row', h('button.btn.ghost.grow', { onclick: close }, 'Cancel'), h('button.btn.primary.grow', { onclick: async () => {
      if (!name.value.trim()) return;
      try { await api.post(`${V1}/saved-products`, { source: st.source?.source || 'manual', ref: st.source?.ref || r.formulation.hash, name: name.value.trim(), brand: st.product?.brand || undefined, ingredients: (st.req?.items || []).join(', ') || st.text }); toast('Saved', 'ok'); close(); } catch (er) { toast(friendlyErr(er), 'bad'); }
    } }, 'Save'))), { center: true });
  }

  return h('div', pageHead('Your ingredient report', { fallback: '#/ingredients' }), h('div.content.col',
    savedAt && h('div.note', { style: { marginTop: 0 } }, `Saved analysis from ${fmtDate(savedAt)}. Reference data may have been updated since.`),
    header, r.findings.length > 0 && h('h3', 'What stands out'), fnd, ev,
    h('h3', 'Ingredient by ingredient'), h('div.col.gap8', cards), limits, react,
    !session.token && h('div.note', 'Guest mode: log in to save reports and keep a history.'),
    actions, h('p.small.muted.center', 'No score is given because a number would suggest a certainty these labels cannot provide.')));
}

function ingredientCard(i, r) {
  const open = h('div.ic-body.hidden');
  const head = h('button.ic-head', { 'aria-expanded': 'false', onclick: () => { const on = open.classList.toggle('hidden') === false; head.setAttribute('aria-expanded', String(on)); head.classList.toggle('on', on); } },
    h('span.ic-n', String(i.position)), h('div', { style: { flex: 1, minWidth: 0, textAlign: 'left' } },
      h('b', i.ingredient?.name || i.original), i.status === 'identified' && h('div.small.muted', i.ingredient.functions.map((f) => f.label).join(' · ') || 'No function listed'),
      i.status === 'unidentified' && h('div.small', { style: { color: '#7a5614' } }, 'Not recognised – not assessed'), i.status === 'duplicate' && h('div.small.muted', `Repeat of #${i.duplicateOf}`)),
    i.optional && h('span.badge.info', 'May contain'), icon('chev', 'chev'));
  if (i.status === 'identified') {
    const ing = i.ingredient;
    open.append(h('p.small', ing.description || 'No description yet.'), h('div.small.muted', `Information status: ${ing.reviewStatus === 'approved' ? 'reviewed' : ing.reviewStatus === 'test_data' ? 'sample data – not verified' : 'not yet reviewed'}`),
      i.warnings.map((w) => h('div.ic-find.note.mt8', h('div', w.message), w.source?.url ? h('a.small', { href: w.source.url, target: '_blank', rel: 'noopener noreferrer' }, `Source: ${w.source.name}`) : h('span.small.muted', `Source: ${w.source?.name}`))),
      i.evidence.length ? h('div.col.gap8.mt8', i.evidence.map((e) => h('div.small', h('b', e.sourceName), e.sourceUrl && h('a', { href: e.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, ' (link)'), h('div', e.summary), e.concentrationRestrictions && h('div.muted', `Restrictions: ${e.concentrationRestrictions}`), h('div.muted', [e.jurisdiction, e.productType, e.publicationDate].filter(Boolean).join(' · '))))) : h('div.small.muted.mt8', 'No reviewed evidence is loaded for this ingredient.'),
      h('div.row.mt8', h('button.btn.small.ghost', { onclick: () => detailsSheet(ing.id) }, 'Full ingredient details'), h('button.btn.small.ghost', { onclick: () => reportSheet(ing.id) }, 'Report an error')));
  } else if (i.status === 'unidentified') {
    open.append(h('p.small', 'We could not match this text to a known ingredient. It may be a typo, a brand-specific name or an unreadable label.'),
      (i.suggestions || []).length > 0 && h('div.small', 'Did you mean: ', ...i.suggestions.map((s) => h('button.pill', { style: { marginLeft: '4px' }, onclick: () => { st.text = (st.req?.items || []).map((x) => (x === i.original ? s.name : x)).join('\n'); persist(); go('#/ingredients/review'); } }, s.name))));
  } else open.append(h('p.small', 'This ingredient is already listed earlier in the list.'));
  return h('div.ic-card', head, open);
}

async function detailsSheet(id) {
  try {
    const { ingredient: g } = await api.get(`${V1}/${id}`);
    sheet(h('div.col', h('h3', g.name), h('div.small.muted', g.category || ''), h('p', g.description || ''), g.aliases.length > 0 && h('div.small', h('b', 'Also called: '), g.aliases.join(', ')),
      h('div.small.muted', `Information status: ${g.reviewStatus === 'approved' ? 'reviewed' : g.reviewStatus === 'test_data' ? 'sample data – not verified' : 'not yet reviewed'}`), g.evidence.length === 0 && h('div.small.muted', 'No reviewed evidence is loaded for this ingredient.')), { center: true });
  } catch (e) { toast(friendlyErr(e), 'bad'); }
}
function reportSheet(ingredientId, prod) {
  const msg = h('textarea.t', { placeholder: 'What looks wrong or out of date?', maxlength: 1000 });
  sheet((close) => h('div.col', h('h3', 'Report incorrect information'), h('p.small.muted', 'Don’t include personal or medical details. Our team reviews every report.'), msg,
    h('div.row', h('button.btn.ghost.grow', { onclick: close }, 'Cancel'), h('button.btn.primary.grow', { onclick: async () => {
      try { await api.post(`${V1}/report`, { message: msg.value, ...(ingredientId ? { ingredientId } : {}), ...(prod?.ref ? { productRef: `${prod.source}:${prod.ref}` } : {}) }); toast('Thank you – we will review it', 'ok'); close(); } catch (e) { toast(friendlyErr(e), 'bad'); }
    } }, 'Send'))), { center: true });
}

// ------------------------------------------------------------------ history + saved products (login required)
const emptyArt = (txt, sub, cta) => h('div.card.center', h('div', { style: { fontSize: '40px' } }, '🧴'), h('h3', txt), h('p.muted', sub), cta);

export async function icHistory() {
  const list = h('div.col.gap8'), more = h('button.btn.ghost.block.hidden', 'Load more');
  const body = h('div.content.col');
  const empty = () => emptyArt('Nothing saved yet', 'Analyses you save will appear here.', h('button.btn.primary', { onclick: () => go('#/ingredients') }, 'Check a product'));
  let cursor = null;
  async function load() {
    const r = await api.get(`${V1}/history?limit=15${cursor ? `&cursor=${cursor}` : ''}`);
    for (const c of r.items) list.append(h('div.card.flat.item', { style: { alignItems: 'center' } },
      h('button', { style: { flex: 1, textAlign: 'left', background: 'none', border: 0, cursor: 'pointer', padding: 0 }, onclick: () => go(`#/ingredients/history/${c.id}`) }, h('b', c.productLabel || 'Ingredient check'), h('div.small.muted', `${fmtDate(c.createdAt)} · ${c.identified} recognised${c.unidentified ? ` · ${c.unidentified} not recognised` : ''}`)),
      h('button.iconbtn', { 'aria-label': 'Delete this saved analysis', onclick: async (e) => {
        if (!(await confirmSheet('Delete this analysis?', 'It will be removed from your history.', 'Delete', true))) return;
        await api.del(`${V1}/history/${c.id}`); e.target.closest('.card').remove(); toast('Deleted');
        if (!list.children.length) body.replaceChildren(empty());
      } }, icon('trash'))));
    cursor = r.nextCursor; more.classList.toggle('hidden', !cursor);
  }
  more.onclick = load;
  await load();
  body.append(...(list.children.length ? [list, more, h('p.small.muted', 'Saved analyses are private to you and are deleted automatically after the retention period. You can delete them any time.')] : [empty()]));
  return h('div', pageHead('Recent checks', { fallback: '#/ingredients' }), body);
}
export async function icHistoryItem({ params }) {
  const { check } = await api.get(`${V1}/history/${params.id}`);
  return renderResult(check.result, { live: false, savedAt: check.createdAt });
}
export async function icSaved() {
  const { items } = await api.get(`${V1}/saved-products`);
  const list = h('div.col.gap8');
  const draw = (arr) => list.replaceChildren(...arr.map((p) => h('div.card.flat', h('div.small.muted', p.brand || ''), h('b', p.name),
    h('div.row.mt8', h('button.btn.small.primary', { onclick: () => { Object.assign(st, { uncertain: [], note: '', testData: false, text: p.ingredients, source: p.source === 'manual' ? null : { source: p.source, ref: p.ref }, product: { name: p.name, brand: p.brand, verification: p.source === 'manual' ? 'user_entered' : 'retailer_entered' }, inputMethod: p.source === 'manual' ? 'manual' : 'product', result: null }); persist(); go('#/ingredients/review'); } }, 'Check ingredients'),
      h('button.btn.small.ghost', { onclick: async () => { await api.del(`${V1}/saved-products/${p.id}`); p.gone = true; draw(arr.filter((x) => !x.gone)); toast('Removed'); } }, 'Remove')))));
  draw(items);
  return h('div', pageHead('Saved products', { fallback: '#/ingredients' }), h('div.content.col', items.length ? list : emptyArt('No saved products', 'Save a product from its report to find it here.', h('button.btn.primary', { onclick: () => go('#/ingredients/search') }, 'Search a product'))));
}
