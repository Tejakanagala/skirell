import { h, icon, authImg } from './ui.js';
import { session } from './api.js';

export const REGION_COLOR = { Redness: '#e5586d', 'Dark spot': '#6b4aa8', Texture: '#e0993a', Shine: '#3aa5c9', 'Area of attention': '#8d79b2' };

// Overlay markers (positions are % of the 3:4 photo)
export function regionLayer(regions) {
  return h('div.hl-layer', regions.map((r, i) => h('span.hl', { style: { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.r * 200 + '%', '--c': REGION_COLOR[r.type] || REGION_COLOR['Area of attention'] }, title: r.label || r.type }, h('i', String(i + 1)))));
}

export function regionLegend(regions) {
  return h('div.col.gap8', regions.map((r, i) => h('div.legend', h('span.hl-dot', { style: { background: REGION_COLOR[r.type] || REGION_COLOR['Area of attention'] } }, String(i + 1)), h('div', h('b', r.label || r.type), r.note && h('div.small.muted', r.note)))));
}

// Full-screen photo viewer: enlarge (buttons / wheel / double-tap / pinch), drag to pan, toggle highlights
export function openViewer(a, { title = 'Your photo' } = {}) {
  const ov = document.getElementById('overlay');
  const close = () => { ov.replaceChildren(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  let scale = 1, tx = 0, ty = 0, showHl = a.regions.length > 0;
  const stage = h('div.vstage', authImg(`/api/skin/photo/${a.id}`, session.token, 'Your selfie'));
  const layer = regionLayer(a.regions);
  stage.append(layer);
  const frame = h('div.vframe', stage);
  const apply = () => {
    scale = Math.min(4, Math.max(1, scale));
    if (scale === 1) { tx = 0; ty = 0; }
    stage.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`;
    layer.classList.toggle('off', !showHl);
    zl.textContent = Math.round(scale * 100) + '%';
  };
  const zl = h('span.small', { style: { color: '#fff', minWidth: '44px', textAlign: 'center' } }, '100%');
  const pts = new Map();
  let lastDist = 0, lastTap = 0;
  frame.addEventListener('pointerdown', (e) => { frame.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = Date.now(); if (now - lastTap < 300) { scale = scale > 1 ? 1 : 2.5; apply(); } lastTap = now; });
  frame.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (pts.size === 2) { const [p1, p2] = [...pts.values()]; const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y); if (lastDist) { scale *= dist / lastDist; apply(); } lastDist = dist; }
    else if (scale > 1) { tx += e.clientX - p.x; ty += e.clientY - p.y; const lim = (scale - 1) * frame.clientWidth / 2; tx = Math.max(-lim, Math.min(lim, tx)); ty = Math.max(-lim, Math.min(lim, ty)); apply(); }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  const up = (e) => { pts.delete(e.pointerId); lastDist = 0; };
  frame.addEventListener('pointerup', up); frame.addEventListener('pointercancel', up);
  frame.addEventListener('wheel', (e) => { e.preventDefault(); scale *= e.deltaY < 0 ? 1.15 : 0.87; apply(); }, { passive: false });
  const hlBtn = h('button.pill' + (showHl ? '.on' : ''), { disabled: !a.regions.length, onclick: () => { showHl = !showHl; hlBtn.classList.toggle('on', showHl); apply(); } }, a.regions.length ? 'Highlight problem areas' : 'No areas highlighted');
  ov.replaceChildren(h('div.viewer', { role: 'dialog', 'aria-modal': 'true' },
    h('div.vbar', h('b', { style: { color: '#fff' } }, title), h('button.iconbtn', { style: { color: '#fff' }, 'aria-label': 'Close', onclick: close }, icon('close'))),
    frame,
    h('div.vtools', h('button.btn.small', { 'aria-label': 'Zoom out', onclick: () => { scale /= 1.3; apply(); } }, '−'), zl, h('button.btn.small', { 'aria-label': 'Zoom in', onclick: () => { scale *= 1.3; apply(); } }, '+'), h('button.btn.small.ghost', { style: { color: '#fff', borderColor: '#fff6' }, onclick: () => { scale = 1; apply(); } }, 'Reset'), hlBtn),
    a.regions.length > 0 && h('div.vlegend', regionLegend(a.regions))));
  apply();
}
