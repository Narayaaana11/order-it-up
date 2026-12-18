# Order It Up — Manual QA Testing Guide

**Version:** 1.0  
**Target Workbook:** [Order_It_Up_Complete_Manual_QA_Test_Suite.xlsx](file:///d:/narayana/order-it-up/Order_It_Up_QA_Documentation/Order_It_Up_Complete_Manual_QA_Test_Suite.xlsx)  
**Application Scope:** Order It Up Electron Desktop POS (`:3001`), Standalone KDS (`:3002`), Waiter/Server App (`:3003`), Next.js `desktop-ui`, Cloudflare Workers `apps/cloud-api`, `landing` portal, and companion mobile surfaces.

---

## 1. Purpose & QA Philosophy

This guide standardizes manual QA execution for **Order It Up** as a production restaurant POS and ERP platform. Testers must validate **end-to-end business accuracy**, **financial/GST cent-level precision**, **inventory reconciliation**, **offline resilience**, and **multi-tenant security**—not merely UI button clicks.

---

## 2. Environment Setup Before Testing

### 2.1 Local Desktop / LAN Environment
- **Node.js:** `>= 22.12.0`
- **Full Electron App:** `npm run dev` (cleans ports `3001`, `3002`, `3003`, builds `desktop-ui` & `main/`, launches Electron)
- **Backend Only:** `node dev-server.js` (Express `:3001`, KDS `:3002`, Server App `:3003`)
- **Frontend Dev:** `npm run dev:frontend`
- **Database:** SQLite WAL (`oiu.db`, schema `PRAGMA user_version = 99`)

### 2.2 Role Accounts to Prepare
Ensure test accounts exist for all 5 fixed roles (`shared/role-permissions.ts`):
- `owner` (Email/Password + 4-digit Master PIN)
- `manager` (Email/Password + 4-6 digit Manager PIN)
- `cashier` (Email/Password + 4-6 digit PIN)
- `server` (Email/Password + 4-6 digit PIN for `:3003` & `/pos`)
- `chef` (Email/Password for `:3002` KDS)

---

## 3. How to Use the Excel Workbook

1. **Start at `Test Execution Dashboard`:** Use the clickable hyperlinks in Column A to jump to any module sheet. Every sheet has a `← Back to Dashboard` link in cell `A3`.
2. **Check `Application Overview`:** Before testing a module, review its **Implementation Status** (`Implemented`, `Partially Implemented`, `Not Implemented`, `Disabled`) and **Known Limitations**.
3. **Update `Test Status` (Column K):** Use the dropdown (`Not Run`, `Pass`, `Fail`, `Blocked`, `Not Applicable`). The Dashboard updates automatically via `COUNTIF` / `SUM` formulas.
   - **Important:** Do **not** change `Not Applicable` rows (such as Coupons or Purchase Returns) to `Not Run`, as `Not Applicable` cases are excluded from the executable denominator.
4. **Never Leave Failed Tests Without Evidence:** For every `Fail` or `Blocked` case, testers **must** populate:
   - `Actual Result` (Column J)
   - `Browser / Device` (Column P)
   - `Tester Name` (Column Q) & `Execution Date` (Column R)
   - `Console Logs` (Column S)
   - `Network / API Logs` (Column T)
   - `Screenshot / Video Evidence` (Column U)
   - `Bug ID` (Column V) — and log the full defect on `Bug Tracking & Defects`.

---

## 4. Capturing Technical Evidence (Console, Network, Backend & Hardware)

| Evidence Type | How to Capture |
| --- | --- |
| **Browser Console Errors & JS Exceptions** | Open DevTools (`F12` or `Ctrl+Shift+I` in Electron) → **Console** tab → Filter by `Errors` & `Warnings`. Copy exact stack trace and timestamp. |
| **Failed Network / API Requests** | DevTools → **Network** tab → Filter by `Fetch/XHR`. Record HTTP method, URL, status code (e.g. `400`, `401`, `403`, `409`, `500`, `503`), and JSON response body. |
| **Backend / SQLite Exceptions** | Capture stdout/stderr from `node dev-server.js` or Electron main process logs (look for `SQLITE_BUSY`, migration errors, or Express `async-handler` stack traces). |
| **Synchronization Errors** | Inspect `SyncOutboxModal` in `/pos` and `/api/pos/events` responses (`cloud_sync_outbox` retry count / error message). |
| **Printer & Cash Drawer Errors** | Capture toast error message, Windows spooler / TCP `9100` timeout logs, and `/api/printers/*` response payloads. |
| **Payment / UPI / Webhook Errors** | Record `Idempotency-Key` header, `/api/bills/:id/payment` or `/upi-reconcile` response, and Razorpay webhook signature verification logs (for SaaS billing). |

---

## 5. Defect Logging & UAT Sign-Off Rules

1. Log every failure in **`Bug Tracking & Defects`** using unique IDs (`BUG-001`, `BUG-002`, ...).
2. `S1 - Critical` and `High` Open/In-Progress/Reopened defects automatically surface on the **Test Execution Dashboard**.
3. **UAT & Production Readiness:** Do **not** sign off `UAT & Production Readiness` until:
   - Execution % ≥ 95% across applicable cases
   - Pass % ≥ 95%
   - **0** open `S1 - Critical` defects
   - All 19 UAT gates have verified test evidence attached.
