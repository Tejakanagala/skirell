# Skirell – Skin · Hair · Aesthetics

Mobile-first web app (installable PWA) implementing the customer journey in
[`docs/Skirell_Master_Flowchart.html`](docs/Skirell_Master_Flowchart.html).

| Journey | Where |
|---|---|
| Landing Home → tap option → login/register (mobile + OTP) → continue to tapped option | `web/js/screens/home.js`, `auth.js`, `router.js` |
| **Curate Your Skin** – quiz → skin type → selfie → concerns (Extreme → clinic/consult) → routine details → avatar → package → Razorpay → plan → Save → reminders → daily check-offs → streak | `curate.js`, `plan.js`, `server/routes/skin.js`, `plan.js` |
| **Find a Clinic** – illustrated journey → *Use my location* / *Enter PIN* → category chips, 3/5/10 km, ordered list → clinic details (doctors, services, reviews) → doctor + slot → pay → arrival confirmation → Get directions | `clinics.js`, `clinic-detail.js`, `illustration.js`, `server/clinics.js`, `server/routes/directory.js` |
| **Shop Products** – rotating offers, sponsored brands, search, stock, cart, PIN delivery check, discounts, pay, order ID, tracking | `shop.js`, `server/routes/shop.js` |
| **Ingredient Check** – checks an ingredient list against your skin profile | `ingredients.js`, `server/ingredients.js` |
| **Skin Analysis** – 1st check free; selfie → score, **highlighted problem areas**, enlargeable photo, face report, improve options. Re-checks are paid; **progress chart + before/after slider + “what changed”** | `analysis.js`, `viewer.js`, `server/routes/skin.js`, `ai.js`, `report.js` |
| **PMU Booking** – PIN + service → auto-match artist → accept/next → authorize payment → *Pending Acceptance* → artist accepts (charge) / expires (release) | `pmu.js`, `server/payments.js`, `portal.js` |
| **Online Consultation** – doctor → slot → reason → fee → pay → reminder → join video | `consult.js` |
| **Clinic Portal** – partners accept PMU requests, complete bookings | `portal.js`, `server/routes/portal.js` |
| **Back office** `/staff` (employees) → proposals; `/superadmin` approves, activity log | `web/staff/`, `server/routes/staff.js`, `server/staff/resources.js` |
| **Website** skirell.com (home, pricing, partner enquiry, privacy/terms/refund templates) | `web/index.html`, `web/css/site.css` |

## Stack
Node 22 · Express · SQLite (`node:sqlite`, no native build) · vanilla ES-module frontend (no build step) · Razorpay · MSG91 (OTP) · Docker + Caddy (auto-HTTPS) on a Vultr VPS.

## Run locally
```bash
npm install
npm run dev          # website: http://localhost:3000   app: /app/   staff: /staff/   super admin: /superadmin/
npm run staff:create -- you@skirell.com 'LongPassword1' superadmin   # back-office login
npm test             # 15 end-to-end API tests
```
With no Razorpay keys the server uses a **mock gateway** (a "Test payment" sheet). With `NODE_ENV=production` the server refuses to start unless real secrets, OTP provider and Razorpay keys are configured.

## Deploy
See **[docs/SETUP_STEPS.md](docs/SETUP_STEPS.md)** (Vultr, domain, Razorpay, OTP) and **[docs/OPERATIONS.md](docs/OPERATIONS.md)** (partners, catalogue, backups, known limitations).

## Important notes
* Skin analysis is a **cosmetic estimate** (questionnaire + simple image statistics), not a medical diagnosis; the UI says so.
* Sample clinics/doctors/artists/products are **fictional** (`server/seed.js`) – replace before launch.
* Amounts are always computed on the server from the database; the client never sends a price. Payment signatures are verified server-side; the Razorpay webhook is signature-checked and idempotent.
