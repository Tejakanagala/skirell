// SAMPLE catalogue so the app is usable on first run. Replace with your real partners/products
// (see docs/OPERATIONS.md). All names below are fictional.
import { q, tx } from './db.js';

// name, pin, city, area, address, description, fee(paise), lat, lng, hue, categories, paidUntil, review ratings
const SAMPLE_CLINICS = [
  ['Aura Skin & Hair Clinic', '500081', 'Hyderabad', 'Madhapur', 'Plot 12, Madhapur Main Rd, Madhapur', 'Dermatologist-led clinic for acne, pigmentation, hair fall and laser treatments.', 60000, 17.4484, 78.3908, 270, ['Dermatology', 'Acne Care', 'Hair & Scalp', 'Pigmentation'], '2030-12-31', [5, 4, 5, 4]],
  ['Hitech City Skin Care', '500081', 'Hyderabad', 'Hitech City', 'Cyber Towers Rd, Hitech City', 'Quick-access skin clinic for working professionals: acne, peels and aesthetic top-ups.', 55000, 17.4435, 78.3772, 300, ['Dermatology', 'Acne Care', 'Aesthetic Treatments'], '2030-12-31', [5, 5, 5, 5, 4]],
  ['Kondapur Derma Studio', '500084', 'Hyderabad', 'Kondapur', 'Botanical Garden Rd, Kondapur', 'Family dermatology with a focus on pigmentation and melasma care.', 45000, 17.4600, 78.3640, 200, ['Dermatology', 'Pigmentation'], '2024-06-30', [5, 4, 4, 4]],
  ['Jubilee Hills Aesthetic Lounge', '500033', 'Hyderabad', 'Jubilee Hills', 'Road No. 36, Jubilee Hills', 'Boutique aesthetic clinic: skin boosters, laser and anti-ageing programmes.', 90000, 17.4325, 78.4071, 330, ['Aesthetic Treatments', 'Pigmentation'], null, [5, 5, 5, 4, 5]],
  ['Clear Skin Centre', '500032', 'Hyderabad', 'Gachibowli', 'Gachibowli Circle, Gachibowli', 'Acne scar, peels and hair restoration consultations.', 50000, 17.4401, 78.3489, 20, ['Dermatology', 'Acne Care'], '2030-12-31', []],
  ['Glow Dermatology Studio', '500034', 'Hyderabad', 'Banjara Hills', 'Road No. 12, Banjara Hills', 'Medical and cosmetic dermatology with a focus on sensitive skin.', 80000, 17.4126, 78.4482, 300, ['Dermatology', 'Pigmentation', 'Aesthetic Treatments'], '2030-12-31', [5, 5, 5, 5, 4, 5]],
  ['DermaCare Indiranagar', '560038', 'Bengaluru', 'Indiranagar', '100 Feet Rd, Indiranagar', 'Skin, hair and aesthetic dermatology under one roof.', 70000, 12.9719, 77.6412, 150, ['Dermatology', 'Hair & Scalp', 'Aesthetic Treatments'], null, [4, 5, 4]],
  ['Radiance Skin Clinic', '560034', 'Bengaluru', 'Koramangala', '5th Block, Koramangala', 'Pigmentation, melasma and anti-ageing programmes.', 65000, 12.9352, 77.6245, 190, ['Pigmentation', 'Aesthetic Treatments'], null, [5, 4]],
  ['Lumière Aesthetic Clinic', '400050', 'Mumbai', 'Bandra West', 'Hill Road, Bandra West', 'Advanced aesthetic and dermatology treatments.', 90000, 19.0596, 72.8295, 330, ['Aesthetic Treatments', 'Dermatology'], null, [5, 5, 4]],
  ['SkinFirst Dermatology', '400001', 'Mumbai', 'Fort', 'Fort, near CST', 'General dermatology and paediatric skin care.', 55000, 18.9402, 72.8347, 80, ['Dermatology', 'Acne Care'], null, [4, 4, 5]],
  ['Nova Skin Institute', '110017', 'New Delhi', 'Malviya Nagar', 'Malviya Nagar Market', 'Acne, hair and laser hair removal.', 75000, 28.5355, 77.2100, 200, ['Acne Care', 'Hair & Scalp', 'Aesthetic Treatments'], null, [4, 5]],
  ['Pure Derm Clinic', '110001', 'New Delhi', 'Connaught Place', 'Connaught Place, Block A', 'Evidence-based dermatology for all ages.', 80000, 28.6315, 77.2167, 40, ['Dermatology'], null, [5, 5, 4, 4]],
  ['Chennai Skin & Cosmetology', '600034', 'Chennai', 'Nungambakkam', 'Nungambakkam High Rd', 'Skin, hair and cosmetology consultations.', 60000, 13.0604, 80.2496, 110, ['Dermatology', 'Hair & Scalp'], null, [4, 4]],
  ['Pune Derma Wellness', '411001', 'Pune', 'Camp', 'Camp, MG Road', 'Dermatology and trichology services.', 55000, 18.5167, 73.8808, 20, ['Dermatology', 'Hair & Scalp'], null, [5]],
  ['Kolkata Skin Care Hub', '700019', 'Kolkata', 'Ballygunge', 'Ballygunge Circular Rd', 'Dermatology and aesthetic procedures.', 50000, 22.5322, 88.3639, 60, ['Dermatology', 'Aesthetic Treatments'], null, [4, 5, 4]],
];
const CAT_SERVICES = {
  Dermatology: ['Skin consultation', 'Eczema & rash care', 'Mole check'], 'Acne Care': ['Acne treatment', 'Chemical peels', 'Acne scar care'],
  Pigmentation: ['Melasma care', 'Dark spot treatment'], 'Hair & Scalp': ['Hair fall consultation', 'Scalp treatments'], 'Aesthetic Treatments': ['Laser treatments', 'Skin boosters', 'Anti-ageing'],
};
const DOC_POOL = [['Dr. Meena Rao', 'Dermatologist', 12], ['Dr. Karan Shah', 'Dermatologist & Trichologist', 9], ['Dr. Fatima Ali', 'Cosmetic Dermatologist', 14], ['Dr. Vikram Nair', 'Dermatologist', 8], ['Dr. Pooja Menon', 'Dermatologist', 11], ['Dr. Sanjay Gupta', 'Aesthetic Physician', 10]];
const REVIEW_TEXT = ['Doctor listened carefully and explained the plan clearly.', 'Clean clinic, short waiting time.', 'My skin improved noticeably after the course.', 'Helpful staff and easy booking.', 'Good consultation, fair fee.', 'Explained every step and did not push extra treatments.'];
const REVIEW_AUTHOR = ['Anita R.', 'Suresh K.', 'Divya M.', 'Imran S.', 'Priya N.', 'Rahul V.', 'Sneha P.'];
const PIN_EXTRA = [['500072', 'Kukatpally', 'Hyderabad', 17.4948, 78.3996], ['560001', 'MG Road', 'Bengaluru', 12.9756, 77.6068], ['110016', 'Hauz Khas', 'New Delhi', 28.5494, 77.2001]];

// Idempotent: inserts missing sample clinics and fills the finder columns/doctors/reviews of sample clinics created by older versions.
export function ensureSampleClinics() {
  tx(() => {
    SAMPLE_CLINICS.forEach((c, i) => {
      const [name, pin, city, area, address, description, fee, lat, lng, hue, cats, paidUntil, ratings] = c;
      const services = [...new Set(cats.flatMap((k) => CAT_SERVICES[k]))];
      let row = q.get('SELECT id, categories FROM clinics WHERE name=?', name);
      if (!row) {
        const info = q.run('INSERT INTO clinics(name,pin,city,address,description,fee,lat,lng,phone,hours,hue,area,categories,services,placement_until,is_sample) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)', name, pin, city, address, description, fee, lat, lng, '+91 90000 0' + String(1000 + i), 'Mon–Sat 10:00–18:00', hue, area, JSON.stringify(cats), JSON.stringify(services), paidUntil);
        row = { id: Number(info.lastInsertRowid) };
      } else if (row.categories == null) {
        q.run('UPDATE clinics SET area=?, categories=?, services=?, placement_until=?, is_sample=1 WHERE id=?', area, JSON.stringify(cats), JSON.stringify(services), paidUntil, row.id);
      }
      if (!q.get('SELECT 1 x FROM clinic_doctors WHERE clinic_id=?', row.id)) {
        for (const k of [i % DOC_POOL.length, (i + 2) % DOC_POOL.length]) { const d = DOC_POOL[k]; q.run('INSERT INTO clinic_doctors(clinic_id,name,speciality,experience,bio) VALUES(?,?,?,?,?)', row.id, d[0] + ' (sample)', d[1], d[2], `${d[1]} at ${name}.`); }
      }
      if (ratings.length && !q.get('SELECT 1 x FROM clinic_reviews WHERE clinic_id=?', row.id)) {
        ratings.forEach((rt, j) => q.run('INSERT INTO clinic_reviews(clinic_id,author,rating,body,created_at) VALUES(?,?,?,?,?)', row.id, REVIEW_AUTHOR[(i + j) % REVIEW_AUTHOR.length] + ' (sample)', rt, REVIEW_TEXT[(i + j) % REVIEW_TEXT.length], Date.now() - (j + 1) * 9 * 86400e3));
      }
      q.run('INSERT OR IGNORE INTO pin_areas(pin,area,city,lat,lng) VALUES(?,?,?,?,?)', pin, area, city, lat, lng);
    });
    for (const p of PIN_EXTRA) q.run('INSERT OR IGNORE INTO pin_areas(pin,area,city,lat,lng) VALUES(?,?,?,?,?)', ...p);
  });
}

const doctors = [
  ['Dr. Anjali Rao (sample)', 'Dermatologist', 12, 50000, 'Acne, pigmentation and sensitive-skin care.', 'English, Hindi, Telugu', 4.8],
  ['Dr. Rohit Mehta (sample)', 'Dermatologist & Trichologist', 9, 45000, 'Hair fall, dandruff and scalp conditions.', 'English, Hindi, Gujarati', 4.7],
  ['Dr. Kavya Iyer (sample)', 'Cosmetic Dermatologist', 15, 70000, 'Anti-ageing, scars and procedures planning.', 'English, Tamil, Kannada', 4.9],
  ['Dr. Sana Khan (sample)', 'Dermatologist', 7, 40000, 'Eczema, rosacea and barrier repair.', 'English, Hindi, Urdu', 4.6],
  ['Dr. Arjun Das (sample)', 'Dermatologist', 11, 50000, 'Acne scars, melasma and general dermatology.', 'English, Bengali, Hindi', 4.7],
];
const pmuServices = [
  ['Eyebrow microblading', 'Hair-stroke semi-permanent brows. Includes patch test consult.', 800000, 150],
  ['Powder / ombré brows', 'Soft shaded brow finish.', 900000, 150],
  ['Lip blush', 'Semi-permanent natural lip tint.', 700000, 120],
  ['Eyeliner enhancement', 'Lash-line definition.', 500000, 90],
];
const artists = [
  ['Meera Kapoor (sample)', 'Ink & Arch Studio', 'Jubilee Hills, Hyderabad', '500033', 4.9, 'Certified PMU artist, 8 years experience.', [1, 2, 3], 17.4325, 78.4071, 8],
  ['Tara Nair (sample)', 'Brow Theory', 'Madhapur, Hyderabad', '500081', 4.7, 'Specialises in natural lip blush.', [3, 4], 17.4486, 78.3911, 5],
  ['Isha Verma (sample)', 'Pigment Lab', 'Indiranagar, Bengaluru', '560038', 4.8, 'Brow specialist with a clean, natural style.', [1, 2], 12.9784, 77.6408, 7],
  ['Nisha Rao (sample)', 'Arc & Line Studio', 'Bandra, Mumbai', '400050', 4.9, 'Microblading and ombré expert.', [1, 2, 3, 4], 19.0607, 72.8362, 10],
  ['Pooja Sethi (sample)', 'Studio Sethi', 'Saket, New Delhi', '110017', 4.6, 'Lip and eyeliner enhancement.', [3, 4], 28.5245, 77.2066, 6],
  ['Divya Menon (sample)', 'The Brow Room', 'T. Nagar, Chennai', '600017', 4.8, 'Brow and lip PMU.', [1, 2, 3], 13.0418, 80.2341, 6],
];
const brands = [['Luma Labs', 'Barrier-first skincare', 1, 275], ['Veda Naturals', 'Gentle botanical care', 1, 140], ['DermaPure', 'Clinical-grade basics', 0, 200], ['SunSafe', 'Everyday sun protection', 0, 40]];

// [sku, brand, name, category, price, mrp, stock, ingredients, desc, tags, hue, size]
const products = [
  ['LL-CLN-01', 'Luma Labs', 'Barrier Gentle Cleanser', 'cleanser', 34900, 42900, 40, 'Water, Glycerin, Cocamidopropyl Betaine, Panthenol, Ceramide NP, Allantoin, Phenoxyethanol', 'Low-foam cleanser that cleans without stripping.', ['dry', 'normal', 'sensitive', 'barrier', 'hydration', 'redness'], 275, '150 ml'],
  ['DP-CLN-02', 'DermaPure', 'Oil Control Gel Cleanser', 'cleanser', 29900, 34900, 55, 'Water, Glycerin, Sodium Cocoyl Isethionate, Salicylic Acid, Niacinamide, Zinc PCA, Phenoxyethanol', 'Salicylic acid gel cleanser for oily, breakout-prone skin.', ['oily', 'combination', 'acne', 'pores'], 200, '150 ml'],
  ['VN-CLN-03', 'Veda Naturals', 'Soothing Cica Cleanser', 'cleanser', 31900, 36900, 30, 'Water, Glycerin, Coco-Glucoside, Centella Asiatica Extract, Madecassoside, Panthenol, Phenoxyethanol', 'Calming cleanser for reactive skin.', ['sensitive', 'redness', 'barrier', 'normal', 'combination'], 140, '120 ml'],
  ['LL-SRM-04', 'Luma Labs', 'Hydra Boost Serum', 'serum', 69900, 84900, 35, 'Water, Glycerin, Sodium Hyaluronate, Panthenol, Betaine, Allantoin, Phenoxyethanol', 'Multi-weight hyaluronic acid serum for lasting hydration.', ['dry', 'normal', 'combination', 'sensitive', 'hydration', 'barrier'], 275, '30 ml'],
  ['DP-SRM-05', 'DermaPure', 'Niacinamide 10% Serum', 'serum', 59900, 69900, 50, 'Water, Niacinamide, Zinc PCA, Glycerin, Panthenol, Phenoxyethanol', 'Balances oil, refines pores and evens tone.', ['oily', 'combination', 'normal', 'acne', 'pores', 'tone', 'texture', 'pigmentation'], 200, '30 ml'],
  ['LL-SRM-06', 'Luma Labs', 'Bright Tone Vitamin C Serum', 'serum', 79900, 94900, 20, 'Water, Ascorbyl Glucoside, Glycerin, Ferulic Acid, Tocopherol, Phenoxyethanol', 'Gentle vitamin C derivative for dullness and dark spots.', ['normal', 'dry', 'combination', 'tone', 'pigmentation'], 40, '30 ml'],
  ['VN-MST-07', 'Veda Naturals', 'Ceramide Barrier Cream', 'moisturizer', 49900, 59900, 45, 'Water, Squalane, Glycerin, Ceramide NP, Ceramide AP, Panthenol, Centella Asiatica Extract, Phenoxyethanol', 'Rich barrier cream for dry and sensitive skin.', ['dry', 'sensitive', 'barrier', 'hydration', 'redness', 'normal'], 140, '50 g'],
  ['DP-MST-08', 'DermaPure', 'Oil-Free Gel Moisturiser', 'moisturizer', 39900, 46900, 60, 'Water, Glycerin, Niacinamide, Sodium Hyaluronate, Dimethicone, Phenoxyethanol', 'Weightless gel for oily and combination skin.', ['oily', 'combination', 'normal', 'pores', 'acne', 'hydration'], 200, '50 g'],
  ['LL-MST-09', 'Luma Labs', 'Daily Hydra Cream', 'moisturizer', 44900, 52900, 38, 'Water, Glycerin, Squalane, Sodium Hyaluronate, Panthenol, Allantoin, Phenoxyethanol', 'Balanced everyday cream with humectants and emollients.', ['normal', 'combination', 'dry', 'hydration', 'sensitive', 'texture'], 275, '50 g'],
  ['SS-SPF-10', 'SunSafe', 'Mineral Sunscreen SPF 50 PA++++', 'sunscreen', 54900, 64900, 70, 'Zinc Oxide, Titanium Dioxide, Squalane, Glycerin, Tocopherol, Phenoxyethanol', 'Gentle mineral sunscreen, no white cast tint.', ['sensitive', 'dry', 'normal', 'redness', 'barrier', 'pigmentation', 'tone', 'aging'], 40, '50 g'],
  ['SS-SPF-11', 'SunSafe', 'Matte Gel Sunscreen SPF 50', 'sunscreen', 49900, 57900, 80, 'Water, Avobenzone, Dimethicone, Niacinamide, Glycerin, Phenoxyethanol, Fragrance', 'Light matte gel sunscreen for oily skin.', ['oily', 'combination', 'acne', 'pores'], 40, '50 g'],
  ['DP-TRT-12', 'DermaPure', 'Retinol 0.3% Night Serum', 'treatment', 79900, 94900, 25, 'Water, Squalane, Retinol, Glycerin, Tocopherol, Panthenol, Phenoxyethanol', 'Beginner-friendly retinol for texture, lines and marks.', ['normal', 'combination', 'oily', 'texture', 'aging', 'pigmentation', 'acne', 'strong'], 200, '30 ml'],
  ['VN-TRT-13', 'Veda Naturals', 'Azelaic & Cica Night Gel', 'treatment', 64900, 74900, 22, 'Water, Glycerin, Azelaic Acid, Centella Asiatica Extract, Niacinamide, Panthenol, Phenoxyethanol', 'Gentle night treatment for redness and uneven tone.', ['sensitive', 'redness', 'pigmentation', 'acne', 'tone', 'dry', 'combination'], 140, '30 ml'],
  ['DP-MSK-14', 'DermaPure', 'Gentle Lactic Exfoliating Mask', 'mask', 59900, 69900, 18, 'Water, Lactic Acid, Glycerin, Kaolin, Panthenol, Allantoin, Phenoxyethanol', 'Weekly low-strength AHA mask for smoother texture.', ['normal', 'dry', 'combination', 'sensitive', 'texture', 'tone'], 200, '50 g'],
  ['VN-MSK-15', 'Veda Naturals', 'Clay Balance Mask', 'mask', 44900, 52900, 27, 'Kaolin, Bentonite, Water, Glycerin, Salicylic Acid, Zinc PCA, Phenoxyethanol', 'Weekly clay mask for oil and pores.', ['oily', 'combination', 'acne', 'pores'], 140, '60 g'],
  ['LL-HR-16', 'Luma Labs', 'Scalp Care Anti-Dandruff Shampoo', 'hair', 39900, 46900, 33, 'Water, Sodium Cocoyl Isethionate, Zinc Pyrithione, Panthenol, Glycerin, Fragrance', 'Daily-use shampoo for flakes and itchy scalp.', ['hair', 'oily', 'normal'], 275, '200 ml'],
  ['VN-HR-17', 'Veda Naturals', 'Peptide Hair Density Serum', 'hair', 79900, 94900, 15, 'Water, Alcohol Denat., Glycerin, Panthenol, Copper Tripeptide-1, Caffeine, Fragrance', 'Scalp serum to support thicker-looking hair.', ['hair'], 140, '60 ml'],
  ['DP-LIP-18', 'DermaPure', 'Lip Barrier Balm', 'moisturizer', 19900, 24900, 0, 'Petrolatum, Squalane, Ceramide NP, Tocopherol', 'Repair balm for dry lips.', ['dry', 'barrier', 'sensitive'], 200, '10 g'],
];
const offers = [
  ['Hydration Week', '15% off all moisturisers', 15, 'moisturizer', null, 275],
  ['Sun Season', '10% off sunscreens', 10, 'sunscreen', null, 40],
  ['Luma Labs Launch', '12% off the whole brand', 12, null, 'Luma Labs', 300],
];
const serviceable = [['500', 'Hyderabad'], ['560', 'Bengaluru'], ['400', 'Mumbai'], ['110', 'Delhi'], ['600', 'Chennai'], ['411', 'Pune'], ['700', 'Kolkata'], ['380', 'Ahmedabad'], ['302', 'Jaipur']];

export function seedSampleData() {
  tx(() => {
    if (q.get('SELECT COUNT(*) c FROM products').c === 0) {
      doctors.forEach((d) => q.run('INSERT INTO doctors(name,speciality,experience,fee,bio,languages,rating) VALUES(?,?,?,?,?,?,?)', ...d));
      pmuServices.forEach((s) => q.run('INSERT INTO pmu_services(name,description,price,duration_min) VALUES(?,?,?,?)', ...s));
      artists.forEach((a) => q.run('INSERT INTO artists(name,studio,studio_address,pin,rating,bio,services,lat,lng,experience) VALUES(?,?,?,?,?,?,?,?,?,?)', a[0], a[1], a[2], a[3], a[4], a[5], JSON.stringify(a[6]), a[7], a[8], a[9]));
      brands.forEach((b) => q.run('INSERT INTO brands(name,tagline,sponsored,hue) VALUES(?,?,?,?)', ...b));
      products.forEach((p) => q.run('INSERT INTO products(sku,brand,name,category,price,mrp,stock,ingredients,description,tags,hue,size) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], JSON.stringify(p[9]), p[10], p[11]));
      offers.forEach((o) => q.run('INSERT INTO offers(title,subtitle,percent,category,brand,hue) VALUES(?,?,?,?,?,?)', ...o));
      serviceable.forEach((s) => q.run('INSERT INTO serviceable(prefix,city) VALUES(?,?)', ...s));
    }
    ensureSampleClinics();
  });
}

// Always-needed defaults (packages). Prices/features are editable by staff afterwards.
export function seedCore() {
  if (q.get('SELECT COUNT(*) c FROM packages').c) return;
  const pk = [
    ['starter', 'Starter', 19900, 4, 'Core AM/PM routine', ['4-week routine', 'Cleanse · Moisturise · Protect', '2 matched products', 'Daily check-ins & streaks'], 2, ['am-cleanse', 'am-moist', 'am-spf', 'pm-cleanse', 'pm-moist'], 0, 1],
    ['glow', 'Glow', 49900, 8, 'Targets your top concerns', ['8-week routine', 'Adds a targeted serum + night treatment', '4 matched products', 'Daily check-ins & streaks'], 4, ['am-cleanse', 'am-serum', 'am-moist', 'am-spf', 'pm-cleanse', 'pm-treat', 'pm-moist'], 1, 2],
    ['complete', 'Complete', 99900, 12, 'Full routine + weekly treatment', ['12-week routine', 'Weekly mask/exfoliation step', '6 matched products', 'Re-analysis comparison report'], 6, ['am-cleanse', 'am-serum', 'am-moist', 'am-spf', 'pm-cleanse', 'pm-treat', 'pm-moist', 'wk-mask'], 0, 3],
  ];
  for (const p of pk) q.run('INSERT INTO packages(id,name,price,weeks,tagline,features,max_products,steps,popular,sort) VALUES(?,?,?,?,?,?,?,?,?,?)', p[0], p[1], p[2], p[3], p[4], JSON.stringify(p[5]), p[6], JSON.stringify(p[7]), p[8], p[9]);
}
