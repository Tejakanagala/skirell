import { h, toast } from '../ui.js';
import { api, session } from '../api.js';
import { go } from '../router.js';
import { errBox, withBusy } from '../components.js';

const safeNext = (n) => (n && /^#\/[\w\-/?=&%.]*$/.test(n) ? n : '#/');
function done(res, next) {
  session.set(res.token); session.user = res.user;
  document.dispatchEvent(new CustomEvent('authchange'));
  go(safeNext(next));
}
const shell = (title, sub, ...kids) => h('div.pad', { style: { paddingTop: '40px' } },
  h('div.brand.center', { style: { marginBottom: '22px' } }, h('div.w', { style: { fontSize: '28px' } }, 'SKIRELL'), h('div.s', 'SKIN · HAIR · AESTHETICS')),
  h('div.card', h('h2', title), sub && h('p.muted.small', sub), ...kids),
  h('p.center.small.muted.mt16', h('a', { href: '#/' }, 'Continue as guest')));

export function login({ query }) {
  const err = errBox();
  const mobile = h('input.t', { type: 'tel', inputmode: 'numeric', autocomplete: 'username', maxlength: 10, placeholder: '10-digit mobile number' });
  const pw = h('input.t', { type: 'password', autocomplete: 'current-password', placeholder: 'Password' });
  const btn = h('button.btn.primary.block.mt16', { onclick: () => withBusy(btn, async () => {
    err.show('');
    try { done(await api.post('/auth/login', { mobile: mobile.value, password: pw.value }), query.next); } catch (e) { err.show(e.message); }
  }) }, 'Log in');
  pw.addEventListener('keydown', (e) => e.key === 'Enter' && btn.click());
  return shell('Welcome back', 'Log in with your mobile number', h('label.f', 'Mobile number'), mobile, h('label.f', 'Password'), pw, err, btn,
    h('div.row.between.mt16', h('a', { href: `#/forgot?next=${encodeURIComponent(query.next || '')}` }, 'Forgot password?'), h('a', { href: `#/register?next=${encodeURIComponent(query.next || '')}` }, 'Create account')));
}

// Shared OTP → password flow. purpose: 'register' | 'reset'
function otpFlow(purpose, next) {
  const box = h('div');
  const state = { mobile: '', ticket: '' };
  const err = errBox();
  const stepMobile = () => {
    err.show('');
    const mobile = h('input.t', { type: 'tel', inputmode: 'numeric', maxlength: 10, placeholder: '10-digit mobile number', autocomplete: 'tel-national' });
    const name = purpose === 'register' ? h('input.t', { placeholder: 'Your name', maxlength: 60, autocomplete: 'name' }) : null;
    const btn = h('button.btn.primary.block.mt16', { onclick: () => withBusy(btn, async () => {
      err.show('');
      try {
        const r = await api.post('/auth/otp/send', { mobile: mobile.value, purpose });
        state.mobile = mobile.value; state.name = name?.value;
        if (r.devOtp) toast(`Dev OTP: ${r.devOtp}`, 'ok');
        stepOtp();
      } catch (e) { err.show(e.message); }
    }) }, 'Send OTP');
    box.replaceChildren(name && h('label.f', 'Name'), name, h('label.f', purpose === 'register' ? 'Mobile number (this will be your username)' : 'Registered mobile number'), mobile, err, btn);
  };
  const stepOtp = () => {
    err.show('');
    const code = h('input.t.otp', { inputmode: 'numeric', maxlength: 6, placeholder: '••••••', autocomplete: 'one-time-code' });
    const btn = h('button.btn.primary.block.mt16', { onclick: () => withBusy(btn, async () => {
      err.show('');
      try { state.ticket = (await api.post('/auth/otp/verify', { mobile: state.mobile, purpose, code: code.value })).ticket; stepPassword(); } catch (e) { err.show(e.message); }
    }) }, 'Verify OTP');
    const resend = h('button.linkbtn', { onclick: async () => { try { const r = await api.post('/auth/otp/send', { mobile: state.mobile, purpose }); toast(r.devOtp ? `Dev OTP: ${r.devOtp}` : 'OTP sent', 'ok'); } catch (e) { err.show(e.message); } } }, 'Resend OTP');
    box.replaceChildren(h('p.muted.small', `Enter the 6-digit OTP sent to +91 ${state.mobile}`), h('label.f', 'OTP'), code, err, btn, h('div.center.mt8', resend, h('button.linkbtn', { onclick: stepMobile }, 'Change number')));
  };
  const stepPassword = () => {
    err.show('');
    const pw = h('input.t', { type: 'password', autocomplete: 'new-password', placeholder: 'At least 8 characters, letters + numbers' });
    const pw2 = h('input.t', { type: 'password', autocomplete: 'new-password', placeholder: 'Re-enter password' });
    const btn = h('button.btn.primary.block.mt16', { onclick: () => withBusy(btn, async () => {
      err.show('');
      if (pw.value !== pw2.value) return err.show('Passwords do not match');
      try {
        const res = purpose === 'register'
          ? await api.post('/auth/register', { ticket: state.ticket, password: pw.value, name: state.name })
          : await api.post('/auth/reset', { ticket: state.ticket, password: pw.value });
        toast(purpose === 'register' ? 'Account created' : 'Password updated – you are logged in', 'ok');
        done(res, next);
      } catch (e) { err.show(e.message); }
    }) }, purpose === 'register' ? 'Create account' : 'Save new password');
    box.replaceChildren(h('p.muted.small', 'Mobile verified ✓'), h('label.f', purpose === 'register' ? 'Create password' : 'New password'), pw, h('label.f', 'Confirm password'), pw2, err, btn);
  };
  stepMobile();
  return box;
}
export const register = ({ query }) => shell('Create your account', 'Verify your mobile number to get started', otpFlow('register', query.next), h('p.center.small.mt16', 'Already have an account? ', h('a', { href: `#/login?next=${encodeURIComponent(query.next || '')}` }, 'Log in')));
export const forgot = ({ query }) => shell('Reset password', 'We will send an OTP to your registered mobile number', otpFlow('reset', query.next), h('p.center.small.mt16', h('a', { href: '#/login' }, 'Back to login')));
