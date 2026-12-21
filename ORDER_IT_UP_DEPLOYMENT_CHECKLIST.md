# Order It Up — Production Deployment Checklist

**Date:** 2026-12-21

---

## 1. Secret Provisioning & Rotation (Before Deploy)
- [ ] **Rotate Android Signing Keystore:** Generate a new `.jks` keystore outside the repo and update GitHub Secrets:
  - `MOBILE_ANDROID_KEYSTORE_BASE64`
  - `MOBILE_ANDROID_STORE_PASSWORD`
  - `MOBILE_ANDROID_KEY_ALIAS`
  - `MOBILE_ANDROID_KEY_PASSWORD`
- [ ] **Provision Cloud AI Encryption Key** on Cloudflare Worker (`apps/cloud-api`):
  ```bash
  npx wrangler secret put AI_CREDENTIALS_ENCRYPTION_KEY
  ```
  *(Use a high-entropy 32+ character secret; separate per environment `production` and `staging`.)*
- [ ] **Verify Existing Worker Secrets:** `JWT_SECRET`, `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD_HASH`, `PLATFORM_ADMIN_JWT_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `ARCHIVE_S3_ACCESS_KEY_ID`, `ARCHIVE_S3_SECRET_ACCESS_KEY`.

---

## 2. Database & Migration Gates
- [ ] Backup production Cloudflare D1 database before applying any pending migrations (`0001`–`0037`).
- [ ] Run `npm run check:cloud-release` and `npm run check:d1-rehearsal`.
- [ ] Apply D1 migrations: `npm --prefix apps/cloud-api run d1:migrate:remote` (only after backup verification).
- [ ] Verify local desktop POS databases auto-migrate cleanly to SQLite `v101` (pre-migration backups created automatically by `main/db.ts`).

---

## 3. Build & Release Gates
- [ ] `npm run lint` and `npm --prefix landing run lint`
- [ ] `npx tsc -p apps/cloud-api/tsconfig.json --noEmit`
- [ ] `npm run check:cloud-worker`
- [ ] `npm run verify:cloud`
- [ ] `npm run check:mobile-cloud`
- [ ] `npm run build && npm run build:frontend && npm --prefix landing run build`
- [ ] `node tests/challenger-build-audit.test.cjs`
- [ ] `node --test tests/landing-page-e2e.test.cjs && node --test tests/landing-dashboard-m3.test.cjs`
- [ ] `node tests/run-electron-node-test.cjs tests/ai-remediation-regression.test.ts`
- [ ] `node tests/run-electron-node-test.cjs tests/upi-qr-validation.test.ts`

---

## 4. Post-Deploy Smoke Checks
- [ ] Verify `GET /api/health` and `GET /api/ready` on Cloud API.
- [ ] Verify `POST /api/ai/config` encrypts OpenRouter key and `GET /api/ai/config` returns masked key only.
- [ ] Verify `GET /api/bills/:id/upi-qr` rejects unconfigured VPA (`400 UPI_VPA_NOT_CONFIGURED`) and succeeds once merchant VPA is configured in Settings.
- [ ] Verify Table QR modal in Cloud Portal renders QR locally without requests to `api.qrserver.com`.
