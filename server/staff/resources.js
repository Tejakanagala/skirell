// Back-office resource schemas. ONE source of truth for validation, the staff UI forms and the diff view.
// Money fields are stored in paise (UI shows rupees).
import { q } from '../db.js';
import { bad } from '../util.js';
import { STEP_IDS, PRODUCT_CATEGORIES } from '../routine.js';
import { SETTING_DEFS, setSetting, getSetting } from '../settings.js';
import { CATEGORIES } from '../clinics.js';

const f = {
  str: (label, o = {}) => ({ type: 'str', label, max: 120, ...o }),
  text: (label, o = {}) => ({ type: 'text', label, max: 800, ...o }),
  int: (label, o = {}) => ({ type: 'int', label, min: 0, max: 1e9, ...o }),
  num: (label, o = {}) => ({ type: 'num', label, min: -1e6, max: 1e6, ...o }),
  money: (label, o = {}) => ({ type: 'money', label, min: 0, max: 1e8, ...o }),
  bool: (label, o = {}) => ({ type: 'bool', label, ...o }),
  enum: (label, options, o = {}) => ({ type: 'enum', label, options, ...o }),
  pin: (label, o = {}) => ({ type: 'pin', label, ...o }),
  prefix: (label, o = {}) => ({ type: 'prefix', label, ...o }),
  strlist: (label, o = {}) => ({ type: 'strlist', label, max: 80, maxItems: 20, ...o }),
  idlist: (label, from, o = {}) => ({ type: 'idlist', label, from, ...o }),
  ref: (label, from, o = {}) => ({ type: 'ref', label, from, ...o }),
  date: (label, o = {}) => ({ type: 'date', label, ...o }),
  hue: (label = 'Colour hue (0–360)') => ({ type: 'int', label, min: 0, max: 360 }),
  slug: (label, o = {}) => ({ type: 'slug', label, ...o }),
};

export const RESOURCES = {
  clinics: { label: 'Clinics (onboarding)', table: 'clinics', pk: 'id', active: true, partner: 'clinic', list: ['name', 'city', 'pin', 'fee'], fields: {
    name: f.str('Clinic name', { req: 1 }), pin: f.pin('PIN code', { req: 1 }), city: f.str('City', { req: 1, max: 60 }), address: f.str('Address', { req: 1, max: 240 }),
    description: f.text('Description'), fee: f.money('Consultation fee (₹)', { req: 1 }), phone: f.str('Phone', { max: 30 }), hours: f.str('Opening hours', { max: 80 }),
    area: f.str('Area / locality shown on the card (e.g. Madhapur)', { max: 60 }),
    categories: f.strlist('Categories (shown as filter chips)', { options: CATEGORIES, help: CATEGORIES.join(', ') }), services: f.strlist('Services offered', { max: 60, maxItems: 30 }),
    placement_until: f.date('Paid placement until (leave blank for none)'),
    lat: f.num('Latitude (required to appear in nearby search)', { min: -90, max: 90, req: 1 }), lng: f.num('Longitude (required to appear in nearby search)', { min: -180, max: 180, req: 1 }), hue: f.hue() } },
  clinic_doctors: { label: 'Clinic doctors (in-person)', table: 'clinic_doctors', pk: 'id', active: true, list: ['name', 'clinic_id', 'speciality', 'experience'], fields: {
    clinic_id: f.ref('Clinic', 'clinics', { req: 1 }), name: f.str('Doctor name', { req: 1 }), speciality: f.str('Speciality', { req: 1 }), experience: f.int('Experience (years)', { max: 70 }), bio: f.text('Bio') } },
  pin_areas: { label: 'PIN code locations (for nearby search)', table: 'pin_areas', pk: 'pin', active: false, hardDelete: true, list: ['pin', 'area', 'city', 'lat', 'lng'], fields: {
    pin: f.pin('PIN code', { req: 1, createOnly: true }), area: f.str('Area name', { req: 1, max: 60 }), city: f.str('City', { req: 1, max: 60 }),
    lat: f.num('Latitude', { min: -90, max: 90, req: 1 }), lng: f.num('Longitude', { min: -180, max: 180, req: 1 }) } },
  doctors: { label: 'Online consultants', table: 'doctors', pk: 'id', active: true, partner: 'doctor', list: ['name', 'speciality', 'fee', 'rating'], fields: {
    name: f.str('Doctor name', { req: 1 }), speciality: f.str('Speciality', { req: 1 }), experience: f.int('Experience (years)', { max: 70 }), fee: f.money('Consultation fee (₹)', { req: 1 }),
    bio: f.text('Bio'), languages: f.str('Languages', { max: 120 }), rating: f.num('Rating (0–5)', { min: 0, max: 5 }) } },
  artists: { label: 'PMU artists (onboarding)', table: 'artists', pk: 'id', active: true, partner: 'artist', list: ['name', 'studio', 'pin', 'rating'], fields: {
    name: f.str('Artist name', { req: 1 }), studio: f.str('Studio name', { req: 1 }), studio_address: f.str('Studio address', { req: 1, max: 240 }), pin: f.pin('PIN code', { req: 1 }),
    rating: f.num('Rating (0–5)', { min: 0, max: 5 }), experience: f.int('Experience (years)', { max: 70 }), bio: f.text('Bio'),
    services: f.idlist('Services offered', 'pmu_services', { req: 1 }), lat: f.num('Latitude', { min: -90, max: 90 }), lng: f.num('Longitude', { min: -180, max: 180 }) } },
  pmu_services: { label: 'PMU services & prices', table: 'pmu_services', pk: 'id', active: true, list: ['name', 'price', 'duration_min'], fields: {
    name: f.str('Service name', { req: 1 }), description: f.text('Description'), price: f.money('Price (₹)', { req: 1 }), duration_min: f.int('Duration (minutes)', { min: 15, max: 480, req: 1 }) } },
  products: { label: 'Products, stock & prices', table: 'products', pk: 'id', active: true, list: ['brand', 'name', 'category', 'price', 'stock'], fields: {
    sku: f.str('SKU (unique)', { req: 1, max: 40 }), brand: f.str('Brand', { req: 1, max: 60 }), name: f.str('Product name', { req: 1 }), category: f.enum('Category', PRODUCT_CATEGORIES, { req: 1 }),
    price: f.money('Selling price (₹)', { req: 1 }), mrp: f.money('MRP (₹)', { req: 1 }), stock: f.int('Stock', { max: 1e6 }), size: f.str('Size (e.g. 50 ml)', { max: 30 }),
    ingredients: f.text('Ingredients (INCI, comma separated)', { max: 3000 }), description: f.text('Description'),
    tags: f.strlist('Match tags', { help: 'dry, oily, combination, normal, sensitive, acne, pigmentation, texture, redness, hydration, barrier, tone, pores, aging, hair, strong' }), hue: f.hue() } },
  offers: { label: 'Offers & discounts', table: 'offers', pk: 'id', active: true, list: ['title', 'percent', 'category', 'brand'], fields: {
    title: f.str('Offer title', { req: 1, max: 60 }), subtitle: f.str('Subtitle', { max: 100 }), percent: f.int('Discount %', { min: 1, max: 90, req: 1 }),
    category: f.enum('Applies to category (blank = all)', PRODUCT_CATEGORIES, { allowBlank: true }), brand: f.str('Applies to brand (blank = all)', { max: 60 }), hue: f.hue() } },
  brands: { label: 'Brands & sponsored brands', table: 'brands', pk: 'id', active: true, list: ['name', 'tagline', 'sponsored'], fields: {
    name: f.str('Brand name', { req: 1, max: 60 }), tagline: f.str('Tagline', { max: 100 }), sponsored: f.bool('Show as Sponsored brand banner'), hue: f.hue() } },
  ads: { label: 'Ads & banners', table: 'ads', pk: 'id', active: true, list: ['title', 'placement', 'starts_at', 'ends_at'], fields: {
    title: f.str('Headline', { req: 1, max: 80 }), subtitle: f.str('Sub-text', { max: 140 }), placement: f.enum('Placement', ['shop', 'home'], { req: 1 }),
    link: f.str('Link inside the app (e.g. #/shop or #/clinics)', { max: 80, pattern: /^#\/[\w\-/?=&%.]*$/ }), hue: f.hue(), starts_at: f.date('Start date'), ends_at: f.date('End date') } },
  serviceable: { label: 'Delivery PIN coverage', table: 'serviceable', pk: 'prefix', active: false, hardDelete: true, list: ['prefix', 'city'], fields: {
    prefix: f.prefix('First 3 digits of PIN', { req: 1, createOnly: true }), city: f.str('City / area', { req: 1, max: 60 }) } },
  packages: { label: 'Skin plan packages & prices', table: 'packages', pk: 'id', active: true, list: ['name', 'price', 'weeks'], fields: {
    id: f.slug('Package id (lowercase, no spaces)', { req: 1, createOnly: true }), name: f.str('Name', { req: 1, max: 40 }), price: f.money('Price (₹)', { req: 1 }), weeks: f.int('Duration (weeks)', { min: 1, max: 52, req: 1 }),
    tagline: f.str('Tagline', { max: 100 }), features: f.strlist('Feature bullets', { max: 100 }), max_products: f.int('Max products in plan', { min: 0, max: 12 }),
    steps: f.strlist('Routine step ids', { help: STEP_IDS.join(', '), options: STEP_IDS }), popular: f.bool('Mark as most popular'), sort: f.int('Sort order', { max: 99 }) } },
  settings: { label: 'Pricing settings', table: 'settings', pk: 'key', special: 'settings', list: ['label', 'value'], fields: { value: f.money('Value (₹)', { req: 1 }) } },
};

const JSONF = new Set(['strlist', 'idlist']);

function cleanField(key, fd, v) {
  const blank = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
  if (blank) {
    if (fd.req) throw bad(`${fd.label} is required`);
    if (fd.type === 'bool') return 0;
    if (fd.type === 'strlist' || fd.type === 'idlist') return [];
    return fd.type === 'str' || fd.type === 'text' || fd.type === 'date' || fd.type === 'enum' ? '' : null;
  }
  switch (fd.type) {
    case 'str': case 'text': {
      const s = String(v).trim();
      if (s.length > fd.max) throw bad(`${fd.label} is too long (max ${fd.max})`);
      if (fd.pattern && !fd.pattern.test(s)) throw bad(`${fd.label} is not valid`);
      return s;
    }
    case 'int': case 'money': { const n = Number(v); if (!Number.isInteger(n) || n < fd.min || n > fd.max) throw bad(`${fd.label} must be a whole number between ${fd.min} and ${fd.max}`); return n; }
    case 'num': { const n = Number(v); if (!Number.isFinite(n) || n < fd.min || n > fd.max) throw bad(`${fd.label} is out of range`); return n; }
    case 'bool': return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    case 'enum': { if (!fd.options.includes(v)) throw bad(`${fd.label}: choose a valid option`); return v; }
    case 'pin': { if (!/^[1-9]\d{5}$/.test(String(v))) throw bad(`${fd.label} must be 6 digits`); return String(v); }
    case 'prefix': { if (!/^[1-9]\d{2}$/.test(String(v))) throw bad(`${fd.label} must be 3 digits`); return String(v); }
    case 'slug': { if (!/^[a-z][a-z0-9_-]{1,30}$/.test(String(v))) throw bad(`${fd.label} must be lowercase letters/numbers`); return String(v); }
    case 'date': { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw bad(`${fd.label} must be YYYY-MM-DD`); return String(v); }
    case 'strlist': {
      const arr = (Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean);
      if (arr.length > fd.maxItems || arr.some((x) => x.length > fd.max)) throw bad(`${fd.label} has too many/too long items`);
      if (fd.options && arr.some((x) => !fd.options.includes(x))) throw bad(`${fd.label}: unknown step id`);
      return arr;
    }
    case 'ref': {
      const id = Number(v);
      if (!Number.isInteger(id) || !q.get(`SELECT 1 x FROM ${RESOURCES[fd.from].table} WHERE id=?`, id)) throw bad(`${fd.label}: choose a valid item`);
      return id;
    }
    case 'idlist': {
      const arr = (Array.isArray(v) ? v : String(v).split(',')).map(Number).filter(Boolean);
      for (const id of arr) if (!q.get(`SELECT 1 x FROM ${RESOURCES[fd.from].table} WHERE id=? AND active=1`, id)) throw bad(`${fd.label}: item ${id} does not exist`);
      if (fd.req && !arr.length) throw bad(`${fd.label} is required`);
      return arr;
    }
    default: throw bad('Unsupported field');
  }
}

// Returns a clean {col: value} object (arrays stay arrays; serialised on write). partial = only provided keys.
export function clean(resKey, values, { partial = false, creating = false } = {}) {
  const res = RESOURCES[resKey];
  if (!res) throw bad('Unknown resource');
  const out = {};
  for (const [k, fd] of Object.entries(res.fields)) {
    if (fd.createOnly && !creating) continue;
    if (partial && !(k in (values || {}))) continue;
    out[k] = cleanField(k, fd, values?.[k]);
  }
  if (resKey === 'products' && out.mrp != null && out.price != null && out.mrp < out.price) throw bad('MRP cannot be lower than the selling price');
  return out;
}

const ser = (res, row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, JSONF.has(res.fields[k]?.type) ? JSON.stringify(v) : v]));
const deser = (res, row) => { if (!row) return row; const o = { ...row }; for (const [k, fd] of Object.entries(res.fields)) if (JSONF.has(fd.type)) { try { o[k] = JSON.parse(o[k] || '[]'); } catch { o[k] = []; } } return o; };

export function listRows(resKey) {
  const res = RESOURCES[resKey];
  if (res.special === 'settings') return Object.entries(SETTING_DEFS).map(([key, d]) => ({ key, id: key, label: d.label, value: getSetting(key), active: 1 }));
  return q.all(`SELECT * FROM ${res.table} ORDER BY ${res.pk}`).map((r) => ({ id: r[res.pk], ...deser(res, r) }));
}
export function getRow(resKey, id) {
  const res = RESOURCES[resKey];
  if (res.special === 'settings') return SETTING_DEFS[id] ? { id, key: id, value: getSetting(id) } : null;
  const r = q.get(`SELECT * FROM ${res.table} WHERE ${res.pk}=?`, res.pk === 'id' && res.table !== 'packages' ? Number(id) : String(id));
  return r ? { id: r[res.pk], ...deser(res, r) } : null;
}

// Apply a (validated) change. Returns the target id.
export function applyChange(resKey, action, id, values) {
  const res = RESOURCES[resKey];
  const pkVal = res.pk === 'id' && res.table !== 'packages' ? Number(id) : String(id);
  try {
    if (res.special === 'settings') {
      if (action !== 'update' || !SETTING_DEFS[id]) throw bad('Unknown setting');
      setSetting(id, values.value);
      return id;
    }
    if (action === 'create') {
      const row = ser(res, values);
      const cols = Object.keys(row);
      const info = q.run(`INSERT INTO ${res.table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...cols.map((c) => row[c]));
      return res.pk === 'id' && res.table !== 'packages' ? Number(info.lastInsertRowid) : row[res.pk];
    }
    if (!getRow(resKey, id)) throw bad('That record no longer exists');
    if (action === 'update') {
      const row = ser(res, values);
      const cols = Object.keys(row);
      if (!cols.length) return id;
      q.run(`UPDATE ${res.table} SET ${cols.map((c) => `${c}=?`).join(',')} WHERE ${res.pk}=?`, ...cols.map((c) => row[c]), pkVal);
    } else if (action === 'delete') {
      if (res.hardDelete) q.run(`DELETE FROM ${res.table} WHERE ${res.pk}=?`, pkVal);
      else q.run(`UPDATE ${res.table} SET active=0 WHERE ${res.pk}=?`, pkVal);
    } else if (action === 'restore') {
      q.run(`UPDATE ${res.table} SET active=1 WHERE ${res.pk}=?`, pkVal);
    } else throw bad('Unknown action');
    return id;
  } catch (e) {
    if (/UNIQUE/.test(String(e.message))) throw bad('A record with the same unique value (SKU / name / id) already exists');
    throw e;
  }
}

export function metaFor() {
  return Object.entries(RESOURCES).map(([key, r]) => ({
    key, label: r.label, pk: r.pk, active: !!r.active, hardDelete: !!r.hardDelete, partner: r.partner || null, special: r.special || null, list: r.list,
    fields: Object.entries(r.fields).map(([k, fd]) => ({ key: k, label: fd.label, type: fd.type, req: !!fd.req, options: fd.options || null, from: fd.from || null, help: fd.help || null, createOnly: !!fd.createOnly, allowBlank: !!fd.allowBlank })),
  }));
}

export function diffFor(resKey, action, before, values) {
  const res = RESOURCES[resKey];
  if (!values) return [];
  return Object.keys(values).filter((k) => res.fields[k]).map((k) => ({ key: k, label: res.fields[k].label, type: res.fields[k].type, from: before ? before[k] ?? null : null, to: values[k] }))
    .filter((d) => action === 'create' || JSON.stringify(d.from) !== JSON.stringify(d.to));
}
