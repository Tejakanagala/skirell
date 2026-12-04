import { h, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { go } from '../router.js';
import { pageHead, selfiePicker, analysisCard, withBusy, errBox } from '../components.js';

// "Get Your Analysis" / "Update Selfie": selfie → saved analysis → compare with previous → Home
export async function analysis() {
  const { analysis: prev } = await api.get('/skin/analysis/latest');
  const state = {};
  const err = errBox();
  const btn = h('button.btn.primary.block', { disabled: true, onclick: () => withBusy(btn, async () => {
    err.show('');
    const f = new FormData();
    f.set('photo', state.result.blob, 'selfie.jpg');
    f.set('metrics', JSON.stringify(state.result.metrics));
    try {
      const r = await api.upload('/skin/analysis', f);
      toast('Analysis saved', 'ok');
      sessionStorage.setItem('skirell.justAnalysed', JSON.stringify({ quizDone: r.quizDone }));
      go('#/analysis/result');
    } catch (e) { err.show(e.message); }
  }) }, 'Analyse my skin');
  const picker = selfiePicker(state, () => { btn.disabled = false; });
  return h('div', pageHead(prev ? 'Update Selfie' : 'Get Your Analysis'),
    h('div.content', h('div.col', picker, err, btn,
      h('div.note', 'We estimate hydration, oil, texture and sensitivity from your selfie plus simple image statistics. It is a cosmetic guide, not a medical diagnosis. For skin conditions, please consult a dermatologist.'))));
}

export async function analysisResult() {
  const { analysis: a } = await api.get('/skin/analysis/latest');
  if (!a) return go('#/analysis');
  const meta = JSON.parse(sessionStorage.getItem('skirell.justAnalysed') || '{}');
  return h('div', pageHead('Your result', { fallback: '#/' }),
    h('div.content.col', analysisCard(a, { onBuild: () => go('#/curate?fast=1') }),
      a.delta != null && h('div.card', h('b', 'Compared with your previous result'), h('p', `Your score is ${a.delta === 0 ? 'unchanged' : a.delta > 0 ? `up by ${a.delta} points 🎉` : `down by ${-a.delta} points`}.`)),
      !meta.quizDone && h('div.card', h('b', 'Improve accuracy'), h('p.muted.small', 'Answer 6 quick questions about your skin so we can tailor results and your routine.'), h('button.btn.ghost', { onclick: () => go('#/curate') }, 'Take skin-type questionnaire')),
      h('button.btn.primary.block', { onclick: () => go('#/') }, icon('check'), 'Done – back to Home')));
}
