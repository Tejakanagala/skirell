import { q } from './db.js';

// Business settings editable by staff (through the approval workflow). Money is in paise.
export const SETTING_DEFS = {
  analysis_price: { label: 'Skin re-check price (2nd analysis onwards)', type: 'money', def: 9900, min: 0, max: 500000 },
  delivery_fee: { label: 'Delivery fee', type: 'money', def: 4900, min: 0, max: 100000 },
  free_delivery_above: { label: 'Free delivery above (order value)', type: 'money', def: 49900, min: 0, max: 5000000 },
};
export function getSetting(key) {
  const row = q.get('SELECT value FROM settings WHERE key=?', key);
  if (row) { try { return JSON.parse(row.value); } catch {} }
  return SETTING_DEFS[key].def;
}
export function setSetting(key, value) {
  q.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
}
export const allSettings = () => Object.entries(SETTING_DEFS).map(([key, d]) => ({ key, label: d.label, type: d.type, value: getSetting(key) }));
