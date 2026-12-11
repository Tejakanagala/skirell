// TEST DATA ONLY. These records exist so the module can be developed and demonstrated locally.
// Every row is review_status='test_data' and is labelled "Sample data – not verified" in the UI.
// NO safety evidence and NO assessment rules are seeded: real evidence must be imported/reviewed (see docs/INGREDIENT_CHECK.md).
import { q, tx } from '../db.js';
import { normalizeName } from './normalize.js';

// [INCI name, category, functions[], description, aliases[]]
const DATA = [
  ['Aqua', 'solvent', ['solvent'], 'Water used as the base of most formulas.', ['Water', 'Eau']],
  ['Glycerin', 'humectant', ['humectant', 'skin_conditioning'], 'A humectant that helps skin hold water.', ['Glycerine']],
  ['Sodium Hyaluronate', 'humectant', ['humectant'], 'The salt form of hyaluronic acid, used to help skin hold water.', ['Hyaluronic Acid Sodium Salt', 'Hyaluronic Acid']],
  ['Panthenol', 'humectant', ['humectant', 'skin_conditioning'], 'Provitamin B5 used as a moisturising, conditioning ingredient.', ['Vitamin B5', 'Provitamin B5']],
  ['Niacinamide', 'active', ['skin_conditioning'], 'Vitamin B3 used as a skin-conditioning ingredient.', ['Vitamin B3', 'Nicotinamide']],
  ['Squalane', 'emollient', ['emollient', 'skin_conditioning'], 'A lightweight emollient that softens skin.', []],
  ['Dimethicone', 'emollient', ['emollient', 'occlusive'], 'A silicone used to make products glide and leave skin feeling smooth.', []],
  ['Petrolatum', 'occlusive', ['occlusive', 'emollient'], 'An occlusive that forms a barrier layer on the skin surface.', ['Petroleum Jelly', 'Paraffinum Liquidum']],
  ['Ceramide NP', 'lipid', ['skin_conditioning', 'emollient'], 'A skin-identical lipid used in moisturisers.', ['Ceramide 3']],
  ['Ceramide AP', 'lipid', ['skin_conditioning', 'emollient'], 'A skin-identical lipid used in moisturisers.', ['Ceramide 6 II']],
  ['Cetearyl Alcohol', 'emollient', ['emollient', 'thickener', 'emulsifier'], 'A fatty alcohol used to thicken and soften creams. Not the same as drying alcohols.', []],
  ['Cetyl Alcohol', 'emollient', ['emollient', 'thickener'], 'A fatty alcohol used to thicken and soften creams.', []],
  ['Stearic Acid', 'emollient', ['emollient', 'emulsifier'], 'A fatty acid used to thicken and stabilise creams.', []],
  ['Shea Butter', 'oil', ['emollient'], 'A plant butter used as an emollient.', ['Butyrospermum Parkii Butter']],
  ['Caprylic/Capric Triglyceride', 'emollient', ['emollient', 'solvent'], 'A light plant-derived emollient.', ['Coconut Oil Triglycerides']],
  ['Tocopherol', 'antioxidant', ['antioxidant'], 'Vitamin E, used as an antioxidant in formulas.', ['Vitamin E']],
  ['Ascorbic Acid', 'antioxidant', ['antioxidant'], 'Vitamin C, an antioxidant ingredient.', ['Vitamin C', 'L-Ascorbic Acid']],
  ['Retinol', 'active', ['skin_conditioning'], 'A vitamin A derivative used in anti-ageing products.', ['Vitamin A']],
  ['Salicylic Acid', 'active', ['exfoliant'], 'A beta-hydroxy acid used as an exfoliant.', ['BHA']],
  ['Glycolic Acid', 'active', ['exfoliant'], 'An alpha-hydroxy acid used as an exfoliant.', ['AHA']],
  ['Lactic Acid', 'active', ['exfoliant', 'humectant'], 'An alpha-hydroxy acid used as an exfoliant and humectant.', []],
  ['Zinc Oxide', 'uv_filter', ['uv_filter'], 'A mineral UV filter used in sunscreens.', ['CI 77947']],
  ['Titanium Dioxide', 'uv_filter', ['uv_filter', 'colorant'], 'A mineral UV filter and white pigment.', ['CI 77891']],
  ['Phenoxyethanol', 'preservative', ['preservative'], 'A preservative that prevents microbial growth in products.', []],
  ['Ethylhexylglycerin', 'preservative', ['preservative', 'skin_conditioning'], 'A skin-conditioning agent often used to support preservation.', []],
  ['Sodium Benzoate', 'preservative', ['preservative'], 'A preservative used in water-based products.', []],
  ['Potassium Sorbate', 'preservative', ['preservative'], 'A preservative used in water-based products.', []],
  ['Methylparaben', 'preservative', ['preservative'], 'A preservative from the paraben family.', []],
  ['Propylparaben', 'preservative', ['preservative'], 'A preservative from the paraben family.', []],
  ['Parfum', 'fragrance', ['fragrance'], 'The INCI term for a fragrance blend. Individual fragrance components may not be listed.', ['Fragrance', 'Perfume', 'Aroma']],
  ['Limonene', 'fragrance', ['fragrance'], 'A fragrance component found in citrus oils.', ['d-Limonene']],
  ['Linalool', 'fragrance', ['fragrance'], 'A fragrance component found in many plant oils.', []],
  ['Citronellol', 'fragrance', ['fragrance'], 'A fragrance component.', []],
  ['Geraniol', 'fragrance', ['fragrance'], 'A fragrance component.', []],
  ['Lavandula Angustifolia Oil', 'fragrance', ['fragrance'], 'Lavender essential oil, used for fragrance.', ['Lavender Oil']],
  ['Sodium Lauryl Sulfate', 'surfactant', ['surfactant'], 'A cleansing surfactant.', ['SLS']],
  ['Sodium Laureth Sulfate', 'surfactant', ['surfactant'], 'A cleansing surfactant.', ['SLES']],
  ['Cocamidopropyl Betaine', 'surfactant', ['surfactant'], 'A mild cleansing surfactant.', []],
  ['Citric Acid', 'ph_adjuster', ['ph_adjuster', 'chelating'], 'Used to adjust the pH of a product.', []],
  ['Sodium Hydroxide', 'ph_adjuster', ['ph_adjuster'], 'Used in small amounts to adjust pH.', []],
  ['Xanthan Gum', 'thickener', ['thickener'], 'A natural-origin thickener.', []],
  ['Carbomer', 'thickener', ['thickener'], 'A polymer used to thicken gels and creams.', []],
  ['Disodium EDTA', 'chelating', ['chelating'], 'Helps keep formulas stable.', ['EDTA']],
  ['Alcohol Denat.', 'solvent', ['solvent'], 'Denatured ethanol used as a solvent.', ['SD Alcohol', 'Ethanol']],
  ['Centella Asiatica Extract', 'botanical', ['skin_conditioning'], 'A plant extract used as a skin-conditioning ingredient.', ['Cica', 'Gotu Kola Extract']],
  ['Allantoin', 'skin_conditioning', ['skin_conditioning'], 'A skin-conditioning ingredient.', []],
  ['Zinc Pyrithione', 'active', ['preservative'], 'An anti-dandruff ingredient used in hair products.', []],
  ['Caffeine', 'active', ['skin_conditioning'], 'Used as a skin- and scalp-conditioning ingredient.', []],
];

export function seedIngredientTestData() {
  if (q.get('SELECT COUNT(*) c FROM ic_ingredients').c) return 0;
  const now = Date.now();
  tx(() => {
    for (const [name, cat, fns, desc, aliases] of DATA) {
      const info = q.run("INSERT INTO ic_ingredients(inci_name,normalized_name,ingredient_category,cosmetic_function,description,review_status,created_at,updated_at) VALUES(?,?,?,?,?,'test_data',?,?)", name, normalizeName(name), cat, JSON.stringify(fns), desc, now, now);
      for (const a of aliases) q.run('INSERT OR IGNORE INTO ic_ingredient_aliases(ingredient_id,alias,normalized_alias) VALUES(?,?,?)', Number(info.lastInsertRowid), a, normalizeName(a));
    }
  });
  return DATA.length;
}
