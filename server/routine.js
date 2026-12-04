import { q } from './db.js';
import { jparse } from './util.js';

export const PACKAGES = {
  starter: { id: 'starter', name: 'Starter', price: 19900, weeks: 4, tagline: 'Core AM/PM routine', features: ['4-week routine', 'Cleanse · Moisturise · Protect', '2 matched products', 'Daily check-ins & streaks'], maxProducts: 2, steps: ['am-cleanse', 'am-moist', 'am-spf', 'pm-cleanse', 'pm-moist'] },
  glow: { id: 'glow', name: 'Glow', price: 49900, weeks: 8, tagline: 'Targets your top concerns', features: ['8-week routine', 'Adds a targeted serum + night treatment', '4 matched products', 'Daily check-ins & streaks'], maxProducts: 4, steps: ['am-cleanse', 'am-serum', 'am-moist', 'am-spf', 'pm-cleanse', 'pm-treat', 'pm-moist'], popular: true },
  complete: { id: 'complete', name: 'Complete', price: 99900, weeks: 12, tagline: 'Full routine + weekly treatment', features: ['12-week routine', 'Weekly mask/exfoliation step', '6 matched products', 'Re-analysis comparison report'], maxProducts: 6, steps: ['am-cleanse', 'am-serum', 'am-moist', 'am-spf', 'pm-cleanse', 'pm-treat', 'pm-moist', 'wk-mask'] },
};

const CONCERN_TAG = {
  'Acne': 'acne', 'Dark spots': 'pigmentation', 'Pigmentation': 'pigmentation', 'Dullness': 'tone', 'Dryness': 'hydration',
  'Uneven texture': 'texture', 'Redness': 'redness', 'Open pores': 'pores', 'Fine lines': 'aging', 'Dark circles': 'tone',
  'Barrier damage': 'barrier', 'Hair fall': 'hair', 'Dandruff': 'hair',
};
const STEP_DEF = {
  'am-cleanse': { when: 'AM', title: 'Cleanse', cat: 'cleanser', how: 'Massage a coin-sized amount on damp skin for 30 seconds, rinse with lukewarm water.' },
  'am-serum': { when: 'AM', title: 'Treat – serum', cat: 'serum', how: 'Apply 2–3 drops on clean skin, pat gently until absorbed.' },
  'am-moist': { when: 'AM', title: 'Moisturise', cat: 'moisturizer', how: 'Apply a pea-sized amount on face and neck.' },
  'am-spf': { when: 'AM', title: 'Protect – sunscreen', cat: 'sunscreen', how: 'Two finger-lengths, 15 minutes before sun exposure. Reapply every 2–3 hours outdoors.' },
  'pm-cleanse': { when: 'PM', title: 'Cleanse', cat: 'cleanser', how: 'Remove sunscreen/makeup, then cleanse for 30 seconds and rinse.' },
  'pm-treat': { when: 'PM', title: 'Treat – night', cat: 'treatment', how: 'Start 2 nights a week, build up slowly. Skip if skin feels irritated.' },
  'pm-moist': { when: 'PM', title: 'Moisturise', cat: 'moisturizer', how: 'Apply on face and neck to lock in the treatment.' },
  'wk-mask': { when: 'WEEKLY', title: 'Weekly mask / exfoliate', cat: 'mask', how: 'Once a week (Sunday): leave on 10 minutes, rinse. Do not combine with other strong actives that night.' },
};

function scoreProduct(p, tags) {
  const pt = new Set((jparse(p.tags, []) || []).map((t) => t.toLowerCase()));
  let s = 0;
  for (const t of tags.skin) if (pt.has(t)) s += 3;
  if (tags.sensitive && pt.has('sensitive')) s += 3;
  if (tags.sensitive && pt.has('strong')) s -= 6;
  for (const t of tags.concerns) if (pt.has(t)) s += 4;
  return s;
}

export function buildRoutine({ skinType, sensitive, concerns, packageId }) {
  const pkg = PACKAGES[packageId];
  const tags = { skin: [skinType], sensitive, concerns: [...new Set(concerns.map((c) => CONCERN_TAG[c.name]).filter(Boolean))] };
  const all = q.all('SELECT * FROM products WHERE stock>0');
  const used = new Set();
  const steps = [];
  for (const id of pkg.steps) {
    const def = STEP_DEF[id];
    const ranked = all.filter((p) => p.category === def.cat && !used.has(p.id)).map((p) => ({ p, s: scoreProduct(p, tags) })).sort((a, b) => b.s - a.s || a.p.price - b.p.price);
    const pick = ranked[0]?.p;
    const canAdd = pick && used.size < pkg.maxProducts;
    if (canAdd) used.add(pick.id);
    steps.push({ id, when: def.when, title: def.title, how: def.how, productId: canAdd ? pick.id : null });
  }
  return { steps, weeks: pkg.weeks, productIds: [...used] };
}
