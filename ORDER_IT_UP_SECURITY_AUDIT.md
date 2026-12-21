# Order It Up — Security Audit & Credential Rotation Guide

**Date:** 2026-12-21

---

## 1. Security Remediations Implemented

### 1.1 Android Signing Credentials
- **Exposure Found:** Untracked keystore and signing environment files existed on disk (`deployment-private/android-signing.env`, `deployment-private/orderitup-react-release.jks`, `order-it-up-react-apk/android/release-keystore.jks`) along with release APKs (`order-it-up-react-apk/android/app/build/outputs/apk/release/app-release.apk`, `release/mobile/order-it-up.apk`).
- **Git History Check:** `git log --all --stat -- "*.jks" "*.keystore" "*key.properties*" "*android-signing*"` returned zero commits; credentials were not committed to git history.
- **Remediation:**
  - Deleted all signing files and previously signed release APKs from disk.
  - Hardened `.gitignore`, `order-it-up-react-apk/.gitignore`, and `order-it-up-react-apk/android/.gitignore` to block `*.jks`, `*.keystore`, `key.properties`, `android-signing.env`, `*.signing.env`, and `google-services.json`.
  - Updated `.github/workflows/mobile-release.yml` and `scripts/package-release-apk.ps1` to require `OIU_ANDROID_KEYSTORE_*` / `MOBILE_ANDROID_*` secrets/env vars at runtime, decoding CI keystores only into `${{ runner.temp }}` with a `trap` cleanup.

### 1.2 Mandatory Keystore Rotation Instructions
Because the previous Android release keystore and signing environment existed on disk, treat them as **compromised**:
1. Generate a brand-new upload/release keystore outside the repository directory:
   ```bash
   keytool -genkeypair -v -keystore ~/secure-keys/orderitup-release-v2.jks -alias orderitup-release -keyalg RSA -keysize 4096 -validity 10000
   ```
2. Base64-encode the new `.jks` file and update GitHub Actions repository secrets:
   - `MOBILE_ANDROID_KEYSTORE_BASE64`
   - `MOBILE_ANDROID_STORE_PASSWORD`
   - `MOBILE_ANDROID_KEY_ALIAS`
   - `MOBILE_ANDROID_KEY_PASSWORD`
3. If the old key was registered with Google Play App Signing, initiate an upload key reset in Google Play Console before publishing updates.

### 1.3 Cloud AI API Credentials (`apps/cloud-api/src/routes/ai-parity.ts`)
- **Previous State:** Stored raw `apiKey` inside `cloud_settings.value_json` (and queried wrong column `value_json` instead of `value`).
- **Remediation:**
  - Encrypted API keys server-side using Web Crypto **AES-256-GCM** with **HKDF-SHA-256** key derivation from `AI_CREDENTIALS_ENCRYPTION_KEY` (or `ENCRYPTION_KEY`).
  - Persists only `encryptedApiKey` (`enc:v1:<iv_b64>:<cipher_b64>`) in `cloud_settings.value`.
  - Fails closed with HTTP `503 AI_ENCRYPTION_KEY_MISSING` if an admin attempts to save an API key without `AI_CREDENTIALS_ENCRYPTION_KEY` configured.
  - Masks API keys (`api_key_masked`) in `GET` and `POST` responses; never logs or returns plaintext keys.
  - Tightened `/api/ai/config` and `/api/ai/test-connection` RBAC from `owner/manager/cashier` to `owner/manager` only.

### 1.4 AI Budget Enforcement & Rate Limiting
- **Previous State:** `enforceCloudAiBudget()` in `apps/cloud-api/src/routes/ai-parity.ts` and `checkAiRateAndQuota()` in `main/routes/ai.ts` both caught DB errors and silently allowed requests (fail-open).
- **Remediation:**
  - `enforceCloudAiBudget()` now returns `503 AI_BUDGET_UNAVAILABLE` if `ai_providers`, `ai_tenant_budgets`, or `ai_usage_daily` queries fail or tables are missing.
  - Explicitly distinguishes unconfigured tenant budgets (`budgetConfigured: false`), disabled providers (`503 AI_PROVIDER_DISABLED`), and exceeded caps (`429 AI_BUDGET_EXCEEDED`).
  - Centralized `enforceCloudAiAccess()` combines D1/sliding-window rate limiting (`30 req/min/org`) with `enforceCloudAiBudget()` across all generative/conversational Cloud AI endpoints.
  - `main/routes/ai.ts` `checkAiRateAndQuota()` now fails closed (`503`) on DB errors and covers `/ai/ask`, `/ai/test-connection`, `/ai/menu/generate-copy`, `/ai/reviews/draft-reply`, `/ai/whatsapp-order-assistant`, `/ai/voice-order`, `/ai/dish-sommelier`, and `/ai/waiter-chat`.

### 1.5 Payment & QR Privacy
- **UPI VPA:** Removed hardcoded `orderitup@icici` fallback in `main/routes/bills.ts`; missing or invalid merchant VPAs return `400 UPI_VPA_NOT_CONFIGURED` / `400 UPI_VPA_INVALID` without generating a QR.
- **Local QR Rendering:** Removed `https://api.qrserver.com/v1/create-qr-code/` from `landing/src/components/dashboard/CloudOperationsWorkspace.tsx`; table QR capability URLs are now rendered locally in-browser via `qrcode` without leaking signed capability URLs to third-party servers.
