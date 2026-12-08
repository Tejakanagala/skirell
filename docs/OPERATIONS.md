# Operations & known limitations

## Accounts & URLs
* **Customer** (app, `/app/`) – self-registers with mobile + OTP.
* **Partner** (`role=partner`, in the customer app → *Clinic Portal*) – linked to one clinic/artist/doctor; accepts/declines PMU requests, completes visits. Created from the back-office onboarding form.
* **Employee** (`/staff/`, email + password) – edits catalogue, prices, offers, ads, onboards partners. **Changes are proposals** that go live only after the Super Admin approves. Order status updates and lead handling apply immediately (but are logged).
* **Super Admin** (`/superadmin/`) – sees every employee submission as a before→after diff, approves/rejects (rejection needs a reason), sees the full activity log, creates/disables employees. Super Admin's own edits apply immediately and are logged.
Staff and customer logins are completely separate (different tokens/endpoints).

## Back office – what employees can manage
Clinics · Online consultants (doctors) · PMU artists & services/prices · Products, stock & prices · Offers & discounts · Brands/sponsored brands · Ads & banners (home/shop, with start/end dates) · Delivery PIN coverage · Skin plan packages & prices · Pricing settings (re-check price, delivery fee, free-delivery threshold) · Orders (status) · Bookings (view) · Partner enquiries from the website.
"Delete" = **deactivate** (hidden from the app, restorable) so old bookings/orders keep working.
Rules for the approval flow: `server/routes/staff.js`; field schemas/validation: `server/staff/resources.js` (add a field there and it appears in the UI, diff view and validation).

## Clinic finder – how it works
* **Origin:** the customer taps *Use my location* (browser GPS, asked only on tap, needs HTTPS) or enters a PIN code. A PIN is turned into coordinates from the `pin_areas` table (back office → *PIN code locations*), then from clinics sharing that PIN, then as an *approximate* area average of the first 3 digits. **The sample PIN coordinates are approximate and only cover the sample cities** – add rows for every PIN you serve (or plug a geocoding API into `geocodePin()` in `server/clinics.js`).
* **Filters:** radius 3 / 5 / 10 km (default 5, straight-line distance) and category. Category chips only list categories that exist among clinics within 10 km. A clinic must have latitude/longitude to appear.
* **Order (single list, same card for everyone, no "sponsored" badges):** first filter by category and radius. Among the eligible clinics, **paid placements go first** – sorted by rating (rounded to 1 decimal) high→low, then review count, then distance; unrated paid clinics last. Everyone else follows nearest first. A paid clinic outside the radius never appears. The "Nearest first" option ignores paid placement.
* **Paid placement:** back office → *Clinics* → "Paid placement until" (a date; blank = none). It is active through that date and never exposed to the app.
* **Ratings** are the average of `clinic_reviews`. There is **no UI yet for customers to post reviews** (the sample reviews are fictional) – add "review after a completed visit" before relying on ratings.
* **Doctors:** each clinic's doctors (back office → *Clinic doctors*) have their own calendar; two customers can book the same time with different doctors. A clinic with no doctors falls back to clinic-level slots.
* **Existing databases** are upgraded automatically at start (new columns, per-doctor slot index, sample clinics enriched). Sample data is flagged and marked "Demo listing" on the details screen; set `SEED_SAMPLE_DATA=0` for production.

## Business rules (all in code, easy to change)
| Rule | Where |
|---|---|
| Package prices/steps, re-check price, delivery fee | **Back office** (needs approval) |
| Slot hold 15 min unpaid; unpaid order stock held 30 min | `server/config.js` |
| PMU artist response window | `PMU_REQUEST_TTL_MIN` |
| Free-cancellation windows (clinic 4 h, consult 2 h, PMU 24 h) | `server/routes/bookings.js` |
| Clinic hours / slot lengths | `server/slots.js` |

## Payments model
* Server creates the Razorpay order from DB amounts; client verifies with signature; webhook is the backup path. Both are idempotent.
* PMU: authorize at request, **capture when the artist accepts**; decline/expiry marks the hold *released* (Razorpay auto-refunds uncaptured auths). If the capture fails after acceptance the booking goes to `charge_failed` and the customer sees *Resolve payment & retry*.
* Cancellations of captured payments trigger a Razorpay refund.

## Backups & restore
`deploy/backup.sh` → `backups/<date>/skirell.db` + `uploads.tgz` (14 days kept). Copy them off the server (Vultr snapshots or object storage). Restore: stop app, replace `data/skirell.db`, start.

## Known limitations / next steps
1. **Skin analysis is a cosmetic estimate.** Without AI it uses the questionnaire + simple image statistics; highlighted areas come from a basic colour/spot detector run in the browser (it can miss spots or flag harmless marks). With `AI_PROVIDER=anthropic` and user consent, Claude writes the report and marks approximate areas – still not a diagnosis. The AI path was verified with a stubbed provider only; test it with a real key before launch.
2. **Reminders** fire only while the app is open/installed. True background push needs Web Push (VAPID) + a service worker – not built.
3. **Video consults** use public `meet.jit.si` links. For production, self-host Jitsi or use a paid video API, and add waiting-room/auth.
4. **SQLite** on one server is fine to start (WAL, backups). For multi-server scale move to Postgres.
5. No bulk/CSV import for products, no courier integration (order status is updated manually), no 2-factor login for staff yet (use strong passwords; consider adding TOTP).
6. Razorpay live behaviour (manual capture for PMU, refunds, webhooks) could only be exercised in mock mode during development – **run the full test-mode checklist** before going live.
7. MSG91 request format should be re-verified against their current docs with a real DLT template.
8. Sample directory data is fictional.
