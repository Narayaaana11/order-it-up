# Order It Up — Performance Audit

> **Status:** Current baseline audit (verified against code & DB audit)

## 1. Existing Performance Strengths

- **SQLite WAL Mode & Indexing:** Local SQLite runs in WAL mode (`main/db.ts`) and handles 25,748+ orders / 77,047+ order items cleanly in `oiu.db` (`npm run audit:db` clean).
- **Bounded In-Memory Maps:** `pinAttempts` (`main/routes/orders.ts`), `rateLimit` (`main/middleware/security.ts`), and `userAuthCache` (`main/middleware/security.ts`) all include size-threshold sweeps to prevent unbounded memory growth during long-running POS sessions.
- **Locale Chunk Splitting:** `desktop-ui/src/lib/i18n/loader.ts` bundles English at cold boot and dynamically loads non-English locales on demand with in-flight deduplication.
- **Cloudflare Worker Bundle:** `apps/cloud-api` bundles to `683.50 KiB` (`135.00 KiB` gzip), well within Cloudflare Workers limits.

## 2. Performance Findings

### [PERF-01] Synchronous `tsc` / `next build` & Heavy `any` Usage Masking Type Optimizations
- **Severity:** Low
- **Category:** Maintainability / Performance
- **Affected files:** `main/` (1,582 ESLint warnings), `desktop-ui/` (212 ESLint warnings)
- **Root cause:** Widespread `@typescript-eslint/no-explicit-any` warnings in `main/db.ts`, `main/routes/`, and `desktop-ui/src/lib/api.ts`, plus `react-hooks/set-state-in-effect` warnings in React components (e.g. `StaffTimeclockPanel.tsx`) that can trigger cascading re-renders.
- **Recommended solution:** Incrementally replace `any` in hot-path stores/API clients and fix `react-hooks/set-state-in-effect` warnings in `desktop-ui`.
- **Verification method:** `npm run lint` warning count reduction without regressions.

### [PERF-02] `addBillLoyaltyFields` Executes 4 Separate Synchronous SQLite Queries Per Bill
- **Severity:** Medium
- **Category:** Performance
- **Affected files:** [bills.ts](file:///d:/narayana/order-it-up/main/routes/bills.ts#L51-L78)
- **Root cause:** `addBillLoyaltyFields` runs 4 separate `db.prepare(...).get(...)` queries (bill earned, bill redeemed, customer credits, customer debits) per bill when `customer_id` is present. On bill list endpoints returning many bills, this creates an N+1 query pattern.
- **Recommended solution:** Consolidate the bill-level and customer-level loyalty aggregations into conditional `SUM(CASE WHEN ...)` queries (2 queries or batch lookup for lists).
- **Verification method:** Benchmark bill list endpoint and verify `test:integration-loyalty` passes.

### [PERF-03] `syncCustomerTagCounts` Executes Per-Item `SELECT tags FROM products` Inside Order Loop
- **Severity:** Low
- **Category:** Performance
- **Affected files:** [orders.ts](file:///d:/narayana/order-it-up/main/routes/orders.ts#L89-L105)
- **Root cause:** Loops over `items` and executes a `SELECT tags FROM products WHERE id = ?` query per item rather than batch-fetching product tags in one `IN (...)` query.
- **Recommended solution:** Batch-fetch `products` tags for unique `product_id`s in a single query.
- **Verification method:** Order creation integration tests pass.
