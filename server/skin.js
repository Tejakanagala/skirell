import { clamp } from './util.js';

// ---- Skin-type questionnaire (single source of truth; served to client) ----
export const QUIZ = [
  { id: 'q1', text: 'An hour after washing your face (no products), skin feels…', options: [
    { label: 'Tight or flaky', w: { dry: 3 } },
    { label: 'Comfortable', w: {} },
    { label: 'Shiny on forehead & nose only', w: { oil: 1.5 } },
    { label: 'Shiny all over', w: { oil: 3 } } ] },
  { id: 'q2', text: 'By midday, how oily does your skin look?', options: [
    { label: 'Not at all, it feels dry', w: { dry: 2 } },
    { label: 'Slightly, only in the T-zone', w: { oil: 1.5, dry: 1 } },
    { label: 'Quite oily across the face', w: { oil: 3 } },
    { label: 'Balanced', w: {} } ] },
  { id: 'q3', text: 'How visible are your pores?', options: [
    { label: 'Barely visible', w: { dry: 1 } },
    { label: 'Visible on nose/cheeks', w: { oil: 1.5, dry: 0.5 } },
    { label: 'Large and visible everywhere', w: { oil: 3 } } ] },
  { id: 'q4', text: 'How does your skin react to new products or weather changes?', options: [
    { label: 'Rarely reacts', w: {} },
    { label: 'Sometimes turns red or itchy', w: { sens: 2 } },
    { label: 'Often stings, burns or breaks out', w: { sens: 3 } } ] },
  { id: 'q5', text: 'Do you notice flaking, rough patches or dullness?', options: [
    { label: 'Often', w: { dry: 3 } },
    { label: 'Sometimes (seasonal)', w: { dry: 1.5 } },
    { label: 'Rarely', w: {} } ] },
  { id: 'q6', text: 'Do you get breakouts or blackheads?', options: [
    { label: 'Frequently', w: { oil: 2.5 } },
    { label: 'Occasionally', w: { oil: 1.2 } },
    { label: 'Almost never', w: {} } ] },
];

export function skinTypeFromAnswers(answers) {
  // answers: { q1: optionIndex, ... } – all questions required
  let dry = 0, oil = 0, sens = 0, n = 0;
  for (const qn of QUIZ) {
    const i = answers?.[qn.id];
    const opt = qn.options[i];
    if (!opt) return null;
    dry += opt.w.dry || 0; oil += opt.w.oil || 0; sens += opt.w.sens || 0; n++;
  }
  const d = dry / n, o = oil / n;
  const sensIdx = Math.min(1, sens / 3);
  let type;
  if (o - d > 0.7) type = 'oily';
  else if (d - o > 0.7) type = 'dry';
  else if (o > 0.6 && d > 0.6) type = 'combination';
  else type = 'normal';
  const sensitive = sensIdx >= 0.66;
  const cap = type[0].toUpperCase() + type.slice(1);
  return { type, sensitive, label: sensitive ? `${cap}-Sensitive` : cap, dryIdx: clamp(d / 3, 0, 1), oilIdx: clamp(o / 3, 0, 1), sensIdx };
}

export const CONCERNS = [
  'Acne', 'Dark spots', 'Pigmentation', 'Dullness', 'Dryness', 'Uneven texture', 'Redness', 'Open pores',
  'Fine lines', 'Dark circles', 'Barrier damage', 'Hair fall', 'Dandruff',
];
export const SEVERITIES = ['Mild', 'Moderate', 'Severe', 'Extreme'];
const SEV_W = { Mild: 1, Moderate: 2, Severe: 3, Extreme: 5 };

const lvl3 = (v, a, b, names) => (v < a ? names[0] : v < b ? names[1] : names[2]);

// Cosmetic estimate from questionnaire + simple image statistics (all inputs normalised 0..1).
// This is NOT a medical diagnosis.
export function analyse({ type, quiz, metrics, concerns }) {
  const shine = clamp(metrics.shine, 0, 1), tex = clamp(metrics.texture, 0, 1), red = clamp(metrics.redness, 0, 1);
  const oilIdx = 0.6 * (quiz?.oilIdx ?? 0.4) + 0.4 * Math.min(1, shine * 3);
  const dryIdx = 0.6 * (quiz?.dryIdx ?? 0.3) + 0.4 * tex;
  const hydrationGood = 1 - dryIdx;
  const sensIdx = 0.6 * (quiz?.sensIdx ?? 0.3) + 0.4 * Math.min(1, red * 2);

  const hydration = lvl3(hydrationGood, 0.5, 0.72, ['Low', 'Moderate', 'Good']);
  const oil = lvl3(oilIdx, 0.3, 0.6, ['Low', 'Balanced', 'High']);
  const texture = lvl3(tex, 0.33, 0.62, ['Smooth', 'Slightly uneven', 'Uneven']);
  const sensitivity = lvl3(sensIdx, 0.35, 0.62, ['Low', 'Moderate', 'High']);

  const concernPenalty = Math.min(20, concerns.reduce((s, c) => s + (SEV_W[c.severity] || 1), 0) * 1.5);
  let score = 100 - 18 * dryIdx - 12 * Math.abs(oilIdx - 0.45) * 2 - 20 * tex - 15 * sensIdx - concernPenalty;
  score = Math.round(clamp(score, 35, 96));
  const band = score >= 85 ? 'Excellent' : score >= 70 ? 'Good' : score >= 55 ? 'Fair' : 'Needs care';

  const focus = [];
  if (hydration !== 'Good') focus.push('Hydration');
  if (texture !== 'Smooth') focus.push('Texture');
  if (sensitivity !== 'Low') focus.push('Barrier Repair');
  if (oil === 'High') focus.push('Oil Control');
  const names = concerns.map((c) => c.name);
  if (names.some((n) => ['Dark spots', 'Pigmentation', 'Dullness'].includes(n))) focus.push('Even Skin Tone');
  if (names.includes('Acne')) focus.push('Clear Skin');
  if (names.includes('Fine lines')) focus.push('Anti-ageing');
  if (!focus.length) focus.push('Maintenance');

  const bits = [];
  if (hydration === 'Low') bits.push('mild dehydration'); else if (hydration === 'Moderate') bits.push('slight dryness');
  if (texture !== 'Smooth') bits.push(`${texture.toLowerCase()} texture`);
  if (sensitivity === 'High') bits.push('a sensitive skin barrier'); else if (sensitivity === 'Moderate') bits.push('some sensitivity');
  if (oil === 'High') bits.push('excess oil');
  const summary = bits.length ? cap1(joinList(bits)) + '.' : 'Skin looks balanced with no major issues.';

  return {
    score, band, hydration, oil, texture, sensitivity, summary,
    overall: `${type.label} Skin`, focus: focus.slice(0, 4),
    extreme: concerns.some((c) => c.severity === 'Extreme'),
  };
}
const cap1 = (s) => s[0].toUpperCase() + s.slice(1);
const joinList = (a) => (a.length < 2 ? a[0] : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));

export function validateConcerns(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const c of list.slice(0, 13)) {
    if (!CONCERNS.includes(c?.name) || !SEVERITIES.includes(c?.severity)) return null;
    if (!out.some((x) => x.name === c.name)) out.push({ name: c.name, severity: c.severity });
  }
  return out;
}
