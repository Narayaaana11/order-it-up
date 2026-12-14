# Order It Up — Engineering Roadmap

> **Branch:** `engineering/production-readiness`  
> **Companion doc:** [PRODUCTION_READINESS_MASTER_PLAN.md](PRODUCTION_READINESS_MASTER_PLAN.md)

## Prioritized Backlog

### P0 — Critical Security, Payment Integrity & Data Safety
- **[P0-1] Eliminate hardcoded fallback VPA (`orderitup@icici`) and external QR API (`api.qrserver.com`) in `desktop-ui/src/lib/printer/web-print.ts`.** Generate UPI QR locally offline only when a merchant VPA is configured.

### P1 — Core Verification & Build/Test Blockers
- **[P1-1] Fix `apps/cloud-api` TypeScript error (`TS2345` at `src/index.ts:651`)** by aligning `Claims.branch` in `apps/cloud-api/src/routes/pos-parity.ts` with `JWTPayload.branch`.
- **[P1-2] Resolve `test:browser-receipts` 18/56 failures** so `npm run test:release-regressions` and `npm test` (`pretest` + 142 suites) pass cleanly.
- **[P1-3] Complete full 142-suite `run-all-tests.cjs` baseline** and remediate any failing suites discovered.

### P2 — Reliability, Performance & Security Hardening
- **[P2-1] Keep `authRateLimit` active by default** (`main/middleware/security.ts`) unless explicitly disabled in test mode.
- **[P2-2] Consolidate N+1 loyalty queries** in `main/routes/bills.ts` (`addBillLoyaltyFields`) and product tag queries in `main/routes/orders.ts` (`syncCustomerTagCounts`).

### P3 — Maintainability & Code Quality
- **[P3-1] Fix `react-hooks/set-state-in-effect` and unused variable warnings** in `desktop-ui/src/`.
- **[P3-2] Reduce `@typescript-eslint/no-explicit-any` warnings** on core API boundaries.

### P4 — Release & Infrastructure Milestones (Requires External Secrets/Hardware)
- **[P4-1] Apply D1 baseline reconciliation** on staging (`CLOUD_D1_BASELINE_RECONCILIATION.md`).
- **[P4-2] Configure Windows/macOS signing secrets** and verify signed installer + auto-update channel.
- **[P4-3] Live Razorpay & thermal hardware certification.**
