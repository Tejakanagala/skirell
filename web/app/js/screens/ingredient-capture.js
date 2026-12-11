// Ingredient Check – label photo (camera / upload, on-device OCR) and barcode flows.
// Camera permission is requested ONLY after the user taps "Open camera" on a screen that explains why. All text from OCR, barcodes and
// product databases is untrusted and rendered as text nodes only.
import { h, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead } from '../components.js';
import { st, persist, friendlyErr } from './ingredients.js';
import { startCamera, stopStream, onLeave, frameToCanvas, prepareImage, ISSUE_TEXT, runOcr, makeBarcodeReader, readBarcodeFromFile, validateGtin } from '../capture.js';

const ACCEPT = 'image/jpeg,image/png,image/webp';
const guide = (hint) => h('div.ic-guide', { 'aria-hidden': 'true' }, h('i.tl'), h('i.tr'), h('i.bl'), h('i.br'), h('span.ic-guideline'), h('span.ic-hint', hint));
const CAMERA_ERR = {
  denied: 'Camera access was not allowed. You can allow it in your browser settings, or choose a photo from your gallery instead.',
  none: 'No camera was found on this device. You can choose a photo from your gallery instead.',
  unsupported: 'This browser can’t open the camera. You can choose a photo from your gallery instead.',
  error: 'The camera couldn’t be started. You can choose a photo from your gallery instead.',
};
const filePicker = (label, onFile, cls = 'btn.ghost.block') => {
  const input = h('input', { type: 'file', accept: ACCEPT, class: 'sr-only', 'aria-label': label, onchange: (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); } });
  return h('label.' + cls, { style: { cursor: 'pointer' } }, icon('search'), label, input);
};

// ================================================================== label photo
export async function icLabel({ query }) {
  const box = h('div.content.col');
  const root = h('div', pageHead(query.mode === 'upload' ? 'Upload label photo' : 'Scan ingredient label', { fallback: '#/ingredients' }), box);
  let stream = null, urlToRevoke = null, busyToken = 0;
  const stop = () => { stopStream(stream); stream = null; };
  const cleanup = () => { stop(); busyToken++; if (urlToRevoke) URL.revokeObjectURL(urlToRevoke); };
  onLeave(cleanup);
  const usage = await api.get('/v1/ingredients/usage').catch(() => null);
  const testMode = !!usage?.ai?.extractionTestMode;
  const show = (...n) => { box.replaceChildren(...n.filter(Boolean)); box.querySelector('[data-focus]')?.focus(); };

  function intro() {
    stop();
    const why = h('div.card.flat', h('b', 'Before you start'), h('ul.tips',
      h('li', 'We use your camera only to photograph the ingredient list on the pack – never your face.'),
      h('li', 'The text is read on your device. The photo is not uploaded or saved.'),
      h('li', 'Good light, a flat label and a steady hand give the best result.')));
    const openBtn = h('button.btn.primary.block', { 'data-focus': '', onclick: openCam }, icon('camera'), 'Open camera');
    show(h('div.card.ic-top', scanFrameArt(), h('h2', 'Photograph the ingredient list'), h('p.muted.small', 'Find the part of the pack that starts with “Ingredients” or “INCI”.')), why,
      query.mode === 'upload' ? null : openBtn, filePicker(query.mode === 'upload' ? 'Choose a photo' : 'Choose a photo instead', onPhoto, query.mode === 'upload' ? 'btn.primary.block' : 'btn.ghost.block'),
      h('button.btn.ghost.block', { onclick: () => go('#/ingredients/manual') }, icon('clipboard'), 'Type or paste the list instead'));
  }
  async function openCam() {
    const video = h('video.ic-video', { 'aria-label': 'Camera preview', playsinline: true, muted: true });
    const shot = h('button.btn.primary.grow', { disabled: true, onclick: () => { const c = frameToCanvas(video); stop(); c.toBlob((b) => onPhoto(new File([b], 'label.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92); } }, icon('camera'), 'Capture');
    show(h('div.ic-camwrap', video, guide('Fit the ingredient list inside the frame')), h('div.row', h('button.btn.ghost.grow', { onclick: intro }, 'Cancel'), shot));
    try { stream = await startCamera(video); shot.disabled = false; shot.focus(); }
    catch (e) { show(h('div.card.flat', h('b', 'Camera unavailable'), h('p.small', CAMERA_ERR[e.kind] || CAMERA_ERR.error)), filePicker('Choose a photo', onPhoto, 'btn.primary.block'), h('button.btn.ghost.block', { onclick: intro }, 'Back')); }
  }
  async function onPhoto(file) {
    show(h('div.card.center', h('div.spinner'), h('p.muted', 'Preparing your photo…')));
    let prep;
    try { prep = await prepareImage(file); } catch { toast('That file couldn’t be opened as a photo. Please try another one.', 'bad'); return intro(); }
    if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    urlToRevoke = URL.createObjectURL(prep.blob);
    const warn = prep.quality.issues.map((i) => h('li', ISSUE_TEXT[i]));
    show(h('div.card.flat', h('img.ic-prev', { src: urlToRevoke, alt: 'Your photo of the ingredient label' })),
      warn.length ? h('div.note.warn', { style: { marginTop: 0 }, role: 'status' }, h('b', 'Check your photo'), h('ul.tips', warn), h('div', 'You can still continue, but a clearer photo reads more accurately.')) : h('div.note', { style: { marginTop: 0 } }, 'Photo looks usable. Make sure the ingredient list is sharp and fully in view.'),
      h('div.row', h('button.btn.ghost.grow', { onclick: () => (query.mode === 'upload' ? intro() : openCam()) }, 'Retake'),
        h('button.btn.primary.grow', { 'data-focus': '', onclick: () => read(prep, file) }, 'Read the text')));
  }
  async function read(prep, file) {
    const my = ++busyToken, bar = h('progress', { max: 1, value: 0, 'aria-label': 'Reading progress' });
    show(h('div.card.center', h('p', h('b', 'Reading the label on your device…')), bar, h('p.small.muted', 'The first time can take a little longer while the reader loads. Your photo is not uploaded.')));
    try {
      const r = await runOcr(prep.canvas, (p) => { if (my === busyToken) bar.value = p; });
      if (my !== busyToken) return;
      if (!r.items.length) return unreadable(prep, file);
      Object.assign(st, { text: r.items.map((i) => i.text).join('\n'), uncertain: r.items.filter((i) => i.uncertain).map((i) => i.text), testData: false, source: null, product: null, inputMethod: 'label_photo', result: null,
        note: r.sectionFound ? '' : 'We couldn’t find the word “Ingredients”, so everything we could read is listed – please delete anything that isn’t an ingredient.' });
      persist(); go('#/ingredients/review');
    } catch (e) {
      if (my !== busyToken) return;
      show(h('div.card.flat', h('b', 'The reader couldn’t start'), h('p.small', 'Your device may not support on-device reading. You can type or paste the ingredient list instead.')),
        h('button.btn.primary.block', { 'data-focus': '', onclick: () => go('#/ingredients/manual') }, 'Type or paste the list'), h('button.btn.ghost.block', { onclick: intro }, 'Try again'));
    }
  }
  function unreadable(prep, file) {
    show(h('div.card.flat', h('b', 'We couldn’t read this label'), h('p.small', 'We don’t guess at text we can’t read. Try more light, hold the phone steady and fill the frame with the ingredient list – or type it in.')),
      h('button.btn.primary.block', { 'data-focus': '', onclick: () => (query.mode === 'upload' ? intro() : openCam()) }, icon('camera'), 'Retake photo'),
      h('button.btn.ghost.block', { onclick: () => go('#/ingredients/manual') }, icon('clipboard'), 'Type or paste the list'),
      testMode && h('button.btn.ghost.block', { onclick: () => serverRead(prep) }, 'Developer: try the test reader (sample output only)'));
  }
  async function serverRead(prep) {          // only offered while the server is in mock/test mode: returns CLEARLY LABELLED sample data, never your label
    const fd = new FormData(); fd.append('image', new File([prep.blob], 'label.jpg', { type: 'image/jpeg' }));
    try {
      const r = await api.upload('/v1/ingredients/extract', fd);
      if (!r.readable) { toast(r.message, 'bad'); return; }
      Object.assign(st, { text: r.text, uncertain: r.lines.filter((l) => l.uncertain).map((l) => l.text), testData: !!r.testData, note: '', source: null, product: null, inputMethod: 'label_photo', result: null });
      persist(); go('#/ingredients/review');
    } catch (e) { toast(friendlyErr(e), 'bad'); }
  }
  intro();
  return root;
}
const scanFrameArt = () => { const d = h('div.ic-mini'); d.innerHTML = '<svg viewBox="0 0 120 70" aria-hidden="true"><g class="ic-frame" fill="none" stroke="#8d79b2" stroke-width="3" stroke-linecap="round"><path d="M14 22v-8a6 6 0 0 1 6-6h8M106 22v-8a6 6 0 0 0-6-6h-8M14 48v8a6 6 0 0 0 6 6h8M106 48v8a6 6 0 0 1-6 6h-8"/></g><g fill="#b9a3d3"><rect x="30" y="20" width="60" height="5" rx="2.5"/><rect x="30" y="31" width="50" height="4" rx="2"/><rect x="30" y="41" width="56" height="4" rx="2"/></g><rect class="ic-scan2" x="26" y="18" width="68" height="3" rx="1.5" fill="#8d79b2"/></svg>'; return d; };

// ================================================================== barcode
export async function icBarcode() {
  const box = h('div.content.col');
  const root = h('div', pageHead('Scan product barcode', { fallback: '#/ingredients' }), box);
  let stream = null, scanning = false, looking = false;
  const stop = () => { scanning = false; stopStream(stream); stream = null; };
  onLeave(stop);
  const show = (...n) => { box.replaceChildren(...n.filter(Boolean)); box.querySelector('[data-focus]')?.focus(); };

  function intro(msg) {
    stop();
    const input = h('input.t', { inputmode: 'numeric', autocomplete: 'off', maxlength: 20, placeholder: 'e.g. 8901234567890', 'aria-label': 'Barcode number', 'aria-describedby': 'bc-err' });
    const err = h('div.small.fwarn', { id: 'bc-err', role: 'alert', style: { color: '#7a5614' } }, msg || '');
    const submit = () => { const v = validateGtin(input.value); if (!v.ok) { err.textContent = v.reason === 'bad_checksum' ? 'These digits don’t form a valid barcode – please check them against the pack.' : 'Please enter the 8, 12, 13 or 14 digits under the barcode.'; input.focus(); return; } lookup(v.code); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    show(h('div.card.flat', h('b', 'Before you start'), h('ul.tips', h('li', 'We use the camera only to read the barcode on the pack. No photo is saved or uploaded.'), h('li', 'Hold the barcode flat inside the frame in good light.'))),
      h('button.btn.primary.block', { 'data-focus': '', onclick: openCam }, icon('camera'), 'Open camera'),
      filePicker('Choose a photo of the barcode', onFile),
      h('div.card.flat', h('label.f', { style: { marginTop: 0 } }, 'Or type the number under the barcode'), input, err, h('button.btn.ghost.block.mt8', { onclick: submit }, 'Look up')));
  }
  async function openCam() {
    const video = h('video.ic-video', { 'aria-label': 'Camera preview', playsinline: true, muted: true });
    show(h('div.ic-camwrap', video, guide('Hold the barcode flat inside the frame')), h('p.small.muted.center', { role: 'status', id: 'bc-status' }, 'Looking for a barcode…'), h('button.btn.ghost.block', { onclick: () => intro() }, 'Cancel'));
    try { stream = await startCamera(video); }
    catch (e) { return show(h('div.card.flat', h('b', 'Camera unavailable'), h('p.small', CAMERA_ERR[e.kind] || CAMERA_ERR.error)), filePicker('Choose a photo of the barcode', onFile, 'btn.primary.block'), h('button.btn.ghost.block', { onclick: () => intro() }, 'Type the number instead')); }
    let reader; try { reader = await makeBarcodeReader(); } catch { stop(); return intro('Barcode reading isn’t available here. Please type the number.'); }
    scanning = true;
    const tick = async () => {
      if (!scanning) return;
      try {
        const v = video.readyState >= 2 ? await reader.read(video) : null;
        if (v) { const g = validateGtin(v); if (g.ok) { stop(); return lookup(g.code); } }   // a misread (bad checksum) is ignored and we keep looking
      } catch { /* keep scanning */ }
      setTimeout(tick, 250);
    };
    tick();
  }
  async function onFile(file) {
    show(h('div.card.center', h('div.spinner'), h('p.muted', 'Looking for a barcode in your photo…')));
    try { const v = await readBarcodeFromFile(file), g = v && validateGtin(v); if (g?.ok) return lookup(g.code); intro('We couldn’t find a valid barcode in that photo. Try a closer, sharper photo or type the number.'); }
    catch { intro('We couldn’t read that photo. Please type the number instead.'); }
  }
  async function lookup(code) {
    if (looking) return; looking = true;
    show(h('div.card.center', h('div.spinner'), h('p.muted', 'Looking up this product…')));
    try {
      const r = await api.get(`/v1/products/barcode/${code}`);
      looking = false;
      if (!r.found) return notFound(code, r);
      found(code, r);
    } catch (e) { looking = false; intro(e.status === 422 ? e.message : friendlyErr(e)); }
  }
  const notFound = (code, r) => show(h('div.card.flat', h('b', 'We don’t have this product yet'), h('p.small', 'Barcode ', h('b', code), r.externalStatus === 'unavailable' || r.externalStatus === 'circuit_open' ? ' – our product lookup is busy right now.' : ' isn’t in our catalogue.'), h('p.small', 'The most reliable way is to photograph the ingredient list on the pack.')),
    h('button.btn.primary.block', { 'data-focus': '', onclick: () => go('#/ingredients/label?mode=camera') }, icon('camera'), 'Scan the ingredient label'),
    h('button.btn.ghost.block', { onclick: () => go('#/ingredients/manual') }, icon('clipboard'), 'Type or paste the list'), h('button.btn.ghost.block', { onclick: () => intro() }, 'Scan another barcode'));
  function found(code, r) {
    const p = r.product, list = (p.ingredientsText || '').split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean);
    const verifyText = { retailer_entered: 'From the retailer’s listing – not independently verified.', unverified: 'Unverified information.', verified: 'Verified formulation.', user_entered: 'Entered by a user.' }[p.verification] || 'Unverified information.';
    show(h('div.card', h('div.small.muted', p.brand || ''), h('h2', p.name), h('div.small.muted', p.category || ''), h('div.pills.mt8', h('span.pill', verifyText), p.source === 'external' && h('span.pill', 'External database')),
        p.attribution && h('div.small.muted.mt8', p.attribution)),
      list.length ? h('div.card.flat', h('b', 'Ingredient list on file'), h('p.small', list.slice(0, 40).join(', ') + (list.length > 40 ? '…' : '')), h('div.note', { style: { marginTop: 8 } }, 'Formulations change between versions and countries. Please compare this with the pack in your hand and correct anything that differs on the next screen.'))
        : h('div.card.flat', h('b', 'No ingredient list on file'), h('p.small', 'Please photograph the ingredient list on your pack.')),
      list.length ? h('button.btn.primary.block', { 'data-focus': '', onclick: () => {
        Object.assign(st, { text: p.ingredientsText, uncertain: [], note: '', testData: false, source: p.source === 'external' ? null : { source: p.source, ref: p.ref }, product: { name: p.name, brand: p.brand, verification: p.verification }, inputMethod: 'barcode', result: null });
        persist(); go('#/ingredients/review'); } }, icon('check'), 'This is my product – review ingredients')
        : h('button.btn.primary.block', { 'data-focus': '', onclick: () => go('#/ingredients/label?mode=camera') }, icon('camera'), 'Scan the ingredient label'),
      h('button.btn.ghost.block', { onclick: () => intro() }, 'Not my product – scan again'));
  }
  intro();
  return root;
}
