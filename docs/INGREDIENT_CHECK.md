# Ingredient Check ("Know What's Inside") – engineering notes

Status: **Increment 1 of 5 is built and tested locally.** Nothing here is deployed. See *Roadmap* and *Known limitations* – several requirements are deliberately **not** done yet.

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
Camera, photo upload and barcode tiles are visible but marked *Next update* (not implemented).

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
Planned (not built): `/ingredients/extract` (label photo), `/products/barcode/:code`, `/ingredients/compatibility`, `/api/staff/ingredient-*` admin endpoints.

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
npm test                       # 36 tests, no network, no paid API
```
Rollback of a release: redeploy the previous code, restore the database backup taken before deploy (`deploy/backup.sh`). Because migrations are additive, the old code simply ignores the `ic_*` tables, so *code-only* rollback is safe without running `down`.

## 8. Known limitations and unresolved risks (read before production)
1. **No reviewed ingredient evidence exists yet.** Real data must come from licensed/official sources (e.g. EU CosIng, SCCS opinions) **after checking each source's licence, attribution and commercial-reuse terms** – not yet done – and every safety rule needs qualified professional review before `active=1`.
2. **Camera/photo OCR, barcode scan, external product database, AI extraction/explanation, cost service, spending limits, admin dashboard, alerts and integrations (My Plan, Shop display, Consultation sharing, "check with routine") are NOT built yet** (Increments 2–4). The UI marks them as upcoming.
3. Under-18 protection relies on a **client-declared** flag; Skirell collects no age. Recommend an age bracket at sign-up (a data-protection decision for you).
4. JWT in `localStorage` (XSS-exposed if a script bug ever appears; mitigated by CSP) and 30-day non-revocable tokens: recommend shorter expiry / refresh tokens before launch.
5. Ingredient lists of shop products are staff-entered ("retailer-entered", unverified) and say so.
6. SQLite is single-writer; fine for a pilot, not for horizontal scale. No load test has been run, so **no concurrency claims are made**.
7. Guest limits are best-effort (a determined user can use many IPs). Bot protection (CAPTCHA/Turnstile) is not integrated.
8. Indian DPDP Act and cosmetics-regulation obligations have **not** been reviewed by a lawyer; no compliance is claimed.
9. Security events are stored but no alerting pipeline exists yet.
