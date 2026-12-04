import { q } from './db.js';
import { istDay, bad } from './util.js';

const CFG = {
  clinic: { start: 10, end: 18, step: 30, closedSun: true },
  consult: { start: 9, end: 20, step: 60, closedSun: false },
  pmu: { times: ['10:00', '13:00', '16:00'], closedSun: true },
};
export const ACTIVE = ['pending_payment', 'pending_acceptance', 'confirmed', 'charge_failed'];
const LEAD_MS = 60 * 60e3;

export function targetOf(kind, id) {
  const t = kind === 'clinic' ? q.get('SELECT * FROM clinics WHERE id=? AND active=1', id) : kind === 'consult' ? q.get('SELECT * FROM doctors WHERE id=? AND active=1', id) : kind === 'pmu' ? q.get('SELECT * FROM artists WHERE id=? AND active=1', id) : null;
  return t;
}

function timesFor(kind) {
  const c = CFG[kind];
  if (c.times) return c.times;
  const out = [];
  for (let m = c.start * 60; m < c.end * 60; m += c.step) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return out;
}

export const slotIso = (day, hhmm) => `${day}T${hhmm}:00+05:30`;

export function daysAhead(n = 14) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(istDay(Date.now() + i * 86400e3));
  return out;
}

export function slotsFor(kind, targetId, day) {
  if (!CFG[kind]) throw bad('Unknown kind');
  if (!daysAhead().includes(day)) return [];
  const dow = new Date(day + 'T00:00:00Z').getUTCDay();
  if (CFG[kind].closedSun && dow === 0) return [];
  const taken = new Set(q.all(`SELECT slot_start FROM bookings WHERE kind=? AND target_id=? AND slot_start LIKE ? AND status IN (${ACTIVE.map(() => '?').join(',')})`, kind, targetId, day + '%', ...ACTIVE).map((r) => r.slot_start));
  return timesFor(kind).map((t) => {
    const iso = slotIso(day, t);
    return { start: iso, label: t, available: Date.parse(iso) > Date.now() + LEAD_MS && !taken.has(iso) };
  });
}

export function isValidSlot(kind, targetId, iso) {
  const day = String(iso).slice(0, 10);
  return slotsFor(kind, targetId, day).some((s) => s.start === iso && s.available);
}
