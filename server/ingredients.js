// Small rule-based ingredient knowledge base. Educational guidance only – not medical advice.
const I = (name, flags, note, aliases = []) => ({ name, flags, note, aliases });
export const KB = [
  I('fragrance', ['fragrance', 'sensitizer'], 'Fragrance/parfum is a common irritant for sensitive or reactive skin.', ['parfum', 'perfume', 'aroma']),
  I('alcohol denat', ['drying_alcohol'], 'Denatured alcohol can dry out and irritate skin, especially dry/sensitive types.', ['alcohol denat.', 'sd alcohol', 'isopropyl alcohol', 'ethanol']),
  I('limonene', ['fragrance', 'sensitizer'], 'Fragrance allergen that can irritate sensitive skin.', ['linalool', 'citronellol', 'geraniol']),
  I('essential oil', ['sensitizer'], 'Essential oils can trigger irritation in sensitive skin.', ['lavender oil', 'tea tree oil', 'peppermint oil', 'citrus oil', 'eucalyptus oil', 'lavandula angustifolia oil', 'melaleuca alternifolia leaf oil']),
  I('sodium lauryl sulfate', ['harsh_surfactant'], 'Strong cleansing agent that can strip the skin barrier.', ['sls', 'sodium laureth sulfate', 'sles']),
  I('salicylic acid', ['active_strong', 'pregnancy_caution', 'acne_help'], 'BHA that unclogs pores – great for acne/oil, but can dry or sting; start slowly.', ['bha']),
  I('glycolic acid', ['active_strong', 'exfoliant', 'pregnancy_caution'], 'AHA exfoliant for texture/tone; can irritate sensitive skin and raise sun sensitivity.', ['aha']),
  I('lactic acid', ['exfoliant', 'humectant'], 'Gentler AHA that also hydrates; suitable for many sensitive skins at low strength.'),
  I('retinol', ['active_strong', 'pregnancy_caution', 'antiageing'], 'Vitamin A that helps texture, lines and marks; use at night with sunscreen. Avoid in pregnancy.', ['retinal', 'retinaldehyde', 'adapalene', 'tretinoin']),
  I('niacinamide', ['soothing', 'oil_control', 'tone_help'], 'Helps oil balance, barrier and uneven tone; well tolerated by most skin.', ['vitamin b3']),
  I('hyaluronic acid', ['humectant'], 'Humectant that draws water into skin; ideal for dehydration.', ['sodium hyaluronate']),
  I('glycerin', ['humectant'], 'Reliable, gentle humectant.', ['glycerine']),
  I('ceramide', ['barrier'], 'Barrier-identical lipids that restore and protect.', ['ceramide np', 'ceramide ap', 'ceramide eop']),
  I('panthenol', ['barrier', 'soothing'], 'Provitamin B5 that soothes and supports the barrier.', ['vitamin b5']),
  I('squalane', ['barrier', 'emollient'], 'Lightweight emollient that mimics skin oils; rarely clogs pores.'),
  I('centella asiatica', ['soothing'], 'Calming botanical, good for redness and sensitivity.', ['cica', 'madecassoside', 'asiaticoside']),
  I('allantoin', ['soothing'], 'Soothing ingredient that supports healing.'),
  I('vitamin c', ['antioxidant', 'tone_help'], 'Antioxidant that brightens and evens tone; high strengths may sting.', ['ascorbic acid', 'l-ascorbic acid', 'ascorbyl glucoside', 'sodium ascorbyl phosphate']),
  I('benzoyl peroxide', ['active_strong', 'acne_help'], 'Effective acne treatment but quite drying; avoid on dry/sensitive skin or use short-contact.'),
  I('zinc oxide', ['sunscreen', 'soothing'], 'Mineral UV filter that is gentle on sensitive skin.'),
  I('titanium dioxide', ['sunscreen'], 'Mineral UV filter, well tolerated.'),
  I('avobenzone', ['sunscreen'], 'Broad-spectrum chemical UV filter.'),
  I('coconut oil', ['comedogenic'], 'Can clog pores on acne-prone or oily skin.', ['cocos nucifera oil']),
  I('isopropyl myristate', ['comedogenic'], 'Heavy emollient that can be comedogenic for breakout-prone skin.', ['isopropyl palmitate']),
  I('mineral oil', ['occlusive'], 'Occlusive that locks in moisture; generally non-irritating.', ['petrolatum', 'paraffinum liquidum']),
  I('dimethicone', ['occlusive'], 'Silicone that smooths and protects; non-irritating for most.'),
  I('phenoxyethanol', ['preservative'], 'Common preservative, safe at normal use levels.'),
  I('methylisothiazolinone', ['sensitizer'], 'Preservative with a notable allergy rate – best avoided if sensitive.', ['methylchloroisothiazolinone', 'mit']),
  I('formaldehyde', ['sensitizer'], 'Formaldehyde releasers can cause allergic reactions.', ['dmdm hydantoin', 'quaternium-15', 'imidazolidinyl urea']),
  I('paraben', ['preservative'], 'Preservatives considered safe at regulated levels; some people prefer to avoid them.', ['methylparaben', 'propylparaben', 'butylparaben']),
];

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 .-]/g, ' ').replace(/\s+/g, ' ').trim();

export function parseList(text) {
  return String(text || '').split(/[,;\n•]+/).map(norm).filter((s) => s && s.length < 80).slice(0, 120);
}

export function evaluate(text, profile, concerns = []) {
  const items = parseList(text);
  const found = [];
  for (const item of items) {
    const hit = KB.find((k) => item.includes(k.name) || k.aliases.some((a) => item === a || item.includes(a)));
    if (hit && !found.some((f) => f.kb.name === hit.name)) found.push({ item, kb: hit });
  }
  const has = (flag) => found.filter((f) => f.kb.flags.includes(flag));
  const type = profile?.skin_type, sensitive = !!profile?.sensitive;
  const names = concerns.map((c) => c.name);
  const flags = [];
  const add = (level, title, detail) => flags.push({ level, title, detail });

  for (const f of has('fragrance')) add(sensitive ? 'avoid' : 'caution', `Contains ${f.kb.name}`, f.kb.note);
  for (const f of has('drying_alcohol')) add(sensitive || type === 'dry' ? 'avoid' : 'caution', `Contains ${f.kb.name}`, f.kb.note);
  for (const f of has('sensitizer').filter((x) => !x.kb.flags.includes('fragrance'))) add(sensitive ? 'avoid' : 'caution', `Contains ${f.kb.name}`, f.kb.note);
  for (const f of has('harsh_surfactant')) add(sensitive || type === 'dry' ? 'avoid' : 'caution', `Contains ${f.kb.name}`, f.kb.note);
  for (const f of has('active_strong')) add(sensitive ? 'caution' : 'info', `Strong active: ${f.kb.name}`, f.kb.note);
  for (const f of has('pregnancy_caution')) add('info', `${cap(f.kb.name)} – check if pregnant/nursing`, 'Ask your doctor before using this if you are pregnant, planning pregnancy or breastfeeding.');
  if (type === 'oily' || type === 'combination' || names.includes('Acne'))
    for (const f of has('comedogenic')) add('caution', `Potentially pore-clogging: ${f.kb.name}`, f.kb.note);
  for (const f of has('acne_help')) if (names.includes('Acne') && !(sensitive && f.kb.name === 'benzoyl peroxide')) add('good', `Helps acne: ${f.kb.name}`, f.kb.note);
  for (const f of has('humectant')) if (type === 'dry' || names.includes('Dryness')) add('good', `Hydrating: ${f.kb.name}`, f.kb.note);
  for (const f of has('barrier')) add('good', `Barrier support: ${f.kb.name}`, f.kb.note);
  for (const f of has('soothing')) if (sensitive || names.includes('Redness')) add('good', `Soothing: ${f.kb.name}`, f.kb.note);
  for (const f of has('oil_control')) if (type === 'oily' || type === 'combination') add('good', `Oil balance: ${f.kb.name}`, f.kb.note);
  for (const f of has('tone_help')) if (names.some((n) => ['Dark spots', 'Pigmentation', 'Dullness'].includes(n))) add('good', `Tone support: ${f.kb.name}`, f.kb.note);
  if (type === 'dry' && has('benzoyl peroxide').length) add('avoid', 'Benzoyl peroxide on dry skin', 'Likely too drying for your skin type.');

  const avoid = flags.filter((f) => f.level === 'avoid').length, caution = flags.filter((f) => f.level === 'caution').length;
  const verdict = avoid ? 'not_recommended' : caution ? 'caution' : 'good';
  const dedup = [];
  for (const f of flags) if (!dedup.some((d) => d.title === f.title)) dedup.push(f);
  return { verdict, parsed: items.length, recognised: found.length, flags: dedup, unknown: Math.max(0, items.length - found.length) };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
