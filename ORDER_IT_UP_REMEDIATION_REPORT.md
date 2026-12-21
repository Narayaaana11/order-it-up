# Order It Up — Master Repository Remediation Report

**Date:** 2026-12-21  
**Scope:** Full-repository security, architecture, CI/CD, AI/quota, payment/QR, test suite, and database/documentation remediation.

---

## 1. Audit Findings & Remediation Matrix

| Finding | Original Severity | Fix Implemented | Files Changed | Regression Test | Validation |
|---|---|---|---|---|---|
| Exposed Android signing credentials & release keystores on disk | CRITICAL | Removed `deployment-private/android-signing.env`, `deployment-private/orderitup-react-release.jks`, `order-it-up-react-apk/android/release-keystore.jks`, and previously signed release APKs from disk; hardened `.gitignore` rules to ignore `*.jks`, `*.keystore`, `key.properties`, and `android-signing.env`; verified git history has zero committed keystores. | `.gitignore`, `order-it-up-react-apk/.gitignore`, `order-it-up-react-apk/android/.gitignore` | `tests/challenger-build-audit.test.cjs` (bundle secret scan) | FIXED AND VERIFIED |
| Raw Cloud AI provider API keys stored in D1 `cloud_settings` JSON (plus schema mismatch `value_json` vs `value`) | CRITICAL | Implemented Web Crypto AES-256-GCM encryption (`enc:v1:<iv>:<cipher>`) with HKDF-SHA-256 derived from `AI_CREDENTIALS_ENCRYPTION_KEY` / `ENCRYPTION_KEY`; fixed `cloud_settings` column to `value`; failed closed (`503 AI_ENCRYPTION_KEY_MISSING`) when encryption key is unset; masked responses (`api_key_masked`) and restricted `/api/ai/config` & `/api/ai/test-connection` to `owner`/`manager`. | `apps/cloud-api/src/routes/ai-parity.ts`, `apps/cloud-api/src/routes/pairing.ts`, `apps/cloud-api/wrangler.toml` | `tests/ai-remediation-regression.test.ts` | FIXED AND VERIFIED |
| Fail-open AI budget enforcement in `enforceCloudAiBudget()` & `main/routes/ai.ts` | CRITICAL | Replaced fail-open `catch { return { allowed: true } }` in `enforceCloudAiBudget()` with fail-closed `503 AI_BUDGET_UNAVAILABLE` on DB error or missing HQ tables; added explicit `budgetConfigured` state; made `checkAiRateAndQuota` in `main/routes/ai.ts` fail closed (`503`) on DB error. | `apps/cloud-api/src/routes/ai-parity.ts`, `main/routes/ai.ts` | `tests/ai-remediation-regression.test.ts` | FIXED AND VERIFIED |
| Inconsistent AI rate limiting & quota enforcement across endpoints | HIGH | Added centralized `enforceCloudAiAccess()` (D1/sliding-window rate limit + `enforceCloudAiBudget()`) across `/api/ai/ask`, `/api/ai/test-connection`, `/api/ai/dish-sommelier`, `/api/ai/waiter-chat`, `/api/ai/voice-order`, `/api/ai/menu/generate-copy`, `/api/ai/reviews/draft-reply`; applied `checkAiRateAndQuota` to all generative/conversational endpoints in `main/routes/ai.ts`. | `apps/cloud-api/src/routes/ai-parity.ts`, `main/routes/ai.ts` | `tests/ai-remediation-regression.test.ts`, `tests/ai-security.test.ts` | FIXED AND VERIFIED |
| Stubbed STT & unverified AI capability claims | MEDIUM | Changed `POST /api/ai/speech/transcribe` from fake `200 OK` to explicit `501 Not Implemented`; added explicit capability flags on Cloud `/api/ai/ask` (`copilot_tools_supported: false`), `/api/ai/voice-order` (`speech_to_text: false`), and `/api/ai/invoice-ocr` (`ocr_image_vision: false`). | `main/routes/ai.ts`, `apps/cloud-api/src/routes/ai-parity.ts` | `tests/ai-remediation-regression.test.ts`, `tests/ai-e2e-routes.test.ts` | FIXED AND VERIFIED |
| Missing `mobile/` Flutter directory referenced by CI, release workflow, and parity script | HIGH | Standardized on the maintained React/Capacitor Android architecture (`order-it-up-react-apk/` + `desktop-ui/`); updated `.github/workflows/ci.yml`, `.github/workflows/mobile-release.yml`, `scripts/package-release-apk.ps1`, and `scripts/check-mobile-cloud-parity.cjs`. | `.github/workflows/ci.yml`, `.github/workflows/mobile-release.yml`, `scripts/package-release-apk.ps1`, `scripts/check-mobile-cloud-parity.cjs` | `npm run check:mobile-cloud` (44 endpoints verified) | FIXED AND VERIFIED (local CI script verified; GitHub Actions Android APK build not executed locally) |
| Unsafe UPI VPA fallback `orderitup@icici` in `main/routes/bills.ts` | HIGH | Removed `orderitup@icici` fallback from `POST /api/bills/qr-slip` and `GET /api/bills/:id/upi-qr`; added `resolveConfiguredMerchantVpa()` returning `400 UPI_VPA_NOT_CONFIGURED` or `400 UPI_VPA_INVALID` without generating a misleading QR. | `main/routes/bills.ts` | `tests/upi-qr-validation.test.ts` | FIXED AND VERIFIED |
| External QR generation dependency (`api.qrserver.com`) in `CloudOperationsWorkspace.tsx` | MEDIUM | Replaced `api.qrserver.com` image URL with local client-side `QRCode.toDataURL()` generation using `qrcode` in `landing/`. | `landing/src/components/dashboard/CloudOperationsWorkspace.tsx`, `landing/package.json`, `landing/package-lock.json` | `npm --prefix landing run build`, `npm --prefix landing run lint` | FIXED AND VERIFIED |
| `apps/cloud-api` TypeScript compilation errors (11 errors) & `FounderAdminView.tsx` missing `ShieldCheck` import | HIGH | Fixed null-safety, duplicate key, `Set<string>` inference, and `BatchSyncEvent['type']` union (`'ai.usage'`) in `apps/cloud-api`; added `ShieldCheck` import in `FounderAdminView.tsx`. | `apps/cloud-api/src/index.ts`, `apps/cloud-api/src/routes/mobile-compat.ts`, `apps/cloud-api/src/routes/operations.ts`, `apps/cloud-api/src/routes/pos-parity.ts`, `shared/cloud-types.ts`, `landing/src/components/dashboard/FounderAdminView.tsx` | `npx tsc -p apps/cloud-api/tsconfig.json --noEmit`, `npm --prefix landing run build` | FIXED AND VERIFIED |
| Stale tests (`landing-page-e2e.test.cjs`, `landing-dashboard-m3.test.cjs`, `challenger-build-audit.test.cjs`) | MEDIUM | Updated paths from removed `frontend/` to `desktop-ui/` and `landing/`; aligned `FounderAdminView` heading assertion (`Audited account and subscription actions`); verified all 34 `desktop-ui/out` routes and `landing/out` static export. | `tests/landing-page-e2e.test.cjs`, `tests/landing-dashboard-m3.test.cjs`, `tests/challenger-build-audit.test.cjs` | `node --test tests/landing-page-e2e.test.cjs`, `node --test tests/landing-dashboard-m3.test.cjs`, `node tests/challenger-build-audit.test.cjs` | FIXED AND VERIFIED |
| Stale database schema version docs (`v89`, `v99`, `0027`, `0031`) | LOW | Updated docs to match actual registries: SQLite `v1`–`v101` (`main/db.ts`) and Cloud D1 `0001`–`0037` (`apps/cloud-api/migrations/`), and React/Capacitor Android (`order-it-up-react-apk/`). | `docs/README.md`, `docs/ARCHITECTURE_AND_TEAM_GUIDE.md`, `docs/ENGINEERING_AUDIT.md`, `docs/PRODUCTION_READINESS.md`, `docs/PRODUCTION_STATUS.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/TESTING_STRATEGY.md` | `npm run audit:db`, `npm run check:cloud-release`, `npm run check:d1-rehearsal` | FIXED AND VERIFIED |

---

## 2. Complete List of Changed & Added Files

### Modified
- `.github/workflows/ci.yml`
- `.github/workflows/mobile-release.yml`
- `.gitignore`
- `apps/cloud-api/src/index.ts`
- `apps/cloud-api/src/routes/ai-parity.ts`
- `apps/cloud-api/src/routes/mobile-compat.ts`
- `apps/cloud-api/src/routes/operations.ts`
- `apps/cloud-api/src/routes/pairing.ts`
- `apps/cloud-api/src/routes/pos-parity.ts`
- `apps/cloud-api/wrangler.toml`
- `docs/ARCHITECTURE_AND_TEAM_GUIDE.md`
- `docs/ENGINEERING_AUDIT.md`
- `docs/PRODUCTION_READINESS.md`
- `docs/PRODUCTION_STATUS.md`
- `docs/README.md`
- `docs/SYSTEM_ARCHITECTURE.md`
- `docs/TESTING_STRATEGY.md`
- `landing/package.json`
- `landing/package-lock.json`
- `landing/src/components/dashboard/CloudOperationsWorkspace.tsx`
- `landing/src/components/dashboard/FounderAdminView.tsx`
- `main/routes/ai.ts`
- `main/routes/bills.ts`
- `order-it-up-react-apk/.gitignore`
- `order-it-up-react-apk/android/.gitignore`
- `scripts/check-mobile-cloud-parity.cjs`
- `scripts/package-release-apk.ps1`
- `shared/cloud-types.ts`
- `tests/ai-remediation-regression.test.ts`
- `tests/challenger-build-audit.test.cjs`
- `tests/landing-dashboard-m3.test.cjs`
- `tests/landing-page-e2e.test.cjs`

### Added
- `tests/upi-qr-validation.test.ts`
- `ORDER_IT_UP_REMEDIATION_REPORT.md`
- `ORDER_IT_UP_SECURITY_AUDIT.md`
- `ORDER_IT_UP_TEST_RESULTS.md`
- `ORDER_IT_UP_DEPLOYMENT_CHECKLIST.md`

### Removed from Disk (Untracked Signing Artifacts)
- `deployment-private/android-signing.env`
- `deployment-private/orderitup-react-release.jks`
- `order-it-up-react-apk/android/release-keystore.jks`
- `order-it-up-react-apk/android/app/build/outputs/apk/release/app-release.apk`
- `release/mobile/order-it-up.apk`

---

## 3. Remaining Blockers & Risks
1. **Android Keystore Rotation Required:** Previously generated signing keystore/credentials on disk must be treated as compromised and rotated before any production APK distribution (see `ORDER_IT_UP_SECURITY_AUDIT.md`).
2. **Production Cloudflare Worker Secret:** `AI_CREDENTIALS_ENCRYPTION_KEY` must be provisioned via `wrangler secret put AI_CREDENTIALS_ENCRYPTION_KEY` in production/staging before organizations save OpenRouter keys in Cloud AI settings.
3. **External Archive Outside Repo:** `d:\narayana\order-it-up-clean.zip` (outside the git repository) was open in the user's editor; verify it does not contain legacy signing artifacts before sharing.
4. **Live Environment & Device Validation:** Live Cloudflare D1/Worker deployment, live Capacitor Android APK build on hardware, and full Playwright browser E2E against a running server were not executed in this offline workspace.
