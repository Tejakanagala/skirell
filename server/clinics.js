// Clinic finder: geocoding (PIN → coordinates), distance, categories, ratings and the result ordering.
import { q } from './db.js';
import { nextAvailable } from './slots.js';
import { jparse, istDay, bad, isPin } from './util.js';

export const CATEGORIES = ['Dermatology', 'Acne Care', 'Pigmentation', 'Hair & Scalp', 'Aesthetic Treatments'];
export const RADII = [3, 5, 10];
export const MAX_RADIUS = Math.max(...RADII);

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ---------- PIN → coordinates ----------
// 1) exact PIN in pin_areas  2) average of clinics sharing the PIN  3) average of the 3-digit area prefix (approximate)
export function geocodePin(pin) {
  if (!isPin(pin)) throw bad('Enter a valid 6-digit PIN code');
  const exact = q.get('SELECT * FROM pin_areas WHERE pin=?', pin);
  if (exact) return { pin, lat: exact.lat, lng: exact.lng, area: exact.area, city: exact.city, approx: false };
  const same = q.all('SELECT lat,lng,area,city FROM clinics WHERE active=1 AND pin=? AND lat IS NOT NULL AND lng IS NOT NULL', pin);
  if (same.length) return { pin, ...avg(same), area: same[0].area || null, city: same[0].city, approx: false };
  const near = q.all('SELECT lat,lng,city FROM pin_areas WHERE substr(pin,1,3)=?', pin.slice(0, 3));
  const near2 = near.length ? near : q.all('SELECT lat,lng,city FROM clinics WHERE active=1 AND substr(pin,1,3)=? AND lat IS NOT NULL', pin.slice(0, 3));
  if (near2.length) return { pin, ...avg(near2), area: null, city: near2[0].city, approx: true };
  return null;
}
const avg = (rows) => ({ lat: rows.reduce((s, r) => s + r.lat, 0) / rows.length, lng: rows.reduce((s, r) => s + r.lng, 0) / rows.length });

// GPS → friendly label ("Madhapur, Hyderabad") using the nearest known area within 20 km
export function reverseLabel(lat, lng) {
  let best = null;
  for (const a of q.all('SELECT area,city,lat,lng FROM pin_areas')) {
    const d = haversineKm(lat, lng, a.lat, a.lng);
    if (d <= 20 && (!best || d < best.d)) best = { d, a };
  }
  return best ? [best.a.area, best.a.city].filter(Boolean).join(', ') : null;
}

// ---------- ratings / placement ----------
const ratingMap = () => new Map(q.all('SELECT clinic_id, AVG(rating) a, COUNT(*) n FROM clinic_reviews GROUP BY clinic_id').map((r) => [r.clinic_id, { rating: Math.round(r.a * 10) / 10, count: r.n }]));
export const ratingFor = (id) => ratingMap().get(id) || { rating: null, count: 0 };
const isPaid = (c, today) => !!c.placement_until && c.placement_until >= today; // paid placement active through the end date

export const clinicCategories = (c) => { const v = jparse(c.categories, null); return Array.isArray(v) && v.length ? v : ['Dermatology']; };
export const clinicCoords = (c) => {
  if (c.lat != null && c.lng != null) return { lat: c.lat, lng: c.lng };
  const a = q.get('SELECT lat,lng FROM pin_areas WHERE pin=?', c.pin);
  return a || null;
};

// Ordering contract (see docs): filter by category + radius first; among those, paid placements first
// (rating desc → review count desc → distance asc, unrated last); everyone else nearest first. No duplicates.
export function orderClinics(items, sort = 'recommended') {
  const byDist = (a, b) => a.distance - b.distance || a.id - b.id;
  if (sort === 'nearest') return [...items].sort(byDist);
  const paid = items.filter((x) => x.paid).sort((a, b) => (b.reviewCount > 0) - (a.reviewCount > 0) || (b.rating ?? 0) - (a.rating ?? 0) || b.reviewCount - a.reviewCount || byDist(a, b));
  const rest = items.filter((x) => !x.paid).sort(byDist);
  const seen = new Set();
  return [...paid, ...rest].filter((x) => (seen.has(x.id) ? false : seen.add(x.id)));
}

export function searchClinics({ lat, lng, radius, category, sort }) {
  const today = istDay();
  const ratings = ratingMap();
  const all = [];
  for (const c of q.all('SELECT * FROM clinics WHERE active=1')) {
    const pos = clinicCoords(c);
    if (!pos) continue; // cannot place it on the map → not part of "nearby"
    const distance = haversineKm(lat, lng, pos.lat, pos.lng);
    if (distance > MAX_RADIUS) continue;
    const r = ratings.get(c.id) || { rating: null, count: 0 };
    all.push({ id: c.id, name: c.name, area: c.area || null, city: c.city, pin: c.pin, fee: c.fee, hue: c.hue, categories: clinicCategories(c), distance, rating: r.rating, reviewCount: r.count, paid: isPaid(c, today) });
  }
  // chips: categories that exist in the clinic data within the widest radius
  const chipNames = CATEGORIES.filter((n) => all.some((c) => c.categories.includes(n)));
  const inRadius = all.filter((c) => c.distance <= radius);
  const counts = Object.fromEntries(chipNames.map((n) => [n, inRadius.filter((c) => c.categories.includes(n)).length]));
  const eligible = inRadius.filter((c) => category === 'All' || c.categories.includes(category));
  const ordered = orderClinics(eligible, sort).map(({ paid, distance, ...c }) => ({ ...c, distanceKm: Math.round(distance * 10) / 10, nextSlot: nextClinicSlot(c.id) }));
  return { items: ordered, total: ordered.length, categories: chipNames.map((name) => ({ name, count: counts[name] })), withinMax: all.length };
}

// earliest free slot across the clinic's doctors (or clinic-level slots when it has no doctors)
export function nextClinicSlot(clinicId) {
  const docs = q.all('SELECT id FROM clinic_doctors WHERE clinic_id=? AND active=1', clinicId);
  const times = (docs.length ? docs.map((d) => nextAvailable('clinic', clinicId, d.id)) : [nextAvailable('clinic', clinicId, null)]).filter(Boolean).sort();
  return times[0] || null;
}
export const doctorsOf = (clinicId) => q.all('SELECT id,name,speciality,experience,bio FROM clinic_doctors WHERE clinic_id=? AND active=1 ORDER BY id', clinicId);
