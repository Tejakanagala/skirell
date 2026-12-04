# Operations & known limitations

## Accounts
* **Customer** – self-registers with mobile + OTP.
* **Partner** (`role=partner`) – linked to one clinic/artist/doctor; sees that listing's bookings in *Clinic Portal*, accepts/declines PMU requests, marks visits completed.
* **Admin** – sees all bookings and moves shop orders `placed → packed → shipped → delivered`.
Create/promote with `scripts/create-user.js` (see SETUP_STEPS §4).

## Managing the catalogue (clinics, doctors, artists, products, offers)
There is **no admin UI for the catalogue yet**. Data lives in SQLite (`data/skirell.db`). Edit with:
```bash
docker compose exec app node --disable-warning=ExperimentalWarning -e "
const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync('/app/data/skirell.db');
d.prepare('INSERT INTO clinics(name,pin,city,address,description,fee,lat,lng,phone,hours,hue) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
 .run('My Clinic','500081','Hyderabad','Address…','About…',60000,17.44,78.39,'+91…','Mon–Sat 10:00–18:00',280);"
```
Prices are in **paise** (₹600 = 60000). Delivery PIN coverage = `serviceable(prefix)` (first 3 digits of PIN).
The first artist/doctor/clinic IDs are shown in the tables; use them for `partner` accounts.

## Business rules (all in code, easy to change)
| Rule | Where |
|---|---|
| Package prices/steps | `server/routine.js` (`PACKAGES`) |
| Delivery fee ₹49, free above ₹499 | `server/routes/shop.js` |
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
1. **Skin analysis is heuristic.** It uses questionnaire answers + simple image statistics (brightness/shine/texture/redness), not a clinical model. To upgrade, replace `analyse()` in `server/skin.js` with a vision model/vendor; the API shape can stay.
2. **Reminders** fire only while the app is open/installed. True background push needs Web Push (VAPID) + a service worker – not built.
3. **Video consults** use public `meet.jit.si` links. For production, self-host Jitsi or use a paid video API, and add waiting-room/auth.
4. **SQLite** on one server is fine to start (WAL, backups). For multi-server scale move to Postgres.
5. **No catalogue/admin UI** for clinics, products and offers (see above), no inventory import, no courier integration (order status is manual).
6. Razorpay live behaviour (manual capture for PMU, refunds, webhooks) could only be exercised in mock mode during development – **run the full test-mode checklist** before going live.
7. MSG91 request format should be re-verified against their current docs with a real DLT template.
8. Sample directory data is fictional.
