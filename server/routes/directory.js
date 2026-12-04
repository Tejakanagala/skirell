import { Router } from 'express';
import { q } from '../db.js';
import { slotsFor, daysAhead, targetOf } from '../slots.js';
import { bad, isPin, jparse, notFound } from '../util.js';

const r = Router();
const pinDist = (a, b) => Math.abs(Number(a) - Number(b));

r.get('/clinics', (req, res) => {
  const pin = String(req.query.pin || '');
  if (!isPin(pin)) throw bad('Enter a valid 6-digit PIN code');
  const items = q.all('SELECT * FROM clinics WHERE active=1 AND substr(pin,1,3)=?', pin.slice(0, 3)).sort((a, b) => pinDist(a.pin, pin) - pinDist(b.pin, pin));
  res.json({ items });
});
r.get('/clinics/:id', (req, res) => {
  const c = q.get('SELECT * FROM clinics WHERE id=? AND active=1', Number(req.params.id));
  if (!c) throw notFound();
  res.json({ clinic: c });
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
  const days = daysAhead(14);
  const day = req.query.day ? String(req.query.day) : days[0];
  res.json({ days, day, slots: slotsFor(kind, id, day) });
});

export default r;
