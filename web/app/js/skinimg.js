// Client-side selfie processing: crops to a 3:4 portrait (so every stored photo has the same frame – needed for
// before/after sliders), strips EXIF by re-encoding, computes simple image statistics and finds "areas of attention".
// These feed a COSMETIC estimate – not a medical device.
async function toBitmap(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
  }
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Could not read this image'));
    img.src = URL.createObjectURL(file);
  });
}
const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));

// Finds small local outliers on the skin (red patches, dark spots, shiny highlights).
// 1) mask to skin-coloured pixels around the face centre  2) compare every pixel with its local skin average
// 3) group outlier pixels into blobs  4) drop blobs that are too big/dark (eyes, brows, hair) or in the mouth band.
function boxBlur(src, W, H, r) {
  const out = new Float32Array(W * H), tmp = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let acc = 0; for (let x = -r; x <= r; x++) acc += src[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { tmp[y * W + x] = acc / (2 * r + 1); acc += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += tmp[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { out[y * W + x] = acc / (2 * r + 1); acc += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
  return out;
}
function findRegions(canvas) {
  const W = 96, H = 128;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data, N = W * H;
  const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), L = new Float32Array(N), RG = new Float32Array(N);
  for (let i = 0; i < N; i++) { R[i] = d[i * 4]; G[i] = d[i * 4 + 1]; B[i] = d[i * 4 + 2]; L[i] = 0.299 * R[i] + 0.587 * G[i] + 0.114 * B[i]; RG[i] = (R[i] - G[i]) / 255; }
  // reference skin colour = median of the central block
  const med = (a) => { const v = []; for (let y = 44; y < 84; y++) for (let x = 32; x < 64; x++) v.push(a[y * W + x]); v.sort((p, q) => p - q); return v[v.length >> 1]; };
  const mR = med(R), mG = med(G), mB = med(B);
  const skin = new Float32Array(N);
  for (let i = 0; i < N; i++) skin[i] = Math.abs(R[i] - mR) + Math.abs(G[i] - mG) + Math.abs(B[i] - mB) < 90 ? 1 : 0;
  const face = boxBlur(skin, W, H, 9);                      // filled face area (small spots stay inside)
  const wL = boxBlur(L.map((v, i) => v * skin[i]), W, H, 7), wRG = boxBlur(RG.map((v, i) => v * skin[i]), W, H, 7), wS = boxBlur(skin, W, H, 7);
  // face bounding box (for mouth band)
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (face[y * W + x] > 0.65) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 - x0 < 20 || y1 - y0 < 30) return [];
  const fw = x1 - x0, fh = y1 - y0;
  const kind = new Int8Array(N); // 1 red, 2 dark, 3 shine
  for (let i = 0; i < N; i++) {
    if (face[i] < 0.62 || wS[i] < 0.2) continue;
    const lL = wL[i] / wS[i], lRG = wRG[i] / wS[i];
    const red = RG[i] - lRG, dark = lL - L[i], bright = L[i] - lL;
    if (red > 0.075 && dark < 100) kind[i] = 1;
    else if (dark > 24 && dark < 95 && red < 0.2) kind[i] = 2;
    else if (bright > 30 && L[i] > 215 && Math.max(R[i], G[i], B[i]) - Math.min(R[i], G[i], B[i]) < 60) kind[i] = 3;
  }
  const seen = new Uint8Array(N), blobs = [], NAME = { 1: 'Redness', 2: 'Dark spot', 3: 'Shine' };
  for (let i = 0; i < N; i++) {
    if (!kind[i] || seen[i]) continue;
    const k = kind[i], stack = [i]; seen[i] = 1;
    let area = 0, sx = 0, sy = 0, str = 0;
    while (stack.length) {
      const j = stack.pop(), x = j % W, y = (j / W) | 0; area++; sx += x; sy += y;
      str += k === 1 ? RG[j] - wRG[j] / wS[j] : k === 2 ? (wL[j] / wS[j] - L[j]) / 60 : (L[j] - wL[j] / wS[j]) / 50;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const n = yy * W + xx; if (kind[n] === k && !seen[n]) { seen[n] = 1; stack.push(n); } }
    }
    if (area < 5 || area > 170) continue;                               // specks / large structures (eyes, brows, hair)
    const cx = sx / area, cy = sy / area;
    const inMouth = cy > y0 + fh * 0.72 && cy < y0 + fh * 0.9 && Math.abs(cx - (x0 + fw / 2)) < fw * 0.24;
    if (inMouth && k !== 3) continue;
    blobs.push({ k, cx, cy, area, v: (str / area) * Math.sqrt(area) * 10 });
  }
  blobs.sort((a, b) => b.v - a.v);
  const picked = [];
  for (const b of blobs) { if (picked.length >= 6) break; if (picked.some((p) => Math.hypot(p.cx - b.cx, p.cy - b.cy) < 9)) continue; picked.push(b); }
  return picked.map((b) => ({ x: +(b.cx / W).toFixed(3), y: +(b.cy / H).toFixed(3), r: +Math.min(0.12, Math.max(0.05, (Math.sqrt(b.area / Math.PI) * 2.4) / W)).toFixed(3), type: NAME[b.k], s: +Math.min(10, Math.max(0.5, b.v)).toFixed(1) }));
}

export async function processSelfie(file) {
  if (!/^image\//.test(file.type)) throw new Error('Please choose an image file');
  const src = await toBitmap(file);
  const W = src.width, H = src.height;
  // centre-crop to 3:4 portrait
  let cw = W, ch = H;
  if (W / H > 0.75) cw = Math.round(H * 0.75); else ch = Math.round(W / 0.75);
  const sx = Math.round((W - cw) / 2), sy = Math.round((H - ch) / 2);
  const k = Math.min(1, 960 / ch);
  const out = document.createElement('canvas');
  out.width = Math.round(cw * k); out.height = Math.round(ch * k);
  out.getContext('2d').drawImage(src, sx, sy, cw, ch, 0, 0, out.width, out.height);
  const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.85));

  // global statistics on the central part of the cropped photo
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const side = Math.min(out.width, out.height) * 0.7;
  ctx.drawImage(out, (out.width - side) / 2, (out.height - side) / 2.2, side, side, 0, 0, N, N);
  const d = ctx.getImageData(0, 0, N, N).data;
  const L = new Float32Array(N * N);
  let r = 0, g = 0, b = 0, shine = 0;
  for (let i = 0; i < N * N; i++) {
    const R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2];
    r += R; g += G; b += B;
    const y = 0.299 * R + 0.587 * G + 0.114 * B;
    L[i] = y;
    if (y > 225 && Math.max(R, G, B) - Math.min(R, G, B) < 45) shine++;
  }
  const n = N * N;
  let lap = 0;
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x;
    lap += Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - N] - L[i + N]);
  }
  lap /= (N - 2) * (N - 2);
  const R = r / n, G = g / n, B = b / n, luma = 0.299 * R + 0.587 * G + 0.114 * B;
  const rg = (R - G) / 255;
  return {
    blob, preview: URL.createObjectURL(blob), luma,
    metrics: { shine: clamp(shine / n * 4), texture: clamp(lap / 14), redness: clamp((rg - 0.1) / 0.22), rgb: [Math.round(R), Math.round(G), Math.round(B)], regions: findRegions(out) },
  };
}
