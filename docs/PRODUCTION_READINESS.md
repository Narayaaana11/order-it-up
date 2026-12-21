# Order It Up — Production Readiness Assessment

> **Status:** Baseline Assessment (Not yet cleared for production release)  
> **Companion doc:** [PRODUCTION_STATUS.md](PRODUCTION_STATUS.md)

## 1. Baseline Verification Results (Current Checkout)

| Check | Status | Notes |
|---|---|---|
| `npm run build` | PASS | Backend TypeScript (`main/`, `shared/`) compiled to `dist/` |
| `npm run build:frontend` | PASS | Next.js 16 static export (`desktop-ui/out/`, 35 routes) |
| `npm run lint` | PASS (with warnings) | 0 errors; 1,582 backend warnings, 212 frontend warnings |
| `npm --prefix landing run lint` | PASS | 0 errors |
| `npx tsc -p apps/cloud-api/tsconfig.json --noEmit` | **PASS** (fixed) | Aligned `Claims.branch` nullability in `apps/cloud-api/src/routes/pos-parity.ts` |
| `npm run check:cloud-worker` | PASS | Wrangler dry-run bundle: `683.50 KiB` (`135.00 KiB` gzip) |
| `npm run verify:cloud` | PASS | All 10 Cloud verification suites passed |
| `npm run verify:platform` | PASS | Release inputs (47/47), D1 rehearsal (8/8), Cloud (10/10), release gates, mobile parity (49 endpoints), Worker bundle |
| `npm run check:backend-parity` | PASS | Single canonical Cloudflare backend (`apps/cloud-api/`) verified |
| `npm run i18n:check` | PASS | 8 languages, 2,414 leaf keys, print labels, `desktop-ui` `tsc --noEmit` |
| `npm run audit:db` | PASS | `order-it-up.db` (v101) and `oiu.db` (v89) clean |
| `npm run verify:electron` | PASS | Electron runtime verified |
| `npm run pretest` (`test:payment-methods-split` + 10 `test:release-regressions` suites) | **PASS** (fixed) | Fixed `test:browser-receipts` (56/56), `test:payment-modal-currency-adapter`, and `test:auth-print-bootstrap-race` |
| `npm test` (`pretest` + 142 suites in `scripts/run-all-tests.cjs`) | **PASS (142/142)** | Fixed `test:titlebar-window-options`, `test:first-run`, `test:auth-ui-deterministic`, `test:print-parity` (494/494), and `test:ui-regressions-621-623-626` |
| `main/index.ts` packaged `NODE_ENV=production` | **PASS** | Ensures `authRateLimit`, `checkRateLimit`, and production payment-provider guards stay active in packaged Electron builds |

## 2. Go / No-Go Blockers

### Code Blockers Resolved in `engineering/production-readiness`
1. Fixed `npm run pretest` (`test:browser-receipts` 56/56, `test:payment-modal-currency-adapter`, `test:auth-print-bootstrap-race`).
2. Fixed `apps/cloud-api` TypeScript `TS2345` error (`Claims.branch`).
3. Removed external `api.qrserver.com` call and hardcoded `orderitup@icici` fallback VPA in `desktop-ui/src/lib/printer/web-print.ts` (replaced with local `qrcode` generation when merchant VPA is configured).
4. Consolidated N+1 loyalty queries in `main/routes/bills.ts` and product tag queries in `main/routes/orders.ts`.

### Operational / Infrastructure Prerequisites (External to Repo)
1. Remote Cloudflare D1 reconciliation (`0001`–`0031`) and backup verification.
2. Provisioning production secrets (`JWT_SECRET`, `OIU_ADMIN_JWT_SECRET`, Razorpay keys/webhook secrets).
3. Code-signing certificates (`WINDOWS_CERTIFICATE`, macOS notarization) for desktop installers.
4. Physical Android APK device testing and thermal printer hardware certification.
