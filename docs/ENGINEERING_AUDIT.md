# Order It Up — Engineering Audit

> **Status:** Phase 1 & 2 Baseline Audit  
> **Branch:** `engineering/production-readiness`

## 1. Executive Summary

Order It Up has a mature, well-tested core across Electron (`main/`), Next.js (`desktop-ui/`), Cloudflare Workers/D1 (`apps/cloud-api/`), Marketing/Portal (`landing/`), and React/Capacitor Android (`order-it-up-react-apk/`). Core POS billing, Indian GST, KDS WebSockets, SQLite WAL migrations (`v1`–`v101`), and Cloud D1 migrations (`0001`–`0037`) are backed by extensive automated tests.

However, baseline verification immediately surfaced **concrete defects** that must be resolved before commercial production release, alongside documentation drift and external infrastructure prerequisites.

## 2. Audit Findings by Layer

### [AUD-01] `npm test` Fails in `pretest` (`test:browser-receipts` 18/56 Failures)
- **Severity:** High (P1)
- **Category:** Reliability / Testing / UX
- **Affected files:** [web-print.ts](file:///d:/narayana/order-it-up/desktop-ui/src/lib/printer/web-print.ts), [browser-receipts.test.ts](file:///d:/narayana/order-it-up/tests/browser-receipts.test.ts)
- **Root cause:** `web-print.ts` was updated to the Stitch 58mm/80mm HTML layout (`<div class="meta-row">`, `<span class="text-muted">`, CSS changes), while `tests/browser-receipts.test.ts` still asserts legacy HTML structure (`<strong>رسید #</strong>`, `<th>اقلام</th>`, `<strong>جمع کل</strong>`, etc.). Because `pretest` runs `test:release-regressions` which includes `test:browser-receipts`, `npm test` exits 1 before `scripts/run-all-tests.cjs` even executes.
- **Recommended solution:** Audit `web-print.ts` vs `tests/browser-receipts.test.ts` to verify all semantic labels, RTL bidi styles, and locale formatting are genuinely preserved in the Stitch template, and update the test assertions (or fix any missing CSS/label regressions in `web-print.ts`) so `test:browser-receipts` passes 56/56.
- **Verification method:** `npm run test:browser-receipts` and `npm run test:release-regressions` exit 0.

### [AUD-02] `apps/cloud-api` TypeScript Compilation Fails (`TS2345`)
- **Severity:** High (P1)
- **Category:** Maintainability / Architecture
- **Affected files:** [pos-parity.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/routes/pos-parity.ts#L4-L14), [index.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/index.ts#L651)
- **Root cause:** `Claims.branch` in `pos-parity.ts` is typed as `string | undefined`, which is incompatible with `JWTPayload.branch?: string | null` from `apps/cloud-api/src/auth.ts`.
- **Recommended solution:** Align `Claims.branch` to `string | null | undefined` in `pos-parity.ts`.
- **Verification method:** `npx tsc -p apps/cloud-api/tsconfig.json --noEmit` exits 0.

### [AUD-03] External QR API Call & Hardcoded Default VPA in Browser Receipt Print
- **Severity:** High (P0/P1)
- **Category:** Security / Payment Integrity / Offline-First
- **Affected files:** [web-print.ts](file:///d:/narayana/order-it-up/desktop-ui/src/lib/printer/web-print.ts#L444-L463)
- **Root cause:** `generateBillHtml` defaults `upiVpa` to `'orderitup@icici'` and falls back to `https://api.qrserver.com/v1/create-qr-code/` when `upiQrDataUrl` is not provided.
- **Recommended solution:** Only render the UPI QR block when a merchant VPA is explicitly configured, and generate the QR data URL offline using the local `qrcode` dependency.
- **Verification method:** Unit test asserting zero external `api.qrserver.com` URLs and zero hardcoded `orderitup@icici` fallback.

### [AUD-04] Documentation Drift (`frontend/` vs `desktop-ui/` in `AGENTS.md`)
- **Severity:** Low (P3)
- **Category:** Maintainability
- **Affected files:** [AGENTS.md](file:///d:/narayana/order-it-up/AGENTS.md)
- **Root cause:** `AGENTS.md` references `frontend/` in several places, whereas the active Next.js renderer lives in `desktop-ui/`.
- **Recommended solution:** Note the `desktop-ui/` path in documentation (preserving `AGENTS.md` invariants).
- **Verification method:** `git diff --check` and markdown link verification.

### [AUD-05] `authRateLimit` Disabled Outside `NODE_ENV=production`
- **Severity:** Medium (P2)
- **Category:** Security
- **Affected files:** [security.ts](file:///d:/narayana/order-it-up/main/middleware/security.ts#L86-L97)
- **Root cause:** `authRateLimit` short-circuits when `NODE_ENV !== 'production'`, leaving local/unpacked runs without brute-force protection on auth endpoints.
- **Recommended solution:** Enforce `authRateLimit` by default and gate test-only bypass behind an explicit test environment flag.
- **Verification method:** `npm run test:security` and `npm run test:phase2`.

### [AUD-06] Synchronous N+1 Loyalty & Tag Queries on Hot Order/Bill Paths
- **Severity:** Medium (P2)
- **Category:** Performance
- **Affected files:** [bills.ts](file:///d:/narayana/order-it-up/main/routes/bills.ts#L51-L78), [orders.ts](file:///d:/narayana/order-it-up/main/routes/orders.ts#L89-L105)
- **Root cause:** `addBillLoyaltyFields` runs 4 SQLite queries per bill; `syncCustomerTagCounts` runs 1 query per order item.
- **Recommended solution:** Consolidate into aggregated/batched queries.
- **Verification method:** `npm run test:integration-loyalty` and `npm run test:integration-happy`.

### [AUD-07] High ESLint Warning Volume (`1,582` Backend, `212` Frontend)
- **Severity:** Low (P3)
- **Category:** Maintainability
- **Affected files:** `main/**/*.ts`, `desktop-ui/src/**/*.{ts,tsx}`
- **Root cause:** Accumulating `no-explicit-any`, `no-unused-vars`, and `react-hooks/set-state-in-effect` warnings.
- **Recommended solution:** Address `react-hooks/set-state-in-effect` and unused vars in active modules incrementally without breaking working behavior.
- **Verification method:** `npm run lint` exits 0 with reduced warning count.
