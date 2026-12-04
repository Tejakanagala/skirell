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
3. **Domain:** at your DNS provider add an **A record** `app.yourdomain.com → <server IP>` (wait a few minutes).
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
Open `https://app.yourdomain.com` – Caddy gets the HTTPS certificate automatically.

Create your admin and partner logins:
```bash
docker compose exec app node --disable-warning=ExperimentalWarning scripts/create-user.js 9XXXXXXXXX 'StrongPass123' admin
docker compose exec app node --disable-warning=ExperimentalWarning scripts/create-user.js 9XXXXXXXXX 'StrongPass123' partner artist 1
```
Set up the daily backup: `crontab -e` → `0 3 * * * cd /opt/skirell && ./deploy/backup.sh >> /var/log/skirell-backup.log 2>&1`

## 5. Razorpay webhook
Dashboard → **Settings → Webhooks → Add New Webhook**
* URL: `https://app.yourdomain.com/api/webhooks/razorpay`
* Secret: any long random string → also put it in `.env` as `RAZORPAY_WEBHOOK_SECRET` → `docker compose up -d`
* Events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`

## 6. Go live checklist
- [ ] Test-mode run-through: register → analysis → plan purchase → shop order → clinic booking → consult → PMU (accept + expire).
- [ ] Razorpay KYC approved → generate **Live keys** → update `.env` → `docker compose up -d`; do one real ₹ payment and refund it.
- [ ] Replace sample data with real clinics/doctors/artists/products (see `docs/OPERATIONS.md`) and set `SEED_SAMPLE_DATA=0`.
- [ ] Publish a Privacy Policy + Terms (you store selfies and health-related data – India's DPDP Act applies), plus refund/cancellation policy (Razorpay requires these on the site).
- [ ] Confirm doctors on the platform are licensed for tele-consultation and meet the Telemedicine Practice Guidelines.
