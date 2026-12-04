# Setup steps (do these after the code is ready)

Order: **1 Razorpay (test)** → **2 OTP provider** → **3 Vultr server** → **4 Deploy** → **5 Webhook** → **6 Go live**.
You can test everything with Razorpay *test mode* before KYC is done.

## 1. Razorpay
1. Sign up at <https://dashboard.razorpay.com>. Test mode works immediately.
2. **Settings → API Keys → Generate Test Key.** Copy *Key Id* (`rzp_test_…`) and *Key Secret* (shown once).
   Put them in `.env` as `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`.
3. Complete business **KYC / activation** (PAN, bank account, business proof) – needed only for live payments; it can take days, so start early.
4. Webhook (after the server is online, step 5).
5. **PMU authorize-then-capture:** the app creates PMU orders with manual capture. In test mode, book a PMU slot and confirm the
   payment shows **Authorized** (not Captured) in Dashboard → Transactions, and becomes **Captured** after the artist accepts.
   If it auto-captures, set *Dashboard → Settings → Payment Capture* to manual/delayed and re-test.
   Uncaptured authorizations are auto-refunded by Razorpay after the dashboard-configured window – keep
   `PMU_REQUEST_TTL_MIN` (default 24 h) **shorter than that window**.

## 2. OTP (SMS) provider – MSG91
SMS in India requires **DLT registration** (legal requirement; takes ~1–3 days).
1. Sign up at msg91.com → complete KYC.
2. Register your entity, a **Sender ID** and an **OTP template** on a DLT portal (MSG91 guides you; the template must contain the OTP variable).
3. In MSG91: create an OTP template → copy **Auth Key** and **Template ID** → `.env`: `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `OTP_PROVIDER=msg91`.
4. Verify the request format in `server/otp.js` against MSG91's current OTP API docs with a real number before launch.
   (Prefer another provider? Replace `deliver()` in `server/otp.js` – it is the only place that sends SMS.)

## 3. Vultr server
1. Create an account at <https://www.vultr.com> and add a payment method.
2. **Deploy → Cloud Compute** → location **Mumbai / Bangalore / Delhi** → image **Ubuntu 24.04** → plan with **≥ 2 GB RAM** → enable *Auto Backups* (recommended) → add your SSH key → Deploy.
3. **Domain (skirell.com):** at the registrar/DNS provider add two **A records** → your Vultr server IP: host `@` (skirell.com) and host `www`. Wait a few minutes (up to an hour). Caddy then gets the HTTPS certificate automatically and redirects `www` to `skirell.com`.
4. SSH in and run:
```bash
ssh root@<server-ip>
apt update && apt -y upgrade
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

## 4. Deploy the app
```bash
git clone https://github.com/Tejakanagala/skirell.git /opt/skirell && cd /opt/skirell
cp .env.example .env
nano .env     # fill: DOMAIN, JWT_SECRET (openssl rand -hex 48), PUBLIC_URL, RAZORPAY_*, OTP_*, MSG91_*
docker compose up -d --build
docker compose logs -f app     # expect: "Skirell listening … payments=razorpay otp=msg91"
```
(Private repo: add a *deploy key* in GitHub → Settings → Deploy keys, or clone with a fine-grained token.)
Open `https://skirell.com` (website). The URLs are:

| URL | What |
|---|---|
| `https://skirell.com/` | Marketing website |
| `https://skirell.com/app/` | Customer app (install to home screen) |
| `https://skirell.com/staff/` | **Employee** back office |
| `https://skirell.com/superadmin/` | **Super Admin** (approvals + activity log) |

Create the back-office logins (email + password, min 10 chars). Employees can also be added later by the Super Admin inside `/superadmin`:
```bash
docker compose exec app node --disable-warning=ExperimentalWarning scripts/create-staff.js you@skirell.com 'LongStrongPassword1' superadmin 'Your Name'
docker compose exec app node --disable-warning=ExperimentalWarning scripts/create-staff.js emp1@skirell.com 'AnotherStrongPass1' employee 'Employee Name'
```
Clinic/artist/doctor *partner* logins (Clinic Portal in the customer app) are created while onboarding them in the back office (optional "Portal login" section on the form).
Set up the daily backup: `crontab -e` → `0 3 * * * cd /opt/skirell && ./deploy/backup.sh >> /var/log/skirell-backup.log 2>&1`

## 4b. AI face reports (optional)
Without this the app uses its built-in estimate. To enable Claude-powered face reports and before/after "what changed" reports:
1. Create an API key at <https://console.anthropic.com> (billing required).
2. In `.env`: `AI_PROVIDER=anthropic`, `ANTHROPIC_API_KEY=…` → `docker compose up -d`.
3. Customers' photos are sent to Anthropic **only if they tick the consent box** on upload. Mention this in your Privacy Policy (the template already does; fill in the placeholders).
4. Cost: each AI report/comparison is one API call with image(s) – the paid re-check price (`Pricing settings` in the back office) should cover it.

## 5. Razorpay webhook
Dashboard → **Settings → Webhooks → Add New Webhook**
* URL: `https://skirell.com/api/webhooks/razorpay`
* Secret: any long random string → also put it in `.env` as `RAZORPAY_WEBHOOK_SECRET` → `docker compose up -d`
* Events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`

## 6. Go live checklist
- [ ] Test-mode run-through: register → analysis → plan purchase → shop order → clinic booking → consult → PMU (accept + expire).
- [ ] Razorpay KYC approved → generate **Live keys** → update `.env` → `docker compose up -d`; do one real ₹ payment and refund it.
- [ ] Replace sample data with real clinics/doctors/artists/products using the **back office** (`/staff`, approved in `/superadmin`) and set `SEED_SAMPLE_DATA=0` (do this before launch; sample records are fictional). Also edit the website text that mentions dermatologists once real ones are onboarded.
- [ ] Fill every highlighted `[placeholder]` in `web/privacy.html`, `terms.html`, `refund.html` and have a lawyer review them.
- [ ] Set prices in back office → *Pricing settings* (re-check price, delivery fee) and *Skin plan packages*.
- [ ] Publish a Privacy Policy + Terms (you store selfies and health-related data – India's DPDP Act applies), plus refund/cancellation policy (Razorpay requires these on the site).
- [ ] Confirm doctors on the platform are licensed for tele-consultation and meet the Telemedicine Practice Guidelines.
