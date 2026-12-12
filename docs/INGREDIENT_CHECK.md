# Ingredient Check ("Know What's Inside") – engineering notes

Status: **Increments 1–3 of 5 are built and tested locally** (2 = label-photo/barcode capture, §9; 3 = AI spend controls, live extraction provider, grounded explanations, §12). **The AI mode is `mock`; no paid API has ever been called.** Nothing here is deployed. See *Roadmap* and *Known limitations* – several requirements are deliberately **not** done yet.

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
| `POST /ingredients/explain` | guest/user | Plain-language wording of findings backed by approved evidence (same body as `analyze`; personal fields ignored). Verbatim engine sentences in mock mode | 10/min; live only: user 10/day, guest 2/day (`ai_explain`) |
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
npm test                       # 69 tests (api + capture + ai), no network, no paid API
npm run test:e2e               # 12 Chromium tests (fake camera, OCR, barcode); needs Playwright+Chromium
```
Rollback of a release: redeploy the previous code, restore the database backup taken before deploy (`deploy/backup.sh`). Because migrations are additive, the old code simply ignores the `ic_*` tables, so *code-only* rollback is safe without running `down`.

## 8. Known limitations and unresolved risks (read before production)
1. **No reviewed ingredient evidence exists yet.** Real data must come from licensed/official sources (e.g. EU CosIng, SCCS opinions) **after checking each source's licence, attribution and commercial-reuse terms** – not yet done – and every safety rule needs qualified professional review before `active=1`.
2. **Admin dashboard (spend/usage views), alerts and integrations (My Plan, Shop display, Consultation sharing, "check with routine") are NOT built yet** (Increments 3–4). Camera/photo OCR and barcode are built (Increment 2) but see §9 for their limits; **no external product database is integrated** (§10).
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

## 12. Increment 3 – AI spend controls, live provider, grounded explanations
**Nothing here has been run against the real Anthropic API.** All tests use a local fake `fetch` (a tripwire fails any test that would reach the network). The live code path is therefore *unproven against the real service* – run a small, capped `live_test` trial before relying on it.

**Modes.** `IC_AI_MODE=mock` (default): in-process mock provider, zero cost, no network, nothing in `spend.js` can allow a call. `live_test`: real calls under the caps below. `production`: refused until `IC_PRODUCTION_APPROVED=1`.

**The gate (`server/ingredient/spend.js`)** – every paid call goes through `guarded()`:
1. Refused (clean `503 ai_unavailable`, no internals, daily allowance refunded) when: kill switch on · mode `production` without approval · no `IC_AI_API_KEY` · pricing not configured.
2. **Kill switch:** env `IC_AI_DISABLED=1`, or at runtime `setKillSwitch(true)` (stored in `ic_config`; there is no staff UI yet – Increment 4).
3. **Budgets (USD, EXAMPLE defaults, need your approval):** `IC_AI_DAILY_BUDGET` 1.00, `IC_AI_MONTHLY_BUDGET` 10.00, `IC_AI_DAILY_PER_USER` 0.10 (per user or guest token), per-request `IC_AI_MAX_INPUT_TOKENS` 3000 / `IC_AI_MAX_OUTPUT_TOKENS` 600, timeout `IC_AI_TIMEOUT_MS` 20 s. Days/months are IST.
4. **Atomic reservation:** the estimated worst-case cost (input estimate × 1.5 margin + max output) is reserved inside one DB transaction *before* the call, so a concurrent burst cannot overshoot (tested: 6 simultaneous users, budget for 3 → exactly 3 calls). After the call the reservation is replaced by the **real token usage** reported by the provider. Reservations from crashed requests expire after 5 minutes.
5. **Failures are tracked separately** in `ic_ai_usage_logs.request_status`: `ok`, `upstream_failed` (cost 0), `invalid_output` (unusable reply – it was billed, so its real tokens count against the caps), `reserved`. Users are not charged an allowance for failures. Warning event `ai_budget_warning` once per scope/day at `IC_AI_WARN_PCT` (80 %); `ai_budget_exhausted`/`ai_refused` security events when blocked. `spendSummary()` returns today/month spend, caps, % used and counts.
6. **Pricing is never defaulted.** Set `IC_AI_PRICE_IN_PER_MTOK`, `IC_AI_PRICE_OUT_PER_MTOK` (USD per million tokens) **and** `IC_AI_PRICE_SOURCE` (where you read them) from the provider's official price page; I could not verify prices from this environment, so live mode refuses to run until you do. The image-token estimate (~pixels/750, capped) is a rough pre-call guess; real usage replaces it. The API key is separate from the face-report key (`ANTHROPIC_API_KEY` is deliberately ignored).

**Live extraction** (`providers/anthropic.js`): fixed host `api.anthropic.com`, `redirect:'error'`, key only in a header, response body never logged. The system prompt says the photo is untrusted data, to transcribe literally, never to guess or complete unreadable text, and to return strict JSON. Output is schema-checked (malformed → `invalid_output`), control characters stripped, lengths/counts capped, confidences clamped, and lines that look like instructions, URLs, markup or JSON are **dropped**. Extracted text only ever goes to the editable confirm screen; it cannot influence the safety engine.

**Explanations** (`explain.js`, `POST /ingredients/explain`): facts = only engine findings backed by **approved rule + approved evidence** (or function data whose ingredient is approved). Allergies, profile data, minor flag and the user's own text are removed before analysis and can never be sent. No facts (today: always, since no evidence is loaded) → **no provider call, zero cost**. In mock mode the response is the engine's own sentences verbatim. Live: the model may only reword each fact; **each item is validated** against its source sentence – rejected for new numbers, new ingredient names, banned claim words (safe/toxic/cure/diagnose/…) unless the verified sentence already uses them, advice/imperative words, off-topic vocabulary, markup/links, or excess length – and a rejected item falls back to the verified sentence. Results are cached per fact-set/model/prompt version. Provider failure → verified sentences unchanged. The analysis result itself is never changed by AI (tested).

**Limits / open items.** (a) Not exercised against the real API; (b) the grounding validator is heuristic – a clever rewording that stays within the source vocabulary could still be misleading, which is why reworded items always show the verified original and the source links; revisit with real evidence data and a human review of sample outputs; (c) no staff UI/alerts for spend (Increment 4); (d) cost projection with verified pricing and capacity numbers is Increment 5; (e) `IC_AI_MODEL` default `claude-haiku-5-5` is unverified for vision/price – confirm before a live trial; (f) per-process caches (name set) refresh only when reference data changes.
