// Client-side selfie processing: downsizes + strips EXIF (re-encode) and computes simple image statistics
// (shine, texture, redness, average skin colour). These feed the cosmetic skin estimate – not a medical device.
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

export async function processSelfie(file) {
  if (!/^image\//.test(file.type)) throw new Error('Please choose an image file');
  const src = await toBitmap(file);
  const W = src.width, H = src.height;
  const k = Math.min(1, 900 / Math.max(W, H));
  const out = document.createElement('canvas');
  out.width = Math.round(W * k); out.height = Math.round(H * k);
  out.getContext('2d').drawImage(src, 0, 0, out.width, out.height);
  const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.85));

  // analysis on a centre crop (where the face usually is)
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const side = Math.min(W, H) * 0.6, sx = (W - side) / 2, sy = (H - side) / 2.3;
  ctx.drawImage(src, sx, Math.max(0, sy), side, side, 0, 0, N, N);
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
    blob,
    preview: URL.createObjectURL(blob),
    luma,
    metrics: { shine: clamp(shine / n * 4), texture: clamp(lap / 14), redness: clamp((rg - 0.1) / 0.22), rgb: [Math.round(R), Math.round(G), Math.round(B)] },
  };
}
