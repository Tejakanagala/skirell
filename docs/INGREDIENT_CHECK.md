# Ingredient Check ("Know What's Inside") – engineering notes

Status: **Increments 1 and 2 of 5 are built and tested locally** (2 = label-photo/barcode capture and lookup, see §9). Nothing here is deployed. See *Roadmap* and *Known limitations* – several requirements are deliberately **not** done yet.

## 1. Architecture assessment (what exists, how the module fits)
| Topic | Reality in this repo | Consequence |
|---|---|---|
| Backend | Node 22 + Express 4 (not Next.js) | Routes are Express routers under `server/routes/ingredient.js`; business logic lives in `server/ingredient/*` (framework-independent) |
| Database | SQLite (WAL) via raw SQL; no Postgres/Supabase; no row-level security | Authorisation is enforced in the service layer **and tested** (IDOR tests). Tables are `ic_*`. SQL is plain; porting to Postgres = replace `INSERT OR IGNORE`/`IFNULL`/partial-index syntax and `q.*` helpers |
| Frontend | Vanilla ES modules, no bundler | Screens in `web/app/js/screens/ingredients.js`; heavy libs (OCR/barcode) will be lazy-loaded when added |
| Auth | JWT bearer in `localStorage` (30 d), no revocation | Module accepts *optional* auth (guest or user). Risk noted below |
| Hosting | None deployed | Nothing is tied to Vercel/Vultr. Needs a persistent disk if SQLite is kept |
| Paid services | None added | AI is **mock** by default |

## 2. User flow (implemented)
Home → pick input (search product · paste list) → **preview/confirm** (recognised / not recognised / repeated, suggestions the user must accept) → analyse → report → optionally save (login) → history / saved products.
Increment 2 adds three more entry points that all end on the same confirm screen: **scan label (camera)**, **upload label photo**, **scan barcode** (see §9).

## 3. Safety design (enforced in code and tests)
* A safety/sensitivity/restriction statement can only come from a rule that is **active AND approved AND backed by approved evidence** (`assess.js`). The database refuses rules without an evidence row (`evidence_id NOT NULL` + FK).
* Seed data is **test data only** (`review_status='test_data'`); **no evidence and no rules are seeded**. Out of the box the report says what ingredients are used for and states "No reviewed safety evidence is loaded".
* No score, no good/bad verdict, no "toxic/harmful" language. Unknown ingredients are "not recognised / not assessed". Concentration is never inferred from order; concentration-dependent rules say it is unknown.
* Personal checks (typed allergies, optional profile sensitivities) are computed per request and never cached/shared. Under-18 flag adds guidance (client-declared; we collect no age).
* Emergency guidance (swelling/breathing → 112) is always on the report.
* The AI is not used at all in this increment (mock mode, no provider code path).

## 4. API (v1, base `/api/v1`) – all responses carry `requestId`; errors are `{ error, code, requestId, … }`, never stack traces
| Method & path | Auth | Purpose | Limits |
|---|---|---|---|
| `POST /ingredients/preview` | guest/user | Parse + recognise + suggestions (no assessment) | 30/min |
| `POST /ingredients/analyze` | guest/user | Full report (`ingredients` text or `items[]`, optional `source`, `allergies`, `useProfile`, `minor`, `productCategory`) | daily quota: guest 10, user 20; IP allowance 40/day for guests |
| `GET /ingredients/search?q=` | guest/user | Ingredient autocomplete | 30/min |
| `GET /ingredients/:id` | guest/user | Details + approved evidence | – |
| `GET /products/search?q=&limit=&cursor=` | guest/user | Skirell catalogue (shop + `ic_products`) | 30/min, paginated |
| `GET /products/:source/:ref` | guest/user | Product + ingredient list + verification status | 60/min |
| `POST /ingredients/save` | user | Re-computes server-side then stores (client results are never trusted). `Idempotency-Key` supported | – |
| `GET /ingredients/history?limit=&cursor=` · `GET/DELETE /ingredients/history/:id` | user | Private history (404 for other users' ids) | – |
| `GET/POST/DELETE /ingredients/saved-products` | user | Saved products | – |
| `POST /ingredients/report` | guest/user | "Report incorrect information" | 10/day |
| `GET /ingredients/usage` | guest/user | Remaining allowance, AI mode, reference-data status | – |

Status codes used: 200, 201, 401, 404, 409, 413 (too large), 422 (validation), 429 (+`Retry-After`), 500, 503 (feature off). Versioning: breaking changes → `/api/v2`; additive fields allowed in v1.
| `POST /ingredients/extract` | guest/user | Label photo → text lines with confidence (multipart field `image`; **mock provider** in this build). Never runs an analysis | 6/min; allowance guest 1/day, user 3/day (`ai_scan`); 2 concurrent per user, 1 per guest; 5 MB |
| `GET /products/barcode/:code` | guest/user | EAN-8/UPC-A/EAN-13/GTIN-14 → Skirell DB (shop + `ic_products`), then optional external source (**disabled**) | 15/min |

Planned (not built): `/ingredients/compatibility`, `/api/staff/ingredient-*` admin endpoints.

## 5. Data model
```mermaid
erDiagram
  ic_ingredients ||--o{ ic_ingredient_aliases : has
  ic_ingredients ||--o{ ic_ingredient_evidence : "backed by"
  ic_ingredient_evidence ||--o{ ic_assessment_rules : "required by"
  ic_ingredients ||--o{ ic_assessment_rules : "applies to"
  ic_products ||--o{ ic_product_formulations : versions
  ic_product_formulations ||--o{ ic_product_ingredients : lists
  ic_ingredients ||--o{ ic_product_ingredients : "resolves to"
  users ||--o{ ic_checks : owns
  users ||--o{ ic_saved_products : owns
  users ||--o{ ic_usage_quotas : "counted in"
```
Also: `ic_analysis_cache`, `ic_rate_counters`, `ic_idempotency`, `ic_ai_usage_logs`, `ic_security_events`, `ic_reports`, `ic_config`. Migration `001_ingredient_module` (`server/migrations`). `usage_quotas` has two extra columns (`subject_key`, `kind`) because guests have no user id.

## 6. Controls implemented
* **Identity:** valid Bearer → user; none → guest with a server-signed token (`x-guest-token`); forged tokens are replaced; an invalid Bearer → 401.
* **Rate limiting:** counters live in the database (shared by every process) behind `ratelimit.js` – swap for Redis/Upstash later. Limits apply per subject **and** per hashed IP (looser, shared IPs exist). 429 + `Retry-After`; blocked bursts logged as security events.
* **Quotas:** atomic reservation (`UPDATE … WHERE count < limit`) – concurrent bursts cannot overshoot (tested). Validation failures and server errors do not consume allowance.
* **Validation:** strict schema, unknown keys dropped (mass-assignment), 413 for oversize, parameterised SQL, LIKE-wildcards escaped.
* **Privacy:** no raw IPs stored (HMAC); logs never contain bodies, query strings, ingredient text or tokens; history auto-purged (`IC_HISTORY_RETENTION_DAYS`, default 365); deleting an account cascades to history/saved products.
* **Cache:** analysis cache key = formulation hash + assessment version + evidence version + language + product type. Only the shared structure is cached; users' own text and personal findings are re-attached per request (a leak found and fixed during development; regression-tested).
* **Feature flag:** `IC_FEATURE_ENABLED` (off by default in production).

## 7. Run / migrate / roll back
```bash
npm run dev                    # migrations apply automatically on start
npm run migrate -- status
npm run migrate -- down --yes  # DROPS the latest migration's tables – back up data/skirell.db first; use together with the previous code version
npm test                       # 53 tests (api + capture), no network, no paid API
npm run test:e2e               # 12 Chromium tests (fake camera, OCR, barcode); needs Playwright+Chromium
```
Rollback of a release: redeploy the previous code, restore the database backup taken before deploy (`deploy/backup.sh`). Because migrations are additive, the old code simply ignores the `ic_*` tables, so *code-only* rollback is safe without running `down`.

## 8. Known limitations and unresolved risks (read before production)
1. **No reviewed ingredient evidence exists yet.** Real data must come from licensed/official sources (e.g. EU CosIng, SCCS opinions) **after checking each source's licence, attribution and commercial-reuse terms** – not yet done – and every safety rule needs qualified professional review before `active=1`.
2. **AI extraction/explanation (real provider), cost service, spending limits, admin dashboard, alerts and integrations (My Plan, Shop display, Consultation sharing, "check with routine") are NOT built yet** (Increments 3–4). Camera/photo OCR and barcode are built (Increment 2) but see §9 for their limits; **no external product database is integrated** (§10).
3. Under-18 protection relies on a **client-declared** flag; Skirell collects no age. Recommend an age bracket at sign-up (a data-protection decision for you).
4. JWT in `localStorage` (XSS-exposed if a script bug ever appears; mitigated by CSP) and 30-day non-revocable tokens: recommend shorter expiry / refresh tokens before launch.
5. Ingredient lists of shop products are staff-entered ("retailer-entered", unverified) and say so.
6. SQLite is single-writer; fine for a pilot, not for horizontal scale. No load test has been run, so **no concurrency claims are made**.
7. Guest limits are best-effort (a determined user can use many IPs). Bot protection (CAPTCHA/Turnstile) is not integrated.
8. Indian DPDP Act and cosmetics-regulation obligations have **not** been reviewed by a lawyer; no compliance is claimed.
9. Security events are stored but no alerting pipeline exists yet.

## 9. Increment 2 – label photo and barcode capture (built)
**Flow.** Home → *Scan ingredient label* / *Upload label photo* / *Scan product barcode* → confirm screen (existing) → analyse. The confirm screen is the only place text becomes an analysis input, so a person always sees and can correct what was read.

**Label photo (client).** `web/app/js/capture.js` + `screens/ingredient-capture.js`.
* The camera is requested **only after the user taps "Open camera"** on a screen that explains why (ingredient list only, never the face; text read on the device; photo not uploaded). Denied / no camera / unsupported → clear message and the gallery-upload fallback. The camera is switched off after capture, on Cancel and on leaving the screen (tested).
* Scanning-guide overlay with an animated scan line (disabled under `prefers-reduced-motion`), retake, file input restricted to JPEG/PNG/WebP.
* The image is downscaled (long side ≤ 1800 px) and re-encoded as JPEG in a canvas, which **drops EXIF/GPS metadata**. Quality checks (dark, low-contrast/glare, blurry via Laplacian variance, small) only *warn*; the user may continue. **Thresholds were tuned on synthetic images only – validate on real labels before relying on them.**
* **OCR is on-device Tesseract.js** (lazy-loaded, vendored under `web/app/vendor/`, see `NOTICE.md`; no CDN). Output is split into ingredient items; items with low word confidence (mean < 75, any word < 45, odd length) are **highlighted** on the confirm screen ("Hard to read – please check") until the user edits them. If the word *Ingredients/INCI* is not found, everything read is listed with a note. Nothing is auto-corrected or guessed; suggestions on the confirm screen still need a click. Nothing readable → "We couldn't read this label" with retake / type options.
* **CSP:** the only change is `'wasm-unsafe-eval'` in `script-src` (needed to instantiate WebAssembly; it does **not** allow `eval()`/inline scripts). Workers and model files are same-origin (`workerBlobURL:false`).
* Measured (headless Chromium, synthetic black-on-white label, warm cache): ≈ 2 s for 5 ingredients, all read correctly. **Real-world accuracy on curved/glossy packs, small print, multilingual labels and in poor light has not been measured** – expect worse; this is why every read goes through the confirm screen.

**`POST /ingredients/extract` (server).** Multipart field `image` only (no JSON, no URLs → 415; any extra form field → 422), so there is no SSRF surface.
* Validation order: rate limit → concurrency guard → size cap (`IC_UPLOAD_MAX_BYTES`, default 5 MB; Content-Length pre-check + streaming cap) → **MIME and magic bytes must agree** (JPEG/PNG/WebP) → **header-declared dimensions** (≤ 12 000 px side, ≤ 40 MP, ≥ 32 px; the image is never decoded, so a decompression bomb cannot hurt the server) → structure checks (truncated/corrupt, bytes appended after JPEG EOI / PNG IEND / WebP RIFF size = classic polyglots, embedded `<script>`/`<?php`/`<svg`…) → only then the daily allowance is reserved. Rejected files never consume allowance.
* The image lives only in memory (multer memory storage), is **never written to disk, logged or forwarded**, the client filename is never used, and the buffer is zeroed after the request. Metadata is not stripped server-side because nothing is stored or forwarded; the client re-encode removes it, and a real provider must be sent only the re-encoded bytes.
* Provider interface in `server/ingredient/extract.js`. The **mock provider returns fixed sample lines labelled `testData:true`** (not read from the image) and reports images under 100×100 px as unreadable. Provider output is untrusted: control characters stripped, text/line count capped, confidence clamped. The UI shows the mock button only when the server says `ai.extractionTestMode` (mock mode, non-production) and labels the result as test data.
* Upstream failure/timeout (`IC_EXTRACT_TIMEOUT_MS`, 15 s) → 502 `extraction_unavailable` with no internals; the allowance is refunded and the attempt is recorded in `ic_ai_usage_logs` with `request_status='upstream_failed'` (separate from `ok`/`unreadable`). Unreadable photo → 200 `readable:false`, allowance refunded. Concurrency is counted per process (in memory); quotas and rate limits are database-backed.

**Barcode.** Client: native `BarcodeDetector` when it supports EAN/UPC/ITF, otherwise vendored ZXing; scans from the camera, from an uploaded photo, or typed digits. Checksum is validated on the client **and** the server (`validateGtin`: length 8/12/13/14, GS1 check digit). A misread with a bad checksum is ignored and scanning continues. Server lookup order: shop `products.barcode` (migration `002_product_barcodes`, unique partial index) → `ic_products.barcode` → external source → `found:false`. UPC-A / EAN-13 / GTIN-14 zero-padded forms of the same code match each other. A hit shows product, verification status and the list on file and asks the user to compare with the pack; formulations differ by version/country. Not found / source down → "scan the ingredient label instead". Barcode scans are rate limited (15/min) and never create quota use.
Shop barcodes currently have to be set in the database (`UPDATE products SET barcode=…`); there is no staff UI for it yet.

## 10. External product database – NOT integrated (decision needed)
`server/ingredient/external.js` contains the machinery (provider interface, timeout, bounded retries with exponential backoff + jitter, circuit breaker with half-open probe, output sanitising, results always `verification:'unverified'` with attribution text) and is covered by tests using a fake provider. **No real provider is registered and `IC_BARCODE_EXTERNAL_SOURCE` defaults to `none`.**
Why: the brief requires reading a source's official licence/ToS/rate limits before integrating. In this build environment the Open Beauty Facts / Open Food Facts sites were **not reachable** (network policy), so their terms could not be read and no adapter was written from memory. Before enabling any source, someone must confirm and record: database licence and attribution wording (from memory, unverified: the data is under an open licence with attribution and share-alike conditions – confirm and check how they apply to storing or combining results with Skirell data), separate licence of product images (do not use them without checking), whether commercial use is permitted, rate limits and any required User-Agent/contact, the rule against scraping, and data-quality caveats (crowd-sourced → keep `unverified`). Then add an adapter that only receives the validated numeric barcode and a fixed, hard-coded host (no user-supplied URLs), add its attribution to the UI, and register it in `PROVIDERS`.

## 11. Increment 2 – known limitations
* On-device OCR accuracy on real packaging is unmeasured (see §9); heavy first load (≈ 7 MB of OCR files on first use, cached afterwards). Browsers without WebAssembly SIMD use the slower fallback; non-English labels are not supported (English model only).
* ZXing fallback decodes still frames every 250 ms – adequate, not tuned for difficult/curved barcodes. Native `BarcodeDetector` is used where the browser has it; the Chromium used in tests falls back to ZXing.
* Image-quality thresholds are heuristics validated on synthetic images only.
* Extraction rate limiting for concurrency is per server process.
* The mock extractor exists to exercise the pipeline; it is not a reading of the user's label and is labelled as test data wherever it can appear.
* Real AI extraction, prompt-injection handling for model output, spend controls and cost tracking arrive with Increment 3.
