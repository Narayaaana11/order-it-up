# Order It Up — Security Audit

> **Status:** Current baseline audit (verified against code & test suites)  
> **Related docs:** [SECURITY_BOOTSTRAP_AND_WEBHOOKS.md](SECURITY_BOOTSTRAP_AND_WEBHOOKS.md)

## 1. Existing Security Controls Verified

- **Local Express Auth (`main/server.ts`, `main/routes/auth.ts`, `main/middleware/security.ts`):**
  - JWT secret is auto-generated via `crypto.randomBytes(32)` and persisted in SQLite `settings` (refuses to operate with a static fallback if DB is unavailable).
  - Token revocation (`revoked_tokens` table + in-memory cache) fails closed on DB errors (`isTokenRevoked` returns `true`).
  - Stale token rejection (`isTokenStale`) compares JWT `iat` against `users.tokens_valid_after` on password/PIN change.
  - Short-lived `userAuthCache` (30s TTL) with `fresh: true` bypass on KDS/kitchen/order-item routes.
  - IDOR protection on `/api/orders` for `server` role (`tests/security-hardening.test.ts` verified).
- **Electron IPC (`main/ipc.ts`, `main/preload.ts`):**
  - `isTrustedSender` restricts IPC to `http://localhost:` / `http://127.0.0.1:`.
  - Sensitive settings keys (`jwt_secret`, `cloud_api_key`, `cloud_terminal_token`, etc.) are masked in `get-settings`.
  - `set-setting` restricts writes to `ALLOWED_IPC_KEYS`.
- **Cloud Edge Worker (`apps/cloud-api/src/auth.ts`, `apps/cloud-api/src/index.ts`):**
  - Passwords hashed with `scrypt` (`N=16384, r=8, p=1`, 16-byte random salt) and constant-time comparison (`timingSafeEqual`). Legacy SHA-256 hashes trigger automatic rehash on login.
  - Production/staging CORS requires explicit `FRONTEND_ORIGIN` allowlist (no wildcard).
  - Central Platform Admin uses separate `OIU_ADMIN_JWT_SECRET` and `OIU_ADMIN_BOOTSTRAP_PASSWORD_HASH` (`main/admin/auth.ts`).
  - Guest & subscription Razorpay webhooks verify HMAC-SHA256 signatures and replay idempotency (`tests/cloud-guest-payments.test.ts`, `tests/cloud-saas-subscription-payments.test.ts`).

## 2. Security Findings

### [SEC-01] External Third-Party QR API Leak & Default VPA Fallback in Browser Receipt Print
- **Severity:** High
- **Category:** Security / Privacy / Payment Integrity / Offline-First
- **Affected files:** [web-print.ts](file:///d:/narayana/order-it-up/desktop-ui/src/lib/printer/web-print.ts#L444-L463)
- **Root cause:** `generateBillHtml` falls back to `upiVpa || 'orderitup@icici'` when no merchant VPA is configured, and falls back to `https://api.qrserver.com/v1/create-qr-code/?...` when `upiQrDataUrl` is absent. This leaks merchant/bill/amount metadata to an external third-party server, breaks offline-first operation, and could display an unconfigured default VPA (`orderitup@icici`) on a merchant's customer receipt.
- **Recommended solution:** Do not render a UPI QR block unless a valid merchant `upiVpa` is explicitly configured (never fall back to a hardcoded VPA). Generate the QR code locally offline using the already-installed `qrcode` package (`QRCode.toDataURL`) or require `upiQrDataUrl` to be generated locally, removing the `api.qrserver.com` external call.
- **Verification method:** Unit test verifying `generateBillHtml` never emits `api.qrserver.com` or `orderitup@icici` when `upiVpa` is omitted, and renders a `data:image/png;base64,...` QR locally when `upiVpa` is provided.

### [SEC-02] `authRateLimit` Completely Disabled Outside `NODE_ENV === 'production'`
- **Severity:** Medium
- **Category:** Security
- **Affected files:** [security.ts](file:///d:/narayana/order-it-up/main/middleware/security.ts#L86-L97)
- **Root cause:** `authRateLimit` returns a no-op middleware whenever `process.env.NODE_ENV !== 'production'`. If Electron or `dev-server.js` is launched without `NODE_ENV=production` (e.g., local counter installs via `npm start` or unpacked builds), PIN/password brute-force rate limiting is bypassed.
- **Recommended solution:** Keep `authRateLimit` active by default and only bypass when an explicit test flag (e.g., `OIU_DISABLE_AUTH_RATE_LIMIT=1` under `NODE_ENV=test`) is set, or verify Electron packaged builds explicitly set `NODE_ENV=production`.
- **Verification method:** Verify `NODE_ENV` in packaged Electron runtime and test `authRateLimit` enforcement.

### [SEC-03] `apps/cloud-api` TypeScript Check Fails on `JWTPayload.branch` Nullability
- **Severity:** Medium
- **Category:** Security / Maintainability
- **Affected files:** [pos-parity.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/routes/pos-parity.ts#L4-L14), [index.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/index.ts#L651)
- **Root cause:** `JWTPayload.branch` in `apps/cloud-api/src/auth.ts` is `string | null | undefined`, while `Claims.branch` in `pos-parity.ts` is `string | undefined`, causing `tsc -p apps/cloud-api/tsconfig.json --noEmit` to fail (`TS2345`).
- **Recommended solution:** Update `Claims.branch` in `pos-parity.ts` to `string | null | undefined` (or import `JWTPayload` directly).
- **Verification method:** `npx tsc -p apps/cloud-api/tsconfig.json --noEmit` exits 0.
