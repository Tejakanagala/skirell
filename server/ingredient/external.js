// External barcode-database client: provider interface + timeout + bounded retries (backoff + jitter) + circuit breaker.
// NO provider is enabled by default. A source may only be added after its licence, attribution rules, commercial-use terms
// and rate limits were read and approved (see docs/INGREDIENT_CHECK.md §10). Providers receive ONLY a validated numeric barcode –
// never user data, never a URL – so there is no SSRF surface.
//
// Provider interface:  { name, attribution, lookup(code, { signal }) -> Promise<null | { name, brand?, category?, ingredientsText? }> }
// A provider throws for transient failures (timeouts, 5xx, network) and returns null for "not in that database".
import { ic } from './config.js';
import { log } from './logger.js';

const PROVIDERS = {};                       // name -> provider (none registered in this increment)
let override = null;                        // tests inject a fake provider here
export const setExternalProvider = (p) => { override = p; resetBreaker(); };
const active = () => override || PROVIDERS[ic.barcodeExternal.source] || null;

const br = { fails: 0, openedAt: 0, probing: false };
export const resetBreaker = () => { br.fails = 0; br.openedAt = 0; br.probing = false; };
export const breakerState = () => (br.openedAt ? (Date.now() - br.openedAt >= ic.barcodeExternal.breakerCooldownMs ? 'half_open' : 'open') : 'closed');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sane = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');

async function once(p, code, timeoutMs) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    return await Promise.race([p.lookup(code, { signal: ac.signal }), new Promise((_, rej) => ac.signal.addEventListener('abort', () => rej(new Error('timeout'))))]);
  } finally { clearTimeout(timer); }
}

export async function externalLookup(code) {
  const p = active(), cfg = ic.barcodeExternal;
  if (!p) return { status: 'disabled' };
  const st = breakerState();
  if (st === 'open' || (st === 'half_open' && br.probing)) return { status: 'circuit_open' };
  if (st === 'half_open') br.probing = true;                      // exactly one probe request while half-open
  let lastErr;
  try {
    for (let attempt = 0; attempt <= cfg.retries; attempt++) {
      try {
        const r = await once(p, code, cfg.timeoutMs);
        resetBreaker();
        if (!r) return { status: 'not_found' };
        const name = sane(r.name, 120);
        if (!name) return { status: 'not_found' };
        return { status: 'ok', product: { source: 'external', ref: code, name, brand: sane(r.brand, 80) || null, category: sane(r.category, 60) || null, size: null,
          verification: 'unverified', hasIngredients: !!sane(r.ingredientsText, 6000), ingredientsText: sane(r.ingredientsText, ic.limits.maxTextChars), attribution: sane(p.attribution, 300) || null, provider: p.name } };
      } catch (e) {
        lastErr = e;
        if (br.openedAt && st === 'half_open') break;             // failed probe: do not hammer a sick service
        if (attempt < cfg.retries) await sleep(cfg.backoffMs * 2 ** attempt * (0.5 + Math.random()));
      }
    }
    br.fails++; br.probing = false;
    if (br.fails >= cfg.breakerFailures || st === 'half_open') br.openedAt = Date.now();
    log('warn', 'external_barcode_failed', { provider: p.name, reason: lastErr?.message === 'timeout' ? 'timeout' : 'error', breaker: breakerState() });
    return { status: 'unavailable' };
  } finally { if (st === 'half_open') br.probing = false; }
}
