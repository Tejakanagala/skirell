// Daily routine reminder: fires while the app is open (browser notification if permitted, else in-app toast).
import { toast } from './ui.js';
let timer;
export function scheduleReminder(plan) {
  clearTimeout(timer);
  if (!plan?.reminders?.enabled) return;
  const [H, M] = plan.reminders.time.split(':').map(Number);
  const now = new Date(), at = new Date();
  at.setHours(H, M, 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  timer = setTimeout(() => {
    const msg = 'Time for your Skirell routine ✨';
    if ('Notification' in window && Notification.permission === 'granted') new Notification('Skirell', { body: msg, icon: '/app/icon.svg' });
    else toast(msg);
    scheduleReminder(plan);
  }, Math.min(at - now, 2 ** 31 - 1));
}
