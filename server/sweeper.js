import { q, tx } from './db.js';
import { config } from './config.js';
import { notify } from './notify.js';
import { releaseBooking } from './payments.js';
import { jparse } from './util.js';
import { purgeExpired } from './ingredient/history.js';

export function sweep() {
  const now = Date.now();
  purgeExpired(); // Ingredient Check retention (hourly)
  // unpaid slot holds
  q.run("UPDATE bookings SET status='cancelled', updated_at=? WHERE status='pending_payment' AND created_at<?", now, now - config.holdMin * 60e3);
  // PMU requests the artist never answered
  for (const b of q.all("SELECT * FROM bookings WHERE kind='pmu' AND status='pending_acceptance' AND expires_at<?", now))
    releaseBooking(b, 'expired', 'The artist did not respond in time.');
  // unpaid shop orders → restore reserved stock
  for (const o of q.all("SELECT * FROM orders WHERE status='pending_payment' AND created_at<?", now - config.orderHoldMin * 60e3)) cancelOrder(o);
  // appointment reminders (clinic + consult): 1 hour before
  for (const b of q.all("SELECT * FROM bookings WHERE status='confirmed' AND kind IN ('clinic','consult') AND reminded=0")) {
    const start = Date.parse(b.slot_start);
    if (start - now < 3600e3 && start > now - 600e3) {
      q.run('UPDATE bookings SET reminded=1 WHERE id=?', b.id);
      notify(b.user_id, 'Appointment reminder', `${b.title} starts at ${new Date(start).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}.`, '#/bookings', `rem-${b.id}`);
    }
  }
}

export function cancelOrder(o, status = 'cancelled') {
  tx(() => {
    for (const it of jparse(o.items, [])) q.run('UPDATE products SET stock=stock+? WHERE id=?', it.qty, it.id);
    q.run('UPDATE orders SET status=? WHERE id=?', status, o.id);
  });
}

export function startSweeper() {
  const t = setInterval(() => {
    try { sweep(); } catch (e) { console.error('sweep failed', e); }
  }, 60e3);
  t.unref();
  return t;
}
