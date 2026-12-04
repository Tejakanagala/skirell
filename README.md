# Skirell – Skin · Hair · Aesthetics

Mobile-first web app (installable PWA) implementing the customer journey in
[`docs/Skirell_Master_Flowchart.html`](docs/Skirell_Master_Flowchart.html).

| Journey | Where |
|---|---|
| Landing Home → tap option → login/register (mobile + OTP) → continue to tapped option | `web/js/screens/home.js`, `auth.js`, `router.js` |
| **Curate Your Skin** – quiz → skin type → selfie → concerns (Extreme → clinic/consult) → routine details → avatar → package → Razorpay → plan → Save → reminders → daily check-offs → streak | `curate.js`, `plan.js`, `server/routes/skin.js`, `plan.js` |
| **Find Your Clinic** – PIN → clinics → slot → fee → pay → My Bookings → Get Directions | `clinics.js`, `bookings.js` |
| **Shop Products** – rotating offers, sponsored brands, search, stock, cart, PIN delivery check, discounts, pay, order ID, tracking | `shop.js`, `server/routes/shop.js` |
| **Ingredient Check** – checks an ingredient list against your skin profile | `ingredients.js`, `server/ingredients.js` |
| **Skin Analysis** (separate Home action) – selfie → saved analysis → Update Selfie compares with previous | `analysis.js` |
| **PMU Booking** – PIN + service → auto-match artist → accept/next → authorize payment → *Pending Acceptance* → artist accepts (charge) / expires (release) | `pmu.js`, `server/payments.js`, `portal.js` |
| **Online Consultation** – doctor → slot → reason → fee → pay → reminder → join video | `consult.js` |
| **Clinic Portal** – partners accept PMU requests, complete bookings; admin updates order status | `portal.js`, `server/routes/portal.js` |

## Stack
Node 22 · Express · SQLite (`node:sqlite`, no native build) · vanilla ES-module frontend (no build step) · Razorpay · MSG91 (OTP) · Docker + Caddy (auto-HTTPS) on a Vultr VPS.

## Run locally
```bash
npm install
npm run dev          # http://localhost:3000  – mock payments, OTP printed in the toast/console
npm test             # 10 end-to-end API tests
```
With no Razorpay keys the server uses a **mock gateway** (a "Test payment" sheet). With `NODE_ENV=production` the server refuses to start unless real secrets, OTP provider and Razorpay keys are configured.

## Deploy
See **[docs/SETUP_STEPS.md](docs/SETUP_STEPS.md)** (Vultr, domain, Razorpay, OTP) and **[docs/OPERATIONS.md](docs/OPERATIONS.md)** (partners, catalogue, backups, known limitations).

## Important notes
* Skin analysis is a **cosmetic estimate** (questionnaire + simple image statistics), not a medical diagnosis; the UI says so.
* Sample clinics/doctors/artists/products are **fictional** (`server/seed.js`) – replace before launch.
* Amounts are always computed on the server from the database; the client never sends a price. Payment signatures are verified server-side; the Razorpay webhook is signature-checked and idempotent.
