// Browser tests for Increment 2 (camera, photo upload, on-device OCR, barcode). Needs Chromium + Playwright (not part of `npm test`):
//   npm run test:e2e
// Uses Chromium's fake camera (--use-fake-device-for-media-stream). Everything runs against a local in-memory server: no network, no paid API.
process.env.NODE_ENV = 'test'; process.env.DB_PATH = ':memory:'; process.env.UPLOAD_DIR = '/tmp/skirell-e2e-' + process.pid;
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123'; process.env.IC_AI_MODE = 'mock'; process.env.RAZORPAY_KEY_ID = ''; process.env.RAZORPAY_KEY_SECRET = '';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const dbm = await import('../db.js'); dbm.initDb(':memory:');
(await import('../ingredient/seed.js')).seedIngredientTestData();
const sd = await import('../seed.js'); sd.seedCore(); sd.seedSampleData();
const gtin = (b) => { const d = [...b].map(Number).reverse(); return b + ((10 - (d.reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0) % 10)) % 10); };
const KNOWN = gtin('890123456789'), UNKNOWN = gtin('555123456789'), BAD = KNOWN.slice(0, -1) + ((+KNOWN.at(-1) + 1) % 10);
const prod = dbm.q.get("SELECT id,name FROM products WHERE active=1 AND ingredients IS NOT NULL AND ingredients<>'' ORDER BY id LIMIT 1");
dbm.q.run('UPDATE products SET barcode=? WHERE id=?', KNOWN, prod.id);
const server = (await import('../app.js')).createApp().listen(0);
const URL = `http://127.0.0.1:${server.address().port}/app/#/ingredients`;

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'] });
let pass = 0; const results = [];
async function t(name, fn, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, permissions: ['camera'], ...ctxOpts }), page = await ctx.newPage();
  const problems = [], external = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('request', (r) => { if (!r.url().startsWith(`http://127.0.0.1:${server.address().port}`) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) external.push(r.url()); });
  try { await fn(page); assert.deepEqual(external, [], 'no request left this origin (no CDN)'); assert.deepEqual(problems.filter((p) => !/favicon|404/.test(p)), [], 'no console/CSP errors'); pass++; results.push('ok   ' + name); }
  catch (e) { results.push('FAIL ' + name + '\n     ' + String(e.stack || e).split('\n').slice(0, 6).join('\n     ')); process.exitCode = 1; }
  await ctx.close();
}
const labelImage = (page, { text = 'Ingredients: Aqua, Glycerin, Niacinamide, Phenoxyethanol, Parfum.', font = 'bold 44px Arial', w = 1400, h = 400, blur = 0, dark = false } = {}) => page.evaluate(async ({ text, font, w, h, blur, dark }) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.fillStyle = dark ? '#101010' : '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = dark ? '#1c1c1c' : '#111'; x.font = font; x.textBaseline = 'top'; if (blur) x.filter = `blur(${blur}px)`;
  const words = text.split(' '); let line = '', y = 40; for (const wd of words) { const tt = line + wd + ' '; if (x.measureText(tt).width > w - 80) { x.fillText(line, 40, y); line = wd + ' '; y += 70; } else line = tt; } x.fillText(line, 40, y);
  const b = await new Promise((r) => c.toBlob(r, 'image/png')); return Array.from(new Uint8Array(await b.arrayBuffer()));
}, { text, font, w, h, blur, dark }).then((a) => Buffer.from(a));
const barcodeImage = (page, code) => page.evaluate((code) => {   // EAN-13 renderer (test helper)
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'], G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'], R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
  const P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const d = [...code].map(Number); let bits = '101'; const pat = P[d[0]];
  for (let i = 1; i <= 6; i++) bits += (pat[i - 1] === 'L' ? L : G)[d[i]]; bits += '01010'; for (let i = 7; i <= 12; i++) bits += R[d[i]]; bits += '101';
  const m = 4, c = document.createElement('canvas'); c.width = (bits.length + 20) * m; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
  [...bits].forEach((b, i) => { if (b === '1') x.fillRect((i + 10) * m, 20, m, 240); });
  return new Promise((r) => c.toBlob(async (b) => r(Array.from(new Uint8Array(await b.arrayBuffer()))), 'image/png'));
}, code).then((a) => Buffer.from(a));

await t('home: label, upload and barcode tiles are live links (no "Next update")', async (p) => {
  await p.goto(URL); await p.waitForSelector('.ic-tile');
  assert.equal(await p.locator('.ic-tile.soon, .ic-tile .badge').count(), 0); assert.ok(!(await p.content()).includes('Next update'));
  assert.equal(await p.locator('.ic-tile').count(), 7);
});

await t('camera: permission is requested only after the user taps "Open camera"; fake camera → capture → preview → OCR → never guesses', async (p) => {
  await p.addInitScript(() => { window.__gum = 0; window.__tracks = []; const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { window.__gum++; const s = await g(c); window.__tracks.push(...s.getTracks()); return s; }; });
  await p.goto(URL); await p.getByRole('button', { name: /Scan ingredient label/ }).click();
  await p.getByText('Before you start').waitFor(); assert.match(await p.locator('body').innerText(), /never your face/);
  assert.equal(await p.evaluate(() => window.__gum), 0, 'camera not requested on the explanation screen');
  await p.getByRole('button', { name: 'Open camera' }).click();
  await p.waitForSelector('video.ic-video'); await p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);
  assert.equal(await p.evaluate(() => window.__gum), 1); assert.ok(await p.locator('.ic-guide .tl').isVisible(), 'scanning guide overlay');
  await p.getByRole('button', { name: 'Capture' }).click();
  await p.locator('img.ic-prev').waitFor(); assert.equal(await p.evaluate(() => window.__tracks.every((t) => t.readyState === 'ended')), true, 'camera switched off after capture');
  await p.getByRole('button', { name: 'Retake' }).click(); await p.waitForSelector('video.ic-video'); await p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);
  await p.getByRole('button', { name: 'Capture' }).click(); await p.locator('img.ic-prev').waitFor();
  await p.getByRole('button', { name: 'Read the text' }).click();
  await p.waitForFunction(() => /couldn’t read this label|Check the list/.test(document.body.innerText), null, { timeout: 90000 });
  const rows = await p.locator('.ic-row input').evaluateAll((els) => els.map((e) => e.value));
  const unreadable = /couldn’t read this label/.test(await p.locator('body').innerText());
  console.log('   fake-camera OCR outcome:', unreadable ? 'unreadable' : 'rows ' + JSON.stringify(rows) + ' (stray text from the fake test pattern, shown for the user to correct)');
  // the fake camera has no ingredient text: whatever OCR returns must reach the user as editable, checkable rows – never silently accepted
  assert.ok(unreadable || (rows.length > 0 && await p.getByText(/Please check that this matches the label/).isVisible()));
});

await t('leaving the camera screen switches the camera off', async (p) => {
  await p.addInitScript(() => { window.__tracks = []; const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const s = await g(c); window.__tracks.push(...s.getTracks()); return s; }; });
  await p.goto(URL + '/label?mode=camera'); await p.getByRole('button', { name: 'Open camera' }).click(); await p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);
  assert.equal(await p.evaluate(() => window.__tracks.some((t) => t.readyState === 'live')), true);
  await p.evaluate(() => { location.hash = '#/ingredients'; }); await p.waitForSelector('.ic-tile');
  assert.equal(await p.evaluate(() => window.__tracks.every((t) => t.readyState === 'ended')), true);
});

await t('camera denied / missing → clear message + gallery fallback', async (p) => {
  await p.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
  await p.goto(URL + '/label?mode=camera'); await p.getByRole('button', { name: 'Open camera' }).click();
  await p.getByText('Camera unavailable').waitFor(); assert.match(await p.locator('body').innerText(), /Camera access was not allowed/); assert.ok(await p.getByText('Choose a photo').first().isVisible());
});

let ocrMs = 0;
await t('upload: clear label photo → on-device OCR (local vendored files only) → confirm screen with editable rows', async (p) => {
  await p.goto(URL + '/label?mode=upload'); const buf = await labelImage(p);
  await p.locator('input[type=file]').first().setInputFiles({ name: 'my label.png', mimeType: 'image/png', buffer: buf });
  await p.locator('img.ic-prev').waitFor(); assert.match(await p.locator('body').innerText(), /Photo looks usable/);
  const t0 = Date.now(); await p.getByRole('button', { name: 'Read the text' }).click();
  await p.waitForSelector('.ic-row', { timeout: 90000 }); ocrMs = Date.now() - t0;
  const vals = await p.locator('.ic-row input').evaluateAll((els) => els.map((e) => e.value));
  console.log('   OCR rows:', JSON.stringify(vals), `${ocrMs} ms`);
  for (const w of ['Aqua', 'Glycerin', 'Niacinamide', 'Phenoxyethanol', 'Parfum']) assert.ok(vals.some((v) => v.toLowerCase().includes(w.toLowerCase())), 'read ' + w);
  assert.match(await p.locator('body').innerText(), /Read from your photo on this device/);
  assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem('skirell.ic')).inputMethod), 'label_photo');
  // user can correct a row, and analysis works with inputMethod label_photo
  await p.locator('.ic-row input').first().fill('Water'); await p.locator('.ic-row input').first().dispatchEvent('change');
  await p.getByRole('button', { name: /Analyse ingredients/ }).click(); await p.waitForSelector('.ic-stat');
  await p.getByRole('button', { name: /Explain in plain language/ }).click(); await p.getByText(/no reviewed evidence for this list yet/i).waitFor();
});

await t('upload: photo of a different type / not an image → friendly error, no crash', async (p) => {
  await p.goto(URL + '/label?mode=upload');
  await p.locator('input[type=file]').first().setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('this is not an image at all') });
  await p.waitForFunction(() => /couldn’t be opened as a photo/.test(document.body.innerText) || document.querySelector('.toast'), null, { timeout: 8000 }).catch(() => {});
  assert.ok(await p.getByText('Choose a photo').first().isVisible(), 'back at the start');
});

await t('quality check: dark and blurry photos are flagged (non-blocking)', async (p) => {
  await p.goto(URL + '/label?mode=upload');
  await p.locator('input[type=file]').first().setInputFiles({ name: 'd.png', mimeType: 'image/png', buffer: await labelImage(p, { dark: true }) });
  await p.locator('img.ic-prev').waitFor(); assert.match(await p.locator('body').innerText(), /dark/i); assert.ok(await p.getByRole('button', { name: 'Read the text' }).isEnabled());
  await p.getByRole('button', { name: 'Retake' }).click();
  await p.locator('input[type=file]').first().setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: await labelImage(p, { blur: 14 }) });
  await p.locator('img.ic-prev').waitFor(); assert.match(await p.locator('body').innerText(), /blurry/i);
});

await t('upload: blank/unreadable image → "couldn\'t read", nothing invented', async (p) => {
  await p.goto(URL + '/label?mode=upload');
  await p.locator('input[type=file]').first().setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: await labelImage(p, { text: ' ' }) });
  await p.locator('img.ic-prev').waitFor(); await p.getByRole('button', { name: 'Read the text' }).click();
  await p.getByText('We couldn’t read this label').waitFor({ timeout: 90000 }); assert.equal(await p.locator('.ic-row').count(), 0);
  assert.ok(await p.getByText(/Developer: try the test reader/).isVisible(), 'test-reader button only in mock mode');
});

await t('barcode: invalid checksum rejected client-side; unknown → fallback to label scan; known → product → verify → confirm', async (p) => {
  await p.goto(URL + '/barcode'); const input = p.getByLabel('Barcode number');
  await input.fill(BAD); await p.getByRole('button', { name: 'Look up' }).click(); await p.getByText(/don’t form a valid barcode/).waitFor();
  await input.fill('12345'); await p.getByRole('button', { name: 'Look up' }).click(); await p.getByText(/8, 12, 13 or 14 digits/).waitFor();
  await input.fill(UNKNOWN); await p.getByRole('button', { name: 'Look up' }).click(); await p.getByText('We don’t have this product yet').waitFor(); assert.ok(await p.getByRole('button', { name: /Scan the ingredient label/ }).isVisible());
  await p.getByRole('button', { name: 'Scan another barcode' }).click(); await p.getByLabel('Barcode number').fill(KNOWN); await p.getByRole('button', { name: 'Look up' }).click();
  await p.getByText(prod.name).first().waitFor(); assert.match(await p.locator('body').innerText(), /compare this with the pack in your hand/);
  await p.getByRole('button', { name: /This is my product/ }).click(); await p.waitForSelector('.ic-row'); assert.match(await p.locator('body').innerText(), /Found by barcode/);
});

await t('barcode: photo of a barcode is decoded (native detector or vendored ZXing)', async (p) => {
  await p.goto(URL + '/barcode'); const buf = await barcodeImage(p, KNOWN);
  await p.locator('input[type=file]').first().setInputFiles({ name: 'bc.png', mimeType: 'image/png', buffer: buf });
  await p.getByText(prod.name).first().waitFor({ timeout: 20000 });
  console.log('   barcode reader:', await p.evaluate(() => ('BarcodeDetector' in window ? 'native available' : 'ZXing fallback')));
});

await t('barcode: camera scanning runs and cancel stops the camera', async (p) => {
  await p.addInitScript(() => { window.__tracks = []; const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const s = await g(c); window.__tracks.push(...s.getTracks()); return s; }; });
  await p.goto(URL + '/barcode'); await p.getByRole('button', { name: 'Open camera' }).click(); await p.getByText('Looking for a barcode…').waitFor();
  await p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0); await p.waitForTimeout(1200);
  await p.getByRole('button', { name: 'Cancel' }).click(); await p.getByLabel('Barcode number').waitFor();
  assert.equal(await p.evaluate(() => window.__tracks.every((t) => t.readyState === 'ended')), true);
});

await t('reduced motion: scan animations are disabled', async (p) => {
  await p.emulateMedia({ reducedMotion: 'reduce' }); await p.goto(URL + '/label?mode=camera'); await p.getByRole('button', { name: 'Open camera' }).click(); await p.waitForSelector('.ic-guideline');
  assert.equal(await p.locator('.ic-guideline').evaluate((e) => getComputedStyle(e).animationName), 'none');
});

await browser.close(); server.close();
console.log('\n' + results.join('\n') + `\n\n${pass}/${results.length} browser tests passed`);
process.exit(process.exitCode || 0);
