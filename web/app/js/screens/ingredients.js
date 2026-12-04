import { h, icon, empty } from '../ui.js';
import { api } from '../api.js';
import { pageHead, errBox, withBusy } from '../components.js';
import { go } from '../router.js';

const VERDICT = { good: ['✅ Good fit for your skin', 'good'], caution: ['⚠️ Use with caution', 'caution'], not_recommended: ['⛔ Not recommended for your skin', 'not_recommended'] };

export async function ingredients({ query }) {
  const [{ items }, { profile }] = await Promise.all([api.get('/shop/products'), api.get('/skin/profile')]);
  const text = h('textarea.t', { placeholder: 'Paste the ingredient list from the product label, separated by commas…', maxlength: 6000, style: { minHeight: '130px' } });
  const sel = h('select.t', { onchange: () => { const p = items.find((x) => String(x.id) === sel.value); if (p) text.value = p.ingredients; } }, h('option', { value: '' }, 'Or pick a Skirell shop product…'), ...items.map((p) => h('option', { value: p.id }, `${p.brand} – ${p.name}`)));
  if (query.product) { const p = items.find((x) => String(x.id) === query.product); if (p) { sel.value = p.id; text.value = p.ingredients; } }
  const out = h('div.col.mt16'), err = errBox();
  const btn = h('button.btn.primary.block.mt12', { onclick: () => withBusy(btn, async () => {
    err.show(''); out.replaceChildren();
    try {
      const r = await api.post('/skin/ingredients/check', { text: text.value });
      const [label, cls] = VERDICT[r.verdict];
      out.replaceChildren(h('div.verdict.' + cls, label), r.skin ? h('p.small.muted.center', `Checked against your ${r.skin} skin profile and latest concerns.`) : h('div.note', 'Tip: take the skin-type questionnaire in Curate Your Skin for personalised results.'),
        r.flags.length ? r.flags.map((f) => h('div.flag.' + f.level, h('b', f.title), h('div.small', f.detail))) : h('p.muted', 'No notable flags found.'),
        h('p.small.muted', `Recognised ${r.recognised} of ${r.parsed} ingredients${r.unknown ? ` (${r.unknown} not in our database, so not assessed)` : ''}. This is general guidance, not medical advice – patch-test new products and consult a dermatologist for skin conditions.`));
    } catch (e) { err.show(e.message); }
  }) }, icon('flask'), 'Check ingredients');
  return h('div', pageHead('Ingredient Check'), h('div.content', !profile?.skinType && h('div.note', { style: { marginTop: 0, marginBottom: '12px' } }, 'Add your skin type for personalised results. ', h('a', { href: '#/curate' }, 'Take the questionnaire')), h('label.f', { style: { marginTop: 0 } }, 'Ingredient list'), text, h('div.mt8', sel), err, btn, out));
}
