# Order It Up — QA Codebase Discovery & Coverage Report

**Generated From:** Direct inspection of `d:\narayana\order-it-up`  
**Workbook:** [Order_It_Up_Complete_Manual_QA_Test_Suite.xlsx](file:///d:/narayana/order-it-up/Order_It_Up_QA_Documentation/Order_It_Up_Complete_Manual_QA_Test_Suite.xlsx)

---

## 1. Executive Summary

| Metric | Count / Value |
| --- | --- |
| **Total Worksheets** | **57** (Dashboard + Overview + 53 Test Sheets + Bug Tracking + UAT) |
| **Total Test Cases** | **156** (152 Executable `Not Run` + 4 `Not Applicable` gap checks) |
| **Discovered Modules** | **53** (48 requested functional/non-functional + 5 additional discovered modules) |
| **Implemented Modules** | **44** |
| **Partially Implemented Modules** | **7** |
| **Not Implemented Modules** | **1** (`Purchase Returns`; plus `Coupons` inside Discounts & `Live GPS` inside Delivery) |
| **Disabled on Local POS** | **1** (Local `/api/admin/tenants` returns `503`; Cloud Platform Admin is Implemented on `apps/cloud-api`) |

---

## 2. Architecture Verified in Repository

- **Desktop Counter Runtime:** Electron + Express API (`:3001`), Standalone KDS WebSocket Server (`:3002`), LAN Server/Waiter App (`:3003`), SQLite WAL (`oiu.db`, schema `PRAGMA user_version = 99`).
- **Frontend (`desktop-ui/`):** Next.js `16.5.0`, React `19.3.1`, Zustand `5.1.0`, Tailwind CSS `4.3.3`, Service Worker (`public/sw.js`, `oiu-v19`).
- **Cloud Control Plane (`apps/cloud-api/`):** Cloudflare Workers + D1 SQL + `RealtimeHub` Durable Object + isolated Platform Admin (`PLATFORM_ADMIN_JWT_SECRET`).
- **Additional Surfaces:** `landing/` (Marketing + `FounderAdminView`), `mobile/` (Flutter), `order-it-up-react-apk/` (Capacitor Android wrapper).

---

## 3. Implementation Status Breakdown

### 3.1 Implemented Modules (44)
- **Auth & Security:** Login & Authentication (`main/routes/auth.ts`), RBAC (`shared/role-permissions.ts` — 5 roles, 44 capabilities), Restaurant Setup (`/setup`), API & Backend Validation, Database & Data Integrity (`v99` WAL), Security Testing, Regression Testing.
- **Core POS & Catalog:** Dashboard (`/dashboard`), POS Billing (`/pos`), Product Management (`/products`), Category Management, Menu Management (`/addon-groups`, CSV), Table Management (`/tables`), Dine-In Orders, Takeaway Orders, Order Lifecycle (`/orders`), Kitchen Display System (`/kds`, `/kds-standalone`, `:3002`), Customer Management (`/customers`, loyalty wallet).
- **Taxes, Inventory & Cash:** GST & Tax Calculations (`main/tax-packs/in.json` CGST+SGST/IGST, Decimal.js), Inventory Management (Recipe BOM), Stock Adjustments, Supplier Management (`/api/vendors`), Cash Register (`cash_drawer_sessions`, `movements`), Cash Closing & Z-Reports (`POST /api/cash-closures`, `shared/print/z-report.ts`).
- **Printing, Offline, Sync & Cloud:** Receipt & Invoice Generation, Thermal Printing & ESC/POS (TCP `9100`, Windows Spooler, WebUSB, Raster), Cash Drawer Integration, Offline Mode, Cloud Synchronization (`cloud_sync_outbox`, S3, Drive, Mongo), Multi-Device Sync, Reports & Analytics (`/reports`), Restaurant Settings (`/settings`), Super Admin HQ & Platform Administration (`apps/cloud-api/src/routes/platform-admin.ts`), E2E Business Workflows (10 workflows), Non-Functional (Performance, Browser, Responsive, Error Handling).
- **Additional Discovered Modules (5 extra sheets):** Aggregator & Online Orders (`/online-orders`), QR Self-Ordering (`/qr`, `/menu`), Reservations & Waitlist (`/reservations`), Expenses & Gift Cards (`/expenses`, `/api/gift-cards`, `/api/house-accounts`), WhatsApp & AI & Audit Logs (`/whatsapp`, `/ai-insights`, `/audit-logs`).

### 3.2 Partially Implemented Modules (7)
1. **User Registration & Onboarding:** Cloud API implements pilot-gated registration (`/api/pilot-requests`, `/api/pilot-invitations/redeem`, `/api/auth/register` returning `403 PILOT_ACCESS_REQUIRED` unless `ALLOW_SELF_SERVICE_REGISTRATION=true`); `desktop-ui` has no in-app registration form (links externally).
2. **Waiter / Mobile Ordering:** `:3003` `/server-standalone` web app is **Implemented**; `mobile/` (Flutter) and `order-it-up-react-apk/` (Capacitor) are **Partially Implemented** and unverified on physical Android/iOS hardware (and `docs/PRODUCT_SURFACE_AUDIT_AND_ACCEPTANCE.md` references non-existent `tablet-android/` instead of `order-it-up-react-apk/`).
3. **Delivery Orders:** Driver CRUD, assignment, status transitions, and COD settlement are implemented; **live GPS tracking and driver mobile app are not implemented**.
4. **Payment Processing:** Cash, Card (manual record), UPI QR/UTR, Wallet, Gift Card, House Account, Split Tender, Split Check, Tips, and Refunds are implemented; **no live Stripe/Razorpay POS customer checkout** (`payment-provider.ts` is SaaS subscription only), and **SAF (`saf-engine.ts`) simulates card settlement locally**.
5. **Discounts & Coupons:** Ad-hoc order/item/bill discounts, comps, and price schedules are implemented; **Coupons / Promo Codes / Vouchers are NOT IMPLEMENTED**.
6. **Purchase Management:** PO creation, payments, and GRN receive exist, but **both `POST /vendors/purchases` and `POST /vendors/purchases/:id/receive` increment `raw_ingredients.current_stock`** (flagged in `OIT-PO-002` for QA verification).
7. **Shift Management & Subscription Billing:**
   - Shift Management: Staff timeclock is implemented; `cash_drawer_sessions` supports `open`/`current`, but **no dedicated per-shift close endpoint** exists (only day-level `cash_closures`).
   - Subscription & Billing: Razorpay checkout, webhook HMAC, and Ed25519 offline licenses (`OIU2.*`) are implemented; **recurring auto-collection, cancellations/refunds, and failed-webhook alerts are incomplete**.

### 3.3 Not Implemented / Disabled
- **Purchase Returns:** **Not Implemented** (no backend routes, DB tables, or UI).
- **Coupons / Promo Codes:** **Not Implemented**.
- **Local POS `/api/admin/tenants`:** **Intentionally Disabled (`503`)** on local POS; global tenant management runs on Cloud API `/api/platform-admin/*`.

---

## 4. Areas Requiring Hardware / External Credentials During Execution
- **Physical Thermal Printers & RJ11 Cash Drawer:** Required to verify physical ESC/POS output and drawer kick (`OIT-PRN-*`, `OIT-DRW-*`).
- **Flutter SDK / Android Device:** Required to build and verify `mobile/` and `order-it-up-react-apk/` (`OIT-WAIT-004`).
- **Live Cloud / Partner Secrets:** Razorpay test keys, OpenRouter API key, Swiggy/Zomato webhook secrets, and Cloudflare D1 staging/prod credentials are required for external integration tests.
