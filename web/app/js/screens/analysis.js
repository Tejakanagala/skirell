import { h, icon, toast, inr, fmtDate, empty } from '../ui.js';
import { api, ApiError } from '../api.js';
import { go } from '../router.js';
import { pageHead, selfiePicker, analysisCard, withBusy, errBox, uploadAnalysis, consentBox, reportCard } from '../components.js';
import { openViewer, regionLayer, regionLegend } from '../viewer.js';
import { pay } from '../pay.js';
import { authImg } from '../ui.js';
import { session } from '../api.js';

// "Get Your Analysis" / "Update Selfie":  1st check FREE · every re-check is paid
export async function analysis() {
  const root = h('div');
  const draw = async () => {
    const st = await api.get('/skin/analysis/status');
    root.replaceChildren(pageHead(st.count ? 'Update Selfie' : 'Get Your Analysis'), h('div.content', st.free || st.creditAvailable ? capture(st) : paywall(st)));
  };
  const paywall = (st) => {
    const err = errBox();
    const btn = h('button.btn.primary.block', { onclick: () => withBusy(btn, async () => {
      err.show('');
      try {
        const c = await api.post('/skin/analysis/checkout');
        if (!c.alreadyPaid) { const r = await pay('analysis', c.refId); if (!r?.ok) return err.show('Payment was not completed. Please try again.'); toast('Payment successful', 'ok'); }
        await draw();
      } catch (e) { err.show(e.message); }
    }) }, `Pay ${inr(st.price)} & re-check`);
    return h('div.col', h('div.card.center', h('div', { style: { fontSize: '36px' } }, '🔍'), h('h2', 'Skin re-check'), h('p.muted', 'Your first analysis was free. Track your progress with a new check.'), h('h1', { style: { margin: '6px 0' } }, inr(st.price)), h('span.badge.info', 'per re-check')),
      h('div.card', h('b', 'Every check includes'), h('ul.tips', h('li', 'Skin score and key findings'), h('li', 'Problem areas highlighted on your photo'), h('li', 'Full face report with what to improve'), h('li', 'Before/after comparison and progress chart'))),
      err, btn, h('button.btn.ghost.block', { onclick: () => go('#/progress') }, 'View my progress so far'));
  };
  const capture = (st) => {
    const state = {}, err = errBox();
    const btn = h('button.btn.primary.block', { disabled: true, onclick: () => withBusy(btn, async () => {
      err.show('');
      try {
        const r = await uploadAnalysis(state, state.consent);
        toast('Analysis saved', 'ok');
        sessionStorage.setItem('skirell.justAnalysed', JSON.stringify({ quizDone: r.quizDone }));
        go(`#/analysis/report/${r.analysis.id}`);
      } catch (e) { if (e.status === 402) { await draw(); toast(e.message, 'bad'); } else err.show(e.message); }
    }) }, 'Analyse my skin');
    return h('div.col', st.free ? h('div.card.flat.center', h('span.badge.ok', '🎁 Your first analysis is free')) : h('div.card.flat.center', h('span.badge.ok', 'Re-check paid ✓')),
      selfiePicker(state, () => { btn.disabled = false; }), consentBox(state, st), err, btn,
      h('div.note', 'We estimate hydration, oil, texture and sensitivity from your selfie and mark areas that deserve attention. It is a cosmetic guide, not a medical diagnosis. For skin conditions, please consult a dermatologist.'));
  };
  await draw();
  return root;
}

// Report for one check (latest by default): photo + highlights, score, AI report, improve options, compare
export async function analysisReport({ params }) {
  const id = params.id;
  const [{ analysis: a }, { items }] = await Promise.all([id ? api.get(`/skin/analysis/${id}`) : api.get('/skin/analysis/latest'), api.get('/skin/analysis/history')]);
  if (!a) return go('#/analysis');
  const idx = items.findIndex((x) => x.id === a.id);
  const prev = idx > 0 ? items[idx - 1] : null;
  const meta = JSON.parse(sessionStorage.getItem('skirell.justAnalysed') || '{}');
  return h('div', pageHead('Your face report', { fallback: '#/', right: items.length > 1 ? h('button.iconbtn', { 'aria-label': 'Progress', onclick: () => go('#/progress') }, icon('layers')) : null }),
    h('div.content.col', analysisCard(a, {}),
      h('button.btn.ghost.block', { onclick: () => openViewer(a, { title: 'Your skin check' }) }, icon('search'), a.regions.length ? 'Enlarge photo & see highlighted areas' : 'Enlarge photo'),
      reportCard(a.report, a),
      prev && h('button.btn.primary.block', { onclick: () => go(`#/compare?a=${prev.id}&b=${a.id}`) }, icon('layers'), `Compare with ${fmtDate(prev.createdAt)}`),
      items.length > 1 && h('button.btn.ghost.block', { onclick: () => go('#/progress') }, 'See my progress'),
      !meta.quizDone && h('div.card', h('b', 'Improve accuracy'), h('p.muted.small', 'Answer 6 quick questions about your skin so we can tailor results and your routine.'), h('button.btn.ghost', { onclick: () => go('#/curate') }, 'Take skin-type questionnaire')),
      h('button.btn.ghost.block', { onclick: () => go('#/') }, icon('check'), 'Back to Home')));
}

function chart(items) {
  const W = 320, H = 150, P = 26;
  const xs = items.map((_, i) => P + (items.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (items.length - 1)));
  const lo = Math.max(0, Math.min(...items.map((i) => i.score)) - 8), hi = Math.min(100, Math.max(...items.map((i) => i.score)) + 8);
  const ys = items.map((i) => H - 24 - ((i.score - lo) / Math.max(1, hi - lo)) * (H - 48));
  const path = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join(' ');
  const area = `${path} L${xs.at(-1).toFixed(1)} ${H - 24} L${xs[0].toFixed(1)} ${H - 24} Z`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Skin score over time');
  svg.innerHTML = `<defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a87bc" stop-opacity=".35"/><stop offset="1" stop-color="#9a87bc" stop-opacity="0"/></linearGradient></defs>
    <line x1="${P}" y1="${H - 24}" x2="${W - P}" y2="${H - 24}" stroke="#e4d9e2"/><path d="${area}" fill="url(#cg)"/><path d="${path}" fill="none" stroke="#8d79b2" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${items.map((it, i) => `<circle cx="${xs[i].toFixed(1)}" cy="${ys[i].toFixed(1)}" r="4.5" fill="#fff" stroke="#8d79b2" stroke-width="2.5"/><text x="${xs[i].toFixed(1)}" y="${(ys[i] - 9).toFixed(1)}" font-size="11" text-anchor="middle" fill="#2f2536" font-weight="600">${Number(it.score)}</text>`).join('')}`;
  return svg;
}

export async function progress() {
  const { items } = await api.get('/skin/analysis/history');
  if (!items.length) return h('div', pageHead('My progress'), h('div.content', empty('📈', 'No checks yet', 'Take your first skin analysis – it is free.', h('button.btn.primary.mt12', { onclick: () => go('#/analysis') }, 'Get Your Analysis'))));
  const sel = new Set(items.length > 1 ? [items[0].id, items.at(-1).id] : [items[0].id]);
  const cmp = h('button.btn.primary.block', { onclick: () => { const [a, b] = [...sel]; go(`#/compare?a=${a}&b=${b}`); } }, icon('layers'), 'Compare selected');
  const list = h('div.col.gap8');
  const drawList = () => {
    cmp.disabled = sel.size !== 2;
    cmp.textContent = sel.size === 2 ? 'Compare selected' : 'Select 2 checks to compare';
    list.replaceChildren(...[...items].reverse().map((it, k) => {
      const on = sel.has(it.id);
      const first = it === items[0];
      return h('div.card.flat.item', { style: { alignItems: 'center', borderColor: on ? 'var(--brand)' : undefined } },
        items.length > 1 && h('input', { type: 'checkbox', checked: on, 'aria-label': 'Select for comparison', onchange: (e) => { if (e.target.checked) { if (sel.size >= 2) sel.delete([...sel][0]); sel.add(it.id); } else sel.delete(it.id); drawList(); } }),
        h('button.an-photo.zoomable', { style: { width: '56px', height: '74px', borderRadius: '10px', flex: 'none' }, onclick: () => openViewer(it) }, authImg(`/api/skin/photo/${it.id}`, session.token, 'Selfie')),
        h('div.grow', h('b', fmtDate(it.createdAt)), h('div.small.muted', `${it.band} · ${it.regions.length} area${it.regions.length === 1 ? '' : 's'} marked${first ? ' · first check (free)' : ''}`)),
        h('div', h('b', { style: { fontSize: '20px' } }, it.score), h('button.linkbtn', { style: { display: 'block' }, onclick: () => go(`#/analysis/report/${it.id}`) }, 'Report')));
    }));
  };
  drawList();
  const first = items[0], last = items.at(-1), d = last.score - first.score;
  return h('div', pageHead('My progress', { fallback: '#/' }), h('div.content.col',
    h('div.card', h('div.row.between', h('b', 'Skin score over time'), items.length > 1 && h('span.badge.' + (d >= 0 ? 'ok' : 'bad'), `${d >= 0 ? '▲' : '▼'} ${Math.abs(d)} since first`)), h('div.mt8', chart(items)),
      h('div.row.between.small.muted', h('span', fmtDate(first.createdAt)), h('span', fmtDate(last.createdAt)))),
    items.length > 1 ? cmp : h('div.card.center', h('p', 'Do a re-check to see your progress and compare before & after.')),
    h('button.btn.ghost.block', { onclick: () => go('#/analysis') }, icon('camera'), 'Re-check my skin'),
    h('h3', 'All checks'), list));
}

export async function compare({ query }) {
  if (!query.a || !query.b) return go('#/progress');
  const c = await api.get(`/skin/compare?a=${query.a}&b=${query.b}`);
  let pos = 50, hl = false;
  const mk = (a) => h('div.cmp-layer', authImg(`/api/skin/photo/${a.id}`, session.token, ''), regionLayer(a.regions));
  const after = mk(c.after), before = mk(c.before);
  before.classList.add('top');
  const handle = h('div.cmp-handle', h('span', '⇆'));
  const stage = h('div.cmp-stage', after, before, handle, h('span.cmp-tag.l', 'Before'), h('span.cmp-tag.r', 'After'));
  const upd = () => { before.style.clipPath = `inset(0 ${100 - pos}% 0 0)`; handle.style.left = pos + '%'; stage.classList.toggle('hl-on', hl); };
  const range = h('input', { type: 'range', min: 0, max: 100, value: 50, 'aria-label': 'Before / after slider', style: { width: '100%' }, oninput: (e) => { pos = +e.target.value; upd(); } });
  const hlBtn = h('button.pill', { onclick: () => { hl = !hl; hlBtn.classList.toggle('on', hl); upd(); } }, 'Highlight problem areas');
  upd();
  const dir = { better: ['▲', 'ok'], worse: ['▼', 'bad'], same: ['＝', 'info'] };
  const delta = c.scoreDelta;
  return h('div', pageHead('Before & after', { fallback: '#/progress' }), h('div.content.col',
    h('div.row.between.small.muted', h('span', 'Before · ' + fmtDate(c.before.createdAt)), h('span', 'After · ' + fmtDate(c.after.createdAt))),
    stage, range, h('div.row', { style: { justifyContent: 'space-between' } }, hlBtn, h('button.btn.small.ghost', { onclick: () => openViewer(c.after, { title: 'After' }) }, icon('search'), 'Enlarge after')),
    h('div.card', h('div.row.between', h('b', 'What changed'), h('span.badge.' + (c.provider === 'ai' ? 'ok' : 'info'), c.provider === 'ai' ? '✨ AI analysis' : 'Estimate')),
      h('div.row', { style: { margin: '10px 0' } }, h('b', { style: { fontSize: '26px' } }, `${c.before.score} → ${c.after.score}`), h('span.badge.' + (delta >= 0 ? 'ok' : 'bad'), `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)} pts`)), h('p', c.summary)),
    h('div.card', h('b', 'Details'), h('div.col.gap8.mt8', c.changes.map((x) => h('div.row.between', h('span', x.metric), h('span.small', `${x.from} → ${x.to} `, h('span.badge.' + dir[x.direction][1], dir[x.direction][0])))))),
    c.aiChanges?.length > 0 && h('div.card', h('b', 'AI observations'), h('div.col.gap8.mt8', c.aiChanges.map((x) => h('div', h('div.row.between', h('b', x.metric), h('span.badge.' + dir[x.direction][1], dir[x.direction][0])), h('div.small', x.note))))),
    h('button.btn.primary.block', { onclick: () => go('#/curate?fast=1') }, icon('sparkle'), 'Improve my skin – Curate Your Skin'),
    h('p.small.muted', 'Photos taken in different lighting can look different. Cosmetic comparison, not medical advice.')));
}
