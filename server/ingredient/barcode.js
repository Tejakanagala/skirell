// Barcode (GTIN) validation + lookup. Order: Skirell's own data first, then an OPTIONAL external source (off by default).
import { q } from '../db.js';
import { ic } from './config.js';
import { getProduct } from './products.js';
import { externalLookup } from './external.js';

// GS1 check digit: weights 3,1,3,1… from the right (check digit excluded). Valid lengths: 8 (EAN-8), 12 (UPC-A), 13 (EAN-13), 14 (GTIN-14).
export function validateGtin(raw) {
  const code = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(code)) return { ok: false, reason: 'not_numeric' };
  if (![8, 12, 13, 14].includes(code.length)) return { ok: false, reason: 'bad_length' };
  const d = [...code].map(Number), check = d.pop();
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  if ((10 - (sum % 10)) % 10 !== check) return { ok: false, reason: 'bad_checksum' };
  return { ok: true, code };
}

// The same product may be stored as UPC-A, EAN-13 or GTIN-14 with leading zeros – look up every equivalent form.
const variants = (code) => { const n = code.replace(/^0+/, '') || '0'; return [...new Set([8, 12, 13, 14].filter((L) => n.length <= L).map((L) => n.padStart(L, '0')))]; };

export function lookupLocal(code) {
  const vs = variants(code), ph = vs.map(() => '?').join(',');
  const shop = q.get(`SELECT id FROM products WHERE active=1 AND barcode IN (${ph})`, ...vs);
  if (shop) return getProduct('shop', String(shop.id));
  const own = q.get(`SELECT id FROM ic_products WHERE barcode IN (${ph})`, ...vs);
  return own ? getProduct('ic', String(own.id)) : null;
}

export async function lookupBarcode(code) {
  const local = lookupLocal(code);
  if (local) return { found: true, origin: 'skirell', product: local, external: 'not_needed' };
  const ext = await externalLookup(code);            // never throws; { status: 'disabled'|'not_found'|'ok'|'unavailable'|'circuit_open', product? }
  if (ext.status === 'ok') return { found: true, origin: 'external', product: ext.product, external: 'ok' };
  return { found: false, external: ext.status };
}
