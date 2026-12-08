import { Router } from 'express';
import { q } from '../db.js';
import { isValidSlot, targetOf, ACTIVE } from '../slots.js';
import { refundBooking } from '../payments.js';
import { bad, conflict, notFound, str, wrap, ref } from '../util.js';
import { notify } from '../notify.js';

const r = Router();
const CANCEL_WINDOW_H = { clinic: 4, consult: 2, pmu: 24 };

export function bookingOut(b) {
  const o = { id: b.id, ref: b.ref, kind: b.kind, title: b.title, slot: b.slot_start, durationMin: b.duration_min, reason: b.reason, amount: b.amount, status: b.status, expiresAt: b.expires_at, meetingUrl: b.status === 'confirmed' ? b.meeting_url : null, createdAt: b.created_at };
  const t = targetOf(b.kind, b.target_id);
  if (b.kind === 'clinic') o.target = { name: t?.name, address: t?.address, city: t?.city, lat: t?.lat, lng: t?.lng, phone: t?.phone, doctor: b.doctor_id ? q.get('SELECT name FROM clinic_doctors WHERE id=?', b.doctor_id)?.name || null : null };
  if (b.kind === 'consult') o.target = { name: t?.name, speciality: t?.speciality };
  if (b.kind === 'pmu') o.target = { name: t?.name, studio: t?.studio, address: t?.studio_address, lat: t?.lat, lng: t?.lng };
  return o;
}

r.post('/', wrap(async (req, res) => {
  const kind = req.body.kind, targetId = Number(req.body.targetId), slot = String(req.body.slot || '');
  if (!['clinic', 'consult', 'pmu'].includes(kind)) throw bad('Invalid booking type');
  const t = targetOf(kind, targetId);
  if (!t) throw notFound('Not found');
  let amount, title, duration = 30, serviceId = null, doctorId = null;
  if (kind === 'clinic') {
    amount = t.fee; title = `Clinic visit – ${t.name}`;
    // clinics with doctors need one chosen; each doctor has their own calendar
    const docs = q.all('SELECT id FROM clinic_doctors WHERE clinic_id=? AND active=1', t.id);
    if (docs.length) {
      doctorId = Number(req.body.doctorId);
      if (!docs.some((d) => d.id === doctorId)) throw bad('Please choose a doctor');
    }
  }
  else if (kind === 'consult') { amount = t.fee; title = `Online consultation – ${t.name}`; duration = 30; }
  else {
    const s = q.get('SELECT * FROM pmu_services WHERE id=? AND active=1', Number(req.body.serviceId));
    if (!s) throw bad('Choose a PMU service');
    serviceId = s.id; amount = s.price; duration = s.duration_min; title = `${s.name} – ${t.studio}`;
  }
  if (kind === 'consult' && str(req.body.reason, 600).length < 5) throw bad('Please describe the reason for consultation');
  // retry after a failed/abandoned payment: reuse the user's own unpaid hold on this slot
  const own = q.get("SELECT * FROM bookings WHERE user_id=? AND kind=? AND target_id=? AND IFNULL(doctor_id,0)=? AND slot_start=? AND status='pending_payment'", req.user.id, kind, targetId, doctorId || 0, slot);
  if (own) {
    q.run('UPDATE bookings SET created_at=?, reason=?, amount=?, service_id=?, title=?, duration_min=? WHERE id=?', Date.now(), str(req.body.reason, 600) || null, amount, serviceId, title, duration, own.id);
    return res.json({ kind: 'booking', refId: own.id, amount });
  }
  if (!isValidSlot(kind, targetId, slot, doctorId)) throw conflict('That time slot is no longer available. Please pick another.');
  try {
    const info = q.run("INSERT INTO bookings(ref,user_id,kind,target_id,service_id,title,slot_start,duration_min,reason,amount,status,created_at,updated_at,doctor_id) VALUES(?,?,?,?,?,?,?,?,?,?,'pending_payment',?,?,?)",
      ref('SKB'), req.user.id, kind, targetId, serviceId, title, slot, duration, str(req.body.reason, 600) || null, amount, Date.now(), Date.now(), doctorId);
    res.json({ kind: 'booking', refId: Number(info.lastInsertRowid), amount });
  } catch (e) {
    if (/UNIQUE/.test(String(e.message))) throw conflict('That slot was just taken. Please pick another.');
    throw e;
  }
}));

r.get('/', (req, res) => {
  const rows = q.all("SELECT * FROM bookings WHERE user_id=? AND status NOT IN ('pending_payment','cancelled') ORDER BY slot_start DESC LIMIT 100", req.user.id);
  res.json({ items: rows.map(bookingOut) });
});
r.get('/:id', (req, res) => {
  const b = q.get('SELECT * FROM bookings WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!b) throw notFound();
  res.json({ booking: bookingOut(b) });
});

r.post('/:id/cancel', wrap(async (req, res) => {
  const b = q.get('SELECT * FROM bookings WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!b) throw notFound();
  if (!ACTIVE.includes(b.status)) throw conflict('This booking cannot be cancelled');
  if (b.status === 'confirmed') {
    const hrs = (Date.parse(b.slot_start) - Date.now()) / 3600e3;
    if (hrs < CANCEL_WINDOW_H[b.kind]) throw conflict(`Free cancellation closes ${CANCEL_WINDOW_H[b.kind]} hours before the appointment`);
  }
  if (b.status === 'pending_acceptance') {
    const { releaseBooking } = await import('../payments.js');
    releaseBooking(b, 'cancelled', 'You cancelled this request.');
    return res.json({ ok: true });
  }
  const refunded = b.status === 'confirmed' ? await refundBooking(b) : false;
  q.run("UPDATE bookings SET status='cancelled', updated_at=? WHERE id=?", Date.now(), b.id);
  notify(b.user_id, 'Booking cancelled', refunded ? `${b.ref} cancelled. Your refund has been initiated (5–7 working days).` : `${b.ref} cancelled.`, '#/bookings');
  res.json({ ok: true, refunded });
}));

export default r;
