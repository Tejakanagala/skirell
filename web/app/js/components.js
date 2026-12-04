import { h, icon, ring, authImg, sheet, toast, spinner } from './ui.js';
import { session } from './api.js';
import { processSelfie } from './skinimg.js';
import { back, go } from './router.js';
import { openViewer, regionLegend } from './viewer.js';
import { api } from './api.js';

export const pageHead = (title, { fallback = '#/', right } = {}) =>
  h('div.pagehead', h('button.iconbtn', { 'aria-label': 'Back', onclick: () => back(fallback) }, icon('back')), h('h1.grow', title), right);

export function errBox() {
  const el = h('div.err', { role: 'alert' });
  el.show = (m) => { el.textContent = m || ''; };
  return el;
}
export async function withBusy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Please wait…';
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = label; }
}

export function findingIcon(k) {
  return { hydration: 'drop', oil: 'dots', texture: 'dots', sensitivity: 'leaf' }[k];
}

export function analysisCard(a, { onBuild, compact } = {}) {
  const f = a.findings, delta = a.delta;
  const rows = [['Hydration', f.hydration, 'drop'], ['Oil Level', f.oil, 'drop'], ['Texture', f.texture, 'dots'], ['Sensitivity', f.sensitivity, 'leaf']];
  return h('div.card',
    h('div.row.between', h('h2', 'Your Skin Analysis'), h('span.small', 'Analysis date: ' + new Date(a.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))),
    h('div.an-top',
      a.hasPhoto ? h('button.an-photo.zoomable', { 'aria-label': 'Enlarge photo and see highlighted areas', onclick: () => openViewer(a, { title: 'Your skin check' }) }, authImg(`/api/skin/photo/${a.id}`, session.token, 'Your selfie'), a.regions.length > 0 && h('span.hl-badge', `${a.regions.length} area${a.regions.length > 1 ? 's' : ''}`), h('span.zoom-ic', icon('search'))) : h('div.an-photo', icon('user')),
      h('div', h('div.small.center', { style: { fontWeight: 600 } }, 'Skin Health Score'),
        h('div.ring', ring(a.score), h('div.num', h('b', `${a.score}`), h('span', '/100'), h('span', { style: { color: '#7a64a8', fontWeight: 600 } }, a.band))),
        delta != null && h('div.small.center.delta.' + (delta >= 0 ? 'up' : 'down'), `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)} vs last`))),
    h('div.findings', h('div.k', 'Key Findings'), h('div.fgrid', rows.map(([k, v, ic]) => h('div.finding', icon(ic), h('span', h('span.muted', `${k}: `), h('b', v)))))),
    h('div.overall', icon('clipboard'), h('div', h('b', 'Overall: ' + a.overall), h('div', a.summary))),
    !compact && h('div.mt12', h('div', { style: { fontWeight: 600, marginBottom: '8px' } }, 'Focus Areas'), h('div.pills', a.focus.map((x) => h('span.pill', x)))),
    onBuild && h('button.btn.primary.block.mt12', { onclick: onBuild }, icon('clipboard'), 'Build My Plan', h('span.grow'), icon('chev')),
    h('p.small.muted.mt8', 'Cosmetic estimate from your answers and selfie. Not a medical diagnosis.'));
}

// Camera sheet (getUserMedia) → resolves a File or null
export function openCamera() {
  return new Promise((resolve) => {
    let stream, done = false, closeRef;
    const fin = (v, close) => { if (done) return; done = true; stream?.getTracks().forEach((t) => t.stop()); resolve(v); close?.(); };
    const video = h('video.cam', { autoplay: true, playsinline: true, muted: true });
    sheet((close) => (closeRef = close, h('div.col', h('h3', 'Take a selfie'), video,
      h('p.small.muted', 'Face the window or natural light. No filters, no makeup if possible.'),
      h('div.row', h('button.btn.ghost.grow', { onclick: () => fin(null, close) }, 'Cancel'),
        h('button.btn.primary.grow', { onclick: () => {
          const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
          const x = c.getContext('2d'); x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(video, 0, 0);
          c.toBlob((b) => fin(new File([b], 'selfie.jpg', { type: 'image/jpeg' }), close), 'image/jpeg', 0.92);
        } }, 'Capture')))), { onClose: () => fin(null) });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false })
      .then((s) => { stream = s; video.srcObject = s; })
      .catch(() => { toast('Camera not available. Use "Upload photo" instead.', 'bad'); fin(null, closeRef); });
  });
}

// Selfie picker. state.result = {blob, metrics, preview, luma} once a photo is processed.
export function selfiePicker(state, onChange) {
  const prev = h('div.selfie-prev', icon('camera'));
  const warn = h('div.note.hidden');
  const input = h('input', { type: 'file', accept: 'image/*', capture: 'user', class: 'hidden' });
  const gallery = h('input', { type: 'file', accept: 'image/*', class: 'hidden' });
  async function take(file) {
    if (!file) return;
    try {
      prev.replaceChildren(spinner());
      state.result = await processSelfie(file);
      prev.replaceChildren(h('img', { src: state.result.preview, alt: 'Your selfie preview' }));
      const l = state.result.luma;
      warn.classList.toggle('hidden', !(l < 70 || l > 215));
      warn.textContent = l < 70 ? 'This photo looks dark. For a better estimate, retake in bright, even light.' : 'This photo looks over-exposed. Try softer light, away from direct flash.';
      onChange?.(state.result);
    } catch (e) { prev.replaceChildren(icon('camera')); toast(e.message, 'bad'); }
  }
  input.onchange = () => take(input.files[0]);
  gallery.onchange = () => take(gallery.files[0]);
  const camBtn = h('button.btn.primary.grow', { onclick: async () => {
    if (navigator.mediaDevices?.getUserMedia) take(await openCamera()); else input.click();
  } }, icon('camera'), 'Take selfie');
  const el = h('div.col', prev, warn,
    h('ul.tips', h('li', 'Face the camera straight on, in natural light'), h('li', 'Remove glasses, tie hair back, no filters'), h('li', 'Your photo is private and only used for your analysis')),
    h('div.row', camBtn, h('button.btn.ghost.grow', { onclick: () => gallery.click() }, 'Upload photo')), input, gallery);
  return el;
}

export function slotPicker({ days, loadSlots, onPick, labelFn }) {
  let day = days[0], picked = null;
  const dayRow = h('div.days', { role: 'tablist' });
  const grid = h('div.slots');
  const info = h('p.small.muted.mt8');
  async function draw() {
    dayRow.replaceChildren(...days.map((d) => {
      const p = new Date(d + 'T12:00:00+05:30');
      return h('button.day' + (d === day ? '.on' : ''), { role: 'tab', 'aria-selected': d === day, onclick: () => { day = d; picked = null; onPick(null); draw(); } },
        h('small', p.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' })), h('b', p.toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' })), h('small', p.toLocaleDateString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' })));
    }));
    grid.replaceChildren(spinner());
    const slots = await loadSlots(day);
    info.textContent = slots.length ? '' : 'Closed on this day. Pick another date.';
    grid.replaceChildren(...slots.map((s) => h('button.slot' + (picked === s.start ? '.on' : ''), { disabled: !s.available, onclick: () => { picked = s.start; onPick(s.start); draw(); } }, labelFn(s.label))));
  }
  draw();
  return h('div', dayRow, grid, info);
}

export function requireLoginNote() {
  return h('div.card.center', h('p', 'Please log in to continue.'), h('button.btn.primary', { onclick: () => go(`#/login?next=${encodeURIComponent(location.hash)}`) }, 'Log in'));
}


// Upload helper shared by Update Selfie and the Curate wizard
export async function uploadAnalysis(photo, consent) {
  const f = new FormData();
  f.set('photo', photo.result.blob, 'selfie.jpg');
  f.set('metrics', JSON.stringify(photo.result.metrics));
  if (consent) f.set('aiConsent', '1');
  return api.upload('/skin/analysis', f);
}

export function consentBox(state, status) {
  state.consent = !!status.aiConsent;
  if (!status.aiAvailable) return h('div.note', 'Your photo is analysed privately on Skirell’s servers using image statistics. It is never shared.');
  return h('label.row.note', { style: { alignItems: 'flex-start', cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: state.consent, onchange: (e) => { state.consent = e.target.checked; } }),
    h('span', h('b', 'Use AI for a deeper face report'), h('div.small', 'If ticked, this photo is sent securely to our AI provider (Anthropic) only to generate your report. It is not used to identify you. You can leave it unticked for a basic estimate.')));
}

const CTA = { curate: ['#/curate?fast=1', 'sparkle', 'Curate Your Skin'], shop: ['#/shop', 'bag', 'Shop matched products'], consult: ['#/consult', 'video', 'Online Consultation'], clinic: ['#/clinics', 'clinic', 'Find a Clinic'] };
export function reportCard(rep, a) {
  if (!rep) return null;
  return h('div.col',
    h('div.card', h('div.row.between', h('b', 'Face report'), h('span.badge.' + (rep.provider === 'ai' ? 'ok' : 'info'), rep.provider === 'ai' ? '✨ AI analysis' : 'Estimate')),
      h('h3', { style: { marginTop: '8px' } }, rep.headline), h('p', rep.summary),
      rep.strengths?.length > 0 && h('div.pills.mt8', rep.strengths.map((x) => h('span.pill', '✓ ' + x)))),
    rep.problems?.length > 0 && h('div.card', h('b', 'What we found'), h('div.col.gap8.mt8', rep.problems.map((p) => h('div.flag.' + (p.severity === 'Severe' || p.severity === 'Extreme' ? 'avoid' : p.severity === 'Moderate' ? 'caution' : 'info'), h('div.row.between', h('b', p.name), p.severity && h('span.badge.info', p.severity)), p.note && h('div.small', p.note))))),
    rep.areas?.length > 0 && h('div.card', h('b', 'Marked areas on your photo'), h('p.small.muted', 'Tap your photo above to enlarge it and see these highlighted.'), h('div.mt8', regionLegend(rep.areas))),
    h('div.card', { style: { background: 'linear-gradient(120deg,#efe3f6,#f6e4e6)' } }, h('h3', 'Improve your skin'), h('p.small.muted', 'Next steps picked for your results'),
      h('div.col.mt8', (rep.recommendations || []).map((r) => { const c = CTA[r.type]; return c && h('button.btn.' + (r.type === 'curate' ? 'primary' : 'ghost') + '.block', { style: { justifyContent: 'flex-start', textAlign: 'left' }, onclick: () => go(c[0]) }, icon(c[1]), h('span', h('b', r.title || c[2]), h('div.small', { style: { fontWeight: 400, opacity: .85 } }, r.text))); }))),
    h('p.small.muted', rep.disclaimer || 'Cosmetic estimate – not a medical diagnosis.'));
}
