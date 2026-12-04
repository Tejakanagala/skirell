import { clamp, jparse } from './util.js';

export const REGION_TYPES = ['Redness', 'Dark spot', 'Texture', 'Shine', 'Area of attention'];

// Validate regions coming from the browser (heuristics) or from the AI. Coordinates are 0..1 of the stored photo.
export function cleanRegions(list, max = 8) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, max).map((r) => ({
    x: +clamp(r?.x, 0, 1).toFixed(3), y: +clamp(r?.y, 0, 1).toFixed(3), r: +clamp(r?.r ?? 0.07, 0.03, 0.2).toFixed(3),
    type: REGION_TYPES.includes(r?.type) ? r.type : 'Area of attention',
    label: String(r?.label || r?.type || 'Area of attention').slice(0, 40), note: String(r?.note || '').slice(0, 200),
    s: +clamp(r?.s ?? 1, 0, 10).toFixed(1),
  }));
}

const ORD = {
  hydration: { Low: 0, Moderate: 1, Good: 2 },
  oil: { High: 0, Low: 1, Balanced: 2 },
  texture: { Uneven: 0, 'Slightly uneven': 1, Smooth: 2 },
  sensitivity: { High: 0, Moderate: 1, Low: 2 },
};
export const goodness = (metric, v) => ORD[metric]?.[v] ?? 1;
const NAMES = { hydration: 'Hydration', oil: 'Oil level', texture: 'Texture', sensitivity: 'Sensitivity' };

const REGION_NOTE = {
  Redness: 'Area that looks redder than the rest of your face – may point to irritation or sensitivity.',
  'Dark spot': 'Darker patch compared with surrounding skin – could be a mark, pigmentation or shadow.',
  Texture: 'Area with more unevenness than the rest of your skin – bumps, pores or dry patches.',
  Shine: 'Shiny area – likely excess oil or reflected light.',
  'Area of attention': 'Area worth a closer look.',
};

// Rule-based report used when AI is off / unavailable / user did not consent
export function heuristicReport({ a, regions, concerns }) {
  const f = { hydration: a.hydration, oil: a.oil, texture: a.texture, sensitivity: a.sensitivity };
  const problems = [], strengths = [];
  if (f.hydration === 'Low') problems.push({ name: 'Dehydration', severity: 'Moderate', note: 'Skin looks low on water. Use a humectant serum (hyaluronic acid) and a barrier moisturiser.' });
  else if (f.hydration === 'Moderate') problems.push({ name: 'Mild dryness', severity: 'Mild', note: 'Slightly low hydration – layer a light serum under your moisturiser.' });
  else strengths.push('Good hydration');
  if (f.oil === 'High') problems.push({ name: 'Excess oil', severity: 'Moderate', note: 'Shine and oil are high – use a gentle gel cleanser and an oil-free moisturiser.' });
  else if (f.oil === 'Balanced') strengths.push('Balanced oil level');
  if (f.texture === 'Uneven') problems.push({ name: 'Uneven texture', severity: 'Moderate', note: 'Visible roughness – gentle exfoliation (lactic/salicylic acid) can help.' });
  else if (f.texture === 'Slightly uneven') problems.push({ name: 'Slightly uneven texture', severity: 'Mild', note: 'Minor unevenness – a weekly mild exfoliant and sunscreen help.' });
  else strengths.push('Smooth texture');
  if (f.sensitivity === 'High') problems.push({ name: 'Sensitive skin barrier / redness', severity: 'Moderate', note: 'Signs of reactivity. Choose fragrance-free products and add barrier support (ceramides).' });
  else if (f.sensitivity === 'Moderate') problems.push({ name: 'Some sensitivity', severity: 'Mild', note: 'Patch-test new products and avoid strong actives together.' });
  else strengths.push('Low sensitivity');
  for (const c of concerns || []) problems.push({ name: c.name, severity: c.severity, note: 'You reported this concern.' });

  const areas = regions.map((r, i) => ({ ...r, n: i + 1, note: r.note || REGION_NOTE[r.type] }));
  const recs = [{ type: 'curate', title: 'Build a routine for your skin', text: 'Get a step-by-step AM/PM plan with matched products.' }];
  if (problems.length) recs.push({ type: 'shop', title: 'Shop matched products', text: 'Products picked for your skin type and concerns.' });
  if (a.extreme || a.score < 55 || f.sensitivity === 'High') recs.push({ type: 'consult', title: 'Talk to a dermatologist', text: 'Your results suggest it is worth having a professional look.' });
  else recs.push({ type: 'clinic', title: 'Visit a clinic', text: 'Book a dermatologist near you for a detailed assessment.' });
  return {
    provider: 'estimate',
    headline: `Your skin score is ${a.score}/100 – ${a.band}`,
    summary: a.summary + (areas.length ? ` We marked ${areas.length} area${areas.length > 1 ? 's' : ''} on your photo that deserve attention.` : ''),
    problems: problems.slice(0, 8), strengths, areas, recommendations: recs,
    disclaimer: 'Cosmetic estimate – not a medical diagnosis. See a dermatologist for skin conditions.',
  };
}

export function compareHeuristic(A, B) {
  const changes = [];
  for (const m of Object.keys(NAMES)) {
    const ga = goodness(m, A[m]), gb = goodness(m, B[m]);
    changes.push({ metric: NAMES[m], from: A[m], to: B[m], direction: gb > ga ? 'better' : gb < ga ? 'worse' : 'same' });
  }
  const ra = jparse(A.regions, []).length, rb = jparse(B.regions, []).length;
  changes.push({ metric: 'Areas of attention', from: String(ra), to: String(rb), direction: rb < ra ? 'better' : rb > ra ? 'worse' : 'same' });
  const delta = B.score - A.score;
  const better = changes.filter((c) => c.direction === 'better').map((c) => c.metric.toLowerCase());
  const worse = changes.filter((c) => c.direction === 'worse').map((c) => c.metric.toLowerCase());
  let summary = `Your score ${delta === 0 ? 'is unchanged' : delta > 0 ? `improved by ${delta} points` : `dropped by ${-delta} points`} (${A.score} → ${B.score}).`;
  if (better.length) summary += ` Improved: ${better.join(', ')}.`;
  if (worse.length) summary += ` Needs attention: ${worse.join(', ')}.`;
  if (!better.length && !worse.length) summary += ' No measurable change in the main indicators.';
  return { provider: 'estimate', scoreDelta: delta, changes, summary };
}
