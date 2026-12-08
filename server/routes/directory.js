import { Router } from 'express';
import { q } from '../db.js';
import { slotsFor, daysAhead, targetOf } from '../slots.js';
import { searchClinics, geocodePin, reverseLabel, ratingFor, clinicCategories, doctorsOf, nextClinicSlot, CATEGORIES, RADII } from '../clinics.js';
import { nextAvailable } from '../slots.js';
import { bad, isPin, jparse, notFound } from '../util.js';

const r = Router();
const pinDist = (a, b) => Math.abs(Number(a) - Number(b));

r.get('/clinics', (req, res) => {
  const pin = String(req.query.pin || '');
  if (!isPin(pin)) throw bad('Enter a valid 6-digit PIN code');
  const items = q.all('SELECT * FROM clinics WHERE active=1 AND substr(pin,1,3)=?', pin.slice(0, 3)).sort((a, b) => pinDist(a.pin, pin) - pinDist(b.pin, pin));
  res.json({ items });
});
// PIN → coordinates (+ friendly area name) for the clinic finder
r.get('/geocode', (req, res) => {
  const g = geocodePin(String(req.query.pin || ''));
  if (!g) throw notFound('We do not have that area yet. Try a nearby PIN code.');
  res.json(g);
});

// Nearby search. Origin = GPS (lat,lng) or a PIN code. Filters: radius (3/5/10 km), category. Sort: recommended | nearest.
r.get('/clinics/search', (req, res) => {
  const radius = Number(req.query.radius ?? 5);
  if (!RADII.includes(radius)) throw bad('Choose 3, 5 or 10 km');
  const category = String(req.query.category || 'All');
  if (category !== 'All' && !CATEGORIES.includes(category)) throw bad('Unknown category');
  const sort = req.query.sort === 'nearest' ? 'nearest' : 'recommended';
  let origin;
  if (req.query.lat !== undefined || req.query.lng !== undefined) {
    const lat = Number(req.query.lat), lng = Number(req.query.lng);
    if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180) || req.query.lat === '' || req.query.lng === '') throw bad('Invalid location');
    origin = { lat, lng, source: 'gps', label: reverseLabel(lat, lng) || 'Your current location' };
  } else {
    const g = geocodePin(String(req.query.pin || ''));
    if (!g) throw notFound('We do not have that area yet. Try a nearby PIN code.');
    origin = { lat: g.lat, lng: g.lng, source: 'pin', pin: g.pin, approx: g.approx, label: g.area ? `${g.area}, ${g.city}` : `${g.city} (PIN ${g.pin})` };
  }
  const result = searchClinics({ lat: origin.lat, lng: origin.lng, radius, category, sort });
  res.json({ origin, radius, category, sort, ...result });
});

r.get('/clinics/:id', (req, res) => {
  const c = q.get('SELECT * FROM clinics WHERE id=? AND active=1', Number(req.params.id));
  if (!c) throw notFound();
  const { rating, count } = ratingFor(c.id);
  const reviews = q.all('SELECT author,rating,body,created_at FROM clinic_reviews WHERE clinic_id=? ORDER BY created_at DESC LIMIT 20', c.id);
  const doctors = doctorsOf(c.id).map((d) => ({ ...d, nextSlot: nextAvailable('clinic', c.id, d.id) }));
  const { placement_until, is_sample, ...pub } = c; // paid status is never exposed
  res.json({ clinic: { ...pub, categories: clinicCategories(c), services: jparse(c.services, []) || [], rating, reviewCount: count, nextSlot: doctors.length ? doctors.map((d) => d.nextSlot).filter(Boolean).sort()[0] || null : nextClinicSlot(c.id), sample: !!is_sample }, doctors, reviews });
});
r.get('/doctors', (_req, res) => res.json({ items: q.all('SELECT * FROM doctors WHERE active=1 ORDER BY rating DESC') }));
r.get('/pmu/services', (_req, res) => res.json({ items: q.all('SELECT * FROM pmu_services WHERE active=1') }));

// automatic artist matching: same PIN area, offers the service, best rated. `exclude` = artists the user skipped.
r.get('/pmu/match', (req, res) => {
  const pin = String(req.query.pin || ''), sid = Number(req.query.serviceId);
  if (!isPin(pin)) throw bad('Enter a valid 6-digit PIN code');
  const svc = q.get('SELECT * FROM pmu_services WHERE id=? AND active=1', sid);
  if (!svc) throw bad('Choose a PMU service');
  const exclude = new Set(String(req.query.exclude || '').split(',').map(Number).filter(Boolean));
  const eligible = q.all('SELECT * FROM artists WHERE active=1 AND substr(pin,1,3)=?', pin.slice(0, 3))
    .filter((a) => (jparse(a.services, []) || []).includes(sid) && !exclude.has(a.id))
    .sort((a, b) => pinDist(a.pin, pin) - pinDist(b.pin, pin) || b.rating - a.rating);
  res.json({ service: svc, artist: eligible[0] || null, remaining: Math.max(0, eligible.length - 1) });
});

r.get('/slots', (req, res) => {
  const kind = String(req.query.kind), id = Number(req.query.targetId);
  if (!targetOf(kind, id)) throw notFound('Not found');
  let doctorId = null;
  if (kind === 'clinic' && req.query.doctorId) {
    doctorId = Number(req.query.doctorId);
    if (!q.get('SELECT 1 x FROM clinic_doctors WHERE id=? AND clinic_id=? AND active=1', doctorId, id)) throw notFound('Doctor not found');
  }
  const days = daysAhead(14);
  const day = req.query.day ? String(req.query.day) : days[0];
  res.json({ days, day, slots: slotsFor(kind, id, day, doctorId) });
});

export default r;
