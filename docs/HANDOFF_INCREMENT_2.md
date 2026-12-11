# Hand-off: Ingredient Check – start Increment 2

Repo state: branch with Increment 1 complete (last commit "Ingredient Check UI …"), `npm test` = 36 passing, no network/paid calls in tests.
Read first: `docs/INGREDIENT_CHECK.md` (architecture, API, safety design, limitations). The product owner's master prompt (security, medical safety, privacy, token/cost rules, testing) still applies in full.

## Non-negotiables carried over
* Stack: Node 22 + Express 4 + SQLite (`node:sqlite`), vanilla ES-module frontend (no bundler). Do not replace technologies. Default AI mode is **mock**; never call a paid API in tests; no deployment, no purchases, no external cloud resources.
* Safety: no safety statement without approved rule + approved evidence (`server/ingredient/assess.js`); no scores; unknown ≠ harmful; never invent unreadable label text; AI (later) may only extract text / phrase verified facts; all label/OCR/user text is untrusted (prompt-injection safe).
* Mock/test data must stay labelled as test data.

## Increment 2 scope: capture + lookup
1. **Label photo (camera + upload)** – request camera permission only when tapped, explain why first; scanning guide overlay; retake; client-side compression/resize; image-quality checks (blur/darkness); **on-device OCR first** (Tesseract.js, Apache-2.0, lazy-loaded – measure accuracy/size; vendor files into `web/`, no CDN, update CSP only if unavoidable); show extracted text on the existing *confirm* screen with uncertain/low-confidence parts highlighted; user corrects; never guess unreadable text.
2. **Server `POST /api/v1/ingredients/extract`** (mock extraction provider behind a provider interface; real provider comes in Increment 3): multipart upload, 5 MB cap (`IC_UPLOAD_MAX_BYTES`), JPEG/PNG/WebP only, MIME **and** magic-byte validation, decoded-dimension limits via header parsing (decompression-bomb safe), strip metadata, safe server filenames, process in memory / private temp, delete after processing, **no remote image URLs (SSRF)**, never retain images, rate limits (AI extraction: 2 concurrent per user; guests 1/day) using `server/ingredient/ratelimit.js` helpers, failed upstream requests tracked separately.
3. **Barcode** – `BarcodeDetector` API with lazy-loaded ZXing fallback (check licence/size); validate EAN-8/12/13/14 checksums client **and** server; `GET /api/v1/products/barcode/:code` (15/min): Skirell DB first (`ic_products.barcode`, add a barcode column to shop products via a new migration `002_…` if useful), then **an approved external source only after reading its official licence/ToS/rate limits** (Open Beauty Facts: check ODbL attribution/share-alike & commercial use before integrating – no scraping); timeouts, limited retries with backoff+jitter, circuit breaker, graceful fallback → "scan the ingredient label instead". Show product + known list and ask the user to verify the formulation.
4. Replace the three "Next update" tiles on `#/ingredients` with working flows; keep reduced-motion support and the animated scan frame.
5. Tests (node:test + Playwright): corrupted image, wrong type, oversize, polyglot/malicious upload, decompression-bomb header, unreadable label, invalid barcode checksum, external API failure/timeout/circuit-open, SSRF attempt, rate limits, guest limits; Playwright with Chromium fake camera (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`). Update `docs/INGREDIENT_CHECK.md`; commit when tests pass.

## Conventions you will need
* DB helpers `q.get/all/run`, `tx()` in `server/db.js`; versioned migrations in `server/migrations/` (add `002_*.js`, register in `index.js`; `up` must be additive).
* Module config in `server/ingredient/config.js` (all limits env-overridable); validation `server/ingredient/validate.js`; identity/limits/idempotency `server/ingredient/ratelimit.js`; logging+redaction `logger.js`; routes in `server/routes/ingredient.js` (mounted at `/api/v1`, feature flag `IC_FEATURE_ENABLED`).
* Frontend screens in `web/app/js/screens/ingredients.js`; state kept in `sessionStorage` key `skirell.ic`; DOM helper `h()` renders text nodes only (keep it that way); the helper writes boolean `aria-*` attributes as strings.
* Tests: `server/test/ingredient.test.js` resets quotas before each test; Playwright can't click `aria-disabled` elements without `{force:true}`.
* Run locally: `npm install && npm run dev` (OTP appears in a toast, payments mock). Staff login: `npm run staff:create -- you@skirell.com "LongPassword123" superadmin`.

## Still open (not for Increment 2 unless asked)
Real evidence import/review · AI extraction/explanation + token/cost/spend controls (Inc 3) · admin dashboard, alerts, integrations with My Plan/Shop/Consultation (Inc 4) · cost projection with verified provider pricing, deployment/rollback docs, readiness checklist (Inc 5) · age bracket at sign-up · JWT lifetime/revocation · bot protection.
