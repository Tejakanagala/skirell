import { h, icon, toast, empty } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, withBusy } from '../components.js';
import { productRow, routineList } from './curate.js';
import { scheduleReminder } from '../reminders.js';

export async function myPlan() {
  const { plan } = await api.get('/plan');
  if (!plan) return h('div', pageHead('My Plan'), h('div.content', empty('🧴', 'No plan yet', 'Answer a few questions and get a routine built for your skin.', h('button.btn.primary.mt12', { onclick: () => go('#/curate') }, 'Curate Your Skin'))));
  const root = h('div');
  const draw = (p) => {
    const t = p.today, pct = t.total ? Math.round((t.done.length / t.total) * 100) : 0;
    const prods = [...new Map(p.steps.filter((s) => s.product).map((s) => [s.product.id, s.product])).values()];
    scheduleReminder(p);
    root.replaceChildren(pageHead('My Plan'), h('div.content.col',
      h('div.card', h('div.row.between', h('div', h('b', `${p.packageName} plan`), h('div.small.muted', `Week ${p.weekNo} of ${p.weeks}`)), h('span.pill', icon('flame'), `${p.streak}-day streak`)),
        h('div.progress.mt12', h('i', { style: { width: pct + '%' } })), h('div.small.muted.mt8', t.completed ? 'All steps completed today 🎉 Streak updated.' : `${t.done.length}/${t.total} steps done today. Partial progress is saved.`)),
      !p.saved && h('div.card', h('p', 'Your plan isn’t saved to Home yet.'), h('button.btn.primary', { onclick: async (e) => { await api.post('/plan/save'); toast('Saved to Home', 'ok'); go('#/'); } }, 'Save My Plan')),
      h('h3', 'Today’s check-in'),
      ['AM', 'PM', 'WEEKLY'].map((w) => p.steps.filter((s) => s.when === w && t.stepIds.includes(s.id)).length > 0 && h('div.col.gap8', h('div.small.muted', w === 'AM' ? '☀️ MORNING' : w === 'PM' ? '🌙 EVENING' : '🗓 WEEKLY'),
        p.steps.filter((s) => s.when === w && t.stepIds.includes(s.id)).map((s) => {
          const on = t.done.includes(s.id);
          return h('button.chk' + (on ? '.done' : ''), { role: 'checkbox', 'aria-checked': on, onclick: async () => { try { draw((await api.post('/plan/checkin', { stepId: s.id, done: !on })).plan); } catch (e) { toast(e.message, 'bad'); } } },
            h('span.box', on && icon('check')), h('span', h('b', s.title), s.product && h('span.muted.small', ` · ${s.product.name}`), h('div.small.muted', s.how)));
        }))),
      h('div.card', h('div.row.between', h('div', h('b', 'Daily reminders'), h('div.small.muted', 'A nudge to complete your routine')), h('button.btn.small' + (p.reminders.enabled ? '.primary' : ''), { onclick: (e) => toggleReminders(e.target, p, draw) }, p.reminders.enabled ? 'On' : 'Enable')),
        p.reminders.enabled && h('div.row.mt12', h('span.small', 'Time'), h('input.t', { type: 'time', value: p.reminders.time, style: { width: '130px' }, onchange: async (e) => draw((await api.put('/plan/reminders', { enabled: true, time: e.target.value })).plan) })),
        p.reminders.enabled && h('p.small.muted.mt8', 'Reminders show while Skirell is open or installed to your home screen. Allow notifications when asked.')),
      h('h3', 'Products in your plan'), prods.map(productRow),
      h('h3', 'Full routine'), routineList(p.steps),
      h('button.btn.ghost.block', { onclick: () => go('#/analysis') }, icon('camera'), 'Re-check my skin (Update Selfie)')));
  };
  draw(plan);
  return root;
}

async function toggleReminders(btn, p, draw) {
  const enable = !p.reminders.enabled;
  if (enable && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  if (enable && 'Notification' in window && Notification.permission === 'denied') toast('Notifications are blocked in your browser settings. You will still see an in-app prompt.');
  try { draw((await api.put('/plan/reminders', { enabled: enable, time: p.reminders.time })).plan); } catch (e) { toast(e.message, 'bad'); }
}
