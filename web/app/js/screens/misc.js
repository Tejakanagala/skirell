import { h, icon, empty, toast, confirmSheet, fmtDateTime } from '../ui.js';
import { api, session } from '../api.js';
import { go } from '../router.js';
import { pageHead, withBusy } from '../components.js';

export async function notifications() {
  const { items } = await api.get('/notifications');
  api.post('/notifications/read').then(() => document.dispatchEvent(new CustomEvent('badge'))).catch(() => {});
  return h('div', pageHead('Notifications'), h('div.content.col', !items.length ? empty('🔔', 'You’re all caught up') : items.map((n) => h('button.card.flat', { style: { textAlign: 'left', width: '100%', cursor: n.link ? 'pointer' : 'default', opacity: n.read ? 0.75 : 1 }, onclick: () => n.link && go(n.link) },
    h('b', n.title), h('div.small', n.body), h('div.small.muted', fmtDateTime(n.created_at))))));
}

export async function profile() {
  const { user } = await api.get('/me');
  const name = h('input.t', { value: user.name || '', maxlength: 60 });
  const save = h('button.btn.primary', { onclick: () => withBusy(save, async () => { const r = await api.put('/me', { name: name.value }); session.user = r.user; toast('Saved', 'ok'); }) }, 'Save');
  return h('div', pageHead('Profile'), h('div.content.col',
    h('div.card', h('label.f', { style: { marginTop: 0 } }, 'Mobile (username)'), h('input.t', { value: '+91 ' + user.mobile, disabled: true }), h('label.f', 'Name'), name, h('div.mt12', save)),
    h('div.card', h('b', 'Privacy'), h('p.small.muted', 'Your selfies are stored privately and only used for your skin analysis. You can delete your account and all data at any time.'),
      h('button.btn.danger.small.mt8', { onclick: async () => {
        if (!(await confirmSheet('Delete account?', 'This permanently deletes your profile, selfies, analyses, plan, bookings and orders. This cannot be undone.', 'Delete everything', true))) return;
        try { await api.del('/me'); session.set(null); session.user = null; document.dispatchEvent(new CustomEvent('authchange')); toast('Account deleted'); go('#/'); } catch (e) { toast(e.message, 'bad'); }
      } }, icon('trash'), 'Delete my account'))));
}
