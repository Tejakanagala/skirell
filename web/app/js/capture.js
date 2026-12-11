// Ingredient Check – capture helpers (camera, image prep + quality checks, on-device OCR, barcode). No network except same-origin vendored files.
// Heavy libraries (Tesseract.js, ZXing) are vendored under /app/vendor and lazy-loaded only when a flow needs them.

const VENDOR = '/app/vendor';
const loaded = {};
export function loadScript(src) {
  return (loaded[src] ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error('Could not load ' + src)); }; document.head.append(s); }));
}

// ---------------------------------------------------------------- GTIN (mirrors server/ingredient/barcode.js)
export function validateGtin(raw) {
  const code = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(code)) return { ok: false, reason: 'not_numeric' };
  if (![8, 12, 13, 14].includes(code.length)) return { ok: false, reason: 'bad_length' };
  const d = [...code].map(Number), check = d.pop();
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check ? { ok: true, code } : { ok: false, reason: 'bad_checksum' };
}

// ---------------------------------------------------------------- camera
// Called only from a button tap, after the screen has explained why the camera is needed.
export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { kind: 'unsupported' });
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
  catch (e) { throw Object.assign(new Error(e.name), { kind: e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied' : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'none' : 'error' }); }
  video.srcObject = stream; video.muted = true; video.setAttribute('playsinline', '');
  await video.play().catch(() => {});
  return stream;
}
export const stopStream = (s) => s?.getTracks().forEach((t) => t.stop());
// Run `fn` once when the user leaves the current screen (hash change) – used to always switch the camera off.
export const onLeave = (fn) => window.addEventListener('hashchange', fn, { once: true });

// ---------------------------------------------------------------- image preparation (client-side resize/compress; re-encoding drops EXIF/GPS)
export const MAX_SIDE = 1800;
async function toBitmap(file) {
  if (window.createImageBitmap) { try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall through */ } }
  const url = URL.createObjectURL(file);
  try { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('decode')); i.src = url; }); } finally { URL.revokeObjectURL(url); }
}
export function qualityOf(canvas) {
  const w = 320, h = Math.max(1, Math.round((canvas.height / canvas.width) * w));
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(canvas, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) { g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; sum += g[p]; }
  const mean = sum / g.length; let varSum = 0, lapSum = 0, lapSq = 0, n = 0;
  for (let i = 0; i < g.length; i++) varSum += (g[i] - mean) ** 2;
  for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) { const p = y * w + xx, l = 4 * g[p] - g[p - 1] - g[p + 1] - g[p - w] - g[p + w]; lapSum += l; lapSq += l * l; n++; }
  const lapVar = n ? lapSq / n - (lapSum / n) ** 2 : 0;
  const issues = [];
  if (mean < 50) issues.push('dark');       // (a bright mean alone is normal for a white label; washed-out/glare shows up as low contrast)
  if (Math.sqrt(varSum / g.length) < 18) issues.push('lowcontrast');
  if (lapVar < 25) issues.push('blurry');
  return { mean: Math.round(mean), sharpness: Math.round(lapVar), issues };
}
export const ISSUE_TEXT = { dark: 'The photo looks dark. Move to better light.', lowcontrast: 'The text may not stand out enough (dim, washed out or glare). Tilt the pack slightly, use plain light and a flat label.', blurry: 'The photo looks blurry. Hold the phone steady and let it focus.', small: 'The photo is small, so small print may be unreadable. Move closer.' };
export async function prepareImage(file) {
  const bmp = await toBitmap(file), bw = bmp.width || bmp.naturalWidth, bh = bmp.height || bmp.naturalHeight;
  if (!bw || !bh) throw new Error('decode');
  const k = Math.min(1, MAX_SIDE / Math.max(bw, bh)), w = Math.max(1, Math.round(bw * k)), h = Math.max(1, Math.round(bh * k));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const x = canvas.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const quality = qualityOf(canvas); if (Math.max(w, h) < 700) quality.issues.push('small');
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
  return { canvas, blob, width: w, height: h, quality };
}
export function frameToCanvas(video) {
  const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0); return c;
}

// ---------------------------------------------------------------- on-device OCR (Tesseract.js, Apache-2.0; nothing is uploaded)
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
const STOP_AT = /\b(directions?|how to use|usage|warnings?|caution|manufactured|marketed|made in|net\.? ?(wt|weight|content)|batch|mfg|exp\b|store in|best before|use by|customer care)\b/i;
const START_AT = /\b(ingredients?|ingr[eé]dients?|inci|composition|contains)\b\s*[:：.\-–]?/i;

// Pure function (unit-testable): OCR words → ingredient items with confidence. words: [{ text, confidence(0-100), newline? }]
export function itemsFromWords(words) {
  let full = '', spans = [], glue = false;
  for (const w of words) {
    const t = String(w.text || '').trim(); if (!t) continue;
    if (!glue && full) full += ' ';
    const start = full.length; full += t; spans.push({ start, end: full.length, conf: Number(w.confidence) || 0 });
    glue = !!w.newline && /\w-$/.test(t);                 // word hyphenated across a line break: drop the hyphen, join with the next word
    if (glue) { full = full.slice(0, -1); spans[spans.length - 1].end--; }
  }
  let from = 0, to = full.length, sectionFound = false;
  const s = START_AT.exec(full);
  if (s) { from = s.index + s[0].length; sectionFound = true; }
  const e = STOP_AT.exec(full.slice(from)); if (e) to = from + e.index;
  const out = []; let pos = from;
  for (const seg of full.slice(from, to).split(/([,;•·|])/)) {
    const start = pos; pos += seg.length;
    if (/^[,;•·|]$/.test(seg)) continue;
    const text = seg.replace(/^[\s.:\-–]+|[\s.:\-–]+$/g, '').replace(/\s+/g, ' ');
    if (!text) continue;
    const ws = spans.filter((p) => p.end > start && p.start < start + seg.length);
    const confs = ws.map((p) => p.conf), mean = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0, min = confs.length ? Math.min(...confs) : 0;
    out.push({ text, confidence: Math.round(mean) / 100, uncertain: mean < 75 || min < 45 || text.length < 3 || text.length > 60 });
  }
  return { items: out.slice(0, 150), sectionFound };
}

export async function runOcr(canvas, onProgress = () => {}) {
  await loadScript(`${VENDOR}/tesseract/tesseract.min.js`);
  const simd = WebAssembly.validate(SIMD_PROBE);
  const worker = await window.Tesseract.createWorker('eng', 1, {
    workerPath: `${VENDOR}/tesseract/worker.min.js`, workerBlobURL: false, corePath: `${VENDOR}/tesseract/tesseract-core-${simd ? 'simd-' : ''}lstm.wasm.js`,
    langPath: `${VENDOR}/tesseract`, gzip: true, logger: (m) => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
  try {
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    const words = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) (l.words || []).forEach((w, i, a) => words.push({ text: w.text, confidence: w.confidence, newline: i === a.length - 1 }));
    return { ...itemsFromWords(words), rawLength: (data.text || '').length };
  } finally { await worker.terminate().catch(() => {}); }
}

// ---------------------------------------------------------------- barcode (native BarcodeDetector, else vendored ZXing)
export async function makeBarcodeReader() {
  if ('BarcodeDetector' in window) {
    try {
      const have = await window.BarcodeDetector.getSupportedFormats(), want = ['ean_13', 'ean_8', 'upc_a', 'itf'].filter((f) => have.includes(f));
      if (want.length) { const det = new window.BarcodeDetector({ formats: want }); return { kind: 'native', read: async (src) => (await det.detect(src))[0]?.rawValue || null }; }
    } catch { /* use the fallback */ }
  }
  await loadScript(`${VENDOR}/zxing/zxing.min.js`);
  const Z = window.ZXing, hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.ITF]); hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader(); reader.setHints(hints);
  return { kind: 'zxing', read: async (src) => {
    const c = src instanceof HTMLCanvasElement ? src : (() => { const k = document.createElement('canvas'); k.width = src.videoWidth || src.naturalWidth || src.width; k.height = src.videoHeight || src.naturalHeight || src.height; k.getContext('2d').drawImage(src, 0, 0); return k; })();
    try { return reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))).getText(); } catch { return null; }
  } };
}
// Scan a still image (uploaded photo of a barcode): try the full image, then a downscaled copy.
export async function readBarcodeFromFile(file) {
  const reader = await makeBarcodeReader(), bmp = await toBitmap(file);
  for (const side of [1600, 900]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const v = await reader.read(c).catch(() => null); if (v) return v;
  }
  return null;
}
