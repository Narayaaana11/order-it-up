# Order It Up — Testing Strategy

> **Status:** Current (verified against `package.json` and `.github/workflows/ci.yml`)

## 1. Test Pyramid & Verification Gates

| Layer | Command | Scope |
|---|---|---|
| **Static & Type Safety** | `npm run lint`, `npm run build`, `npm --prefix landing run lint`, `npx tsc -p apps/cloud-api/tsconfig.json --noEmit` | ESLint (`main/`, `shared/`, `desktop-ui/`, `landing/`) and TypeScript compilation |
| **i18n & Print Kernel** | `npm run i18n:check`, `npm run test:print-kernel`, `npm run test:print-labels` | 8-language parity (2,414 leaf keys), ICU syntax, pure kernel boundary, `desktop-ui` typecheck |
| **Database Integrity** | `npm run audit:db`, `npm run test:schema-health`, `npm run test:upgrade-path` | SQLite `integrity_check`, `foreign_key_check`, v1→v101 migrations, D1 rehearsal (`npm run check:d1-rehearsal`) |
| **Core POS & Compliance** | `npm run test:india-gst`, `npm run test:money-property`, `npm run test:integration-happy`, `npm run test:refunds` | Billing math, fast-check property tests (3,000+ runs), CGST/SGST/IGST, refunds |
| **Security & Authz** | `npm run test:security`, `npm run test:staff-authz`, `npm run test:orders-authz`, `npm run test:phase2` | JWT revocation, PIN rate limiting, IDOR, RBAC matrix |
| **Cloud & Multi-Tenant** | `npm run verify:cloud`, `npm run verify:platform` | 10 Cloud suites, D1 rehearsal, Worker bundle (`check:cloud-worker`), mobile/cloud parity |
| **Electron & Release** | `npm run verify:electron`, `npm run test:release-config`, `npm run verify:release-artifacts` | Electron binary health, release workflow gates, manifest SHA-512 verification |
| **Full Suite** | `npm test` (`pretest` + `scripts/run-all-tests.cjs`) | 2 pretest suites + 142 numbered test suites |
| **Browser / Electron E2E** | `npm run test:e2e:browser`, `npm run test:e2e:electron` | Playwright end-to-end UI workflows |

## 2. Hardware & External Environment Limitations

The following capabilities cannot be fully certified in a headless local CI environment and require targeted staging/hardware verification:
- **Physical ESC/POS Thermal Printers & Cash Drawers:** Automated tests verify ESC/POS byte generation, rasterization, and Windows/network chunking; live paper feed & drawer kick require physical USB/LAN hardware (`FLO_LIVE_PRINT=1`).
- **Live Payment Gateways (Razorpay):** Signature verification, webhook replay, and fail-closed guards are tested with deterministic HMAC fixtures; live capture/refund requires sandbox/production merchant keys.
- **Flutter Mobile (`mobile/`):** Verified statically in `check:mobile-cloud` and in GitHub Actions (`flutter-verify` job); local Windows checkout may lack Android SDK/Flutter SDK.
- **Signed Installers & Auto-Update:** Requires `WINDOWS_CERTIFICATE` / Apple Developer signing secrets in CI.
