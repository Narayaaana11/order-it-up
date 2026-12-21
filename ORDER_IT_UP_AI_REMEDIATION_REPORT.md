# Order It Up — AI P0/P1/P2 Remediation Report (Step 3)

**Date:** 2026-12-21  
**Scope:** Local implementation & verification only (no production D1 changes, no Cloudflare deployment).

---

## 1. Remediated Issues

### P0-A: `payment_split` Copilot Tool (`main/services/ai-tools.ts`)
- **Original Issue:** `AiToolsService.getPaymentSplit()` crashed with `SqliteError: no such table: payments`.
- **Root Cause:** Local SQLite stores payment breakdowns in `bills.payment_details` (JSON array/object), not a `payments` table.
- **Exact Implementation:** Rewrote `getPaymentSplit()` to query `bills b JOIN orders o ON o.id = b.order_id` (excluding cancelled orders, filtering `b.payment_status IN ('paid', 'partial')` and `COALESCE(b.paid_at, b.updated_at, b.created_at)` within store timezone bounds), parse `payment_details` JSON safely (handling split arrays, single objects, custom method names, and null/malformed JSON fallback to `'other'`), and normalized `start_date`/`end_date` aliases in `AiToolsService.execute()`.
- **Before → After:** `SqliteError: no such table: payments` → **PASS** (accurately aggregates split UPI, Cash, Card, Custom, and malformed fallback).

### P0-B: AI Super Admin HQ Migrations (`apps/cloud-api/migrations/`)
- **Original Issue:** Querying `orderitup-d1-prod` failed with `no such table: ai_providers` (`SQLITE_ERROR [code: 7500]`).
- **Root Cause:** Production `d1_migrations` stopped at `0033_order_idempotency.sql`; migrations `0034`, `0035_ai_control_centre.sql`, and `0036_ai_hq_policies_budgets.sql` exist in the repository but were never applied to production D1. Added `0037_ai_tenant_parity.sql` for Cloud tenant `ai_conversations`, `ai_messages`, `ai_action_proposals`, and `marketing_campaigns`.
- **Verification:** Applied all 37 migrations (`0001`–`0037`) sequentially on a clean disposable SQLite database and verified all AI HQ & parity tables exist.

### P0-C: Cloud AI Budget Enforcement (`apps/cloud-api/src/routes/ai-parity.ts`)
- **Original Issue:** `/api/ai/ask` never checked `ai_tenant_budgets`, `ai_providers.is_enabled`, or logged to `ai_usage_daily` / `ai_request_telemetry`.
- **Exact Implementation:** Added `enforceCloudAiBudget()` (checks `ai_providers` `openrouter` status -> `503 AI_PROVIDER_DISABLED`; sums monthly tokens & cost from `ai_usage_daily` against `ai_tenant_budgets` when `hard_cap_enabled = 1` -> `429 AI_BUDGET_EXCEEDED`) and `recordCloudAiUsage()` (atomic `ON CONFLICT DO UPDATE` upsert into `ai_usage_daily` + insert into `ai_request_telemetry`).
- **Before → After:** Unlimited unmonitored calls → **HTTP 429** on exhausted budget, **HTTP 503** on disabled provider.

### P1-A: Cloud AI Endpoint Parity (`apps/cloud-api/src/routes/ai-parity.ts`, `pos-parity.ts`, `subscriptions.ts`)
- **Original Issue:** 20+ `/api/ai/*` routes from `main/routes/ai.ts` were missing in `apps/cloud-api`.
- **Exact Implementation:** Implemented tenant-isolated Cloud handlers for `/api/ai/conversations`, `/api/ai/conversations/:id`, `/api/ai/dish-sommelier`, `/api/ai/waiter-chat`, `/api/ai/procurement-recommendations`, `/api/ai/crm-insights`, `/api/ai/kds-eta`, `/api/ai/staff-demand`, `/api/ai/delivery-intelligence`, `/api/ai/proposals`, `/api/ai/proposals/generate`, `/api/ai/proposals/:id/decide`, `/api/ai/marketing/campaigns`, `/api/ai/marketing/draft`, `/api/ai/marketing/campaigns/:id/approve`, and `/api/ai/invoice-ocr`, plus `aiCopilot` plan gating in `subscriptions.ts`.

### P1-B: Invoice OCR (`main/services/ai-intelligence.ts`) & `tests/openrouter-ai.test.ts`
- **Invoice OCR:** Fixed regexes to sum `CGST + SGST` or match `IGST` / `GST` after `:` (ignoring `5%`), prioritize `Grand Total` over `Subtotal`, and parse structured line items (`|`-delimited and `Nx Item @ Price`).
- **OpenRouter Test:** Removed stale `mobile/lib/services/api_service.dart` check (`ENOENT`) and replaced it with `desktop-ui/src/app/(dashboard)/ai-insights/page.tsx` contract verification.

### P2 Fixes Implemented
- **Marketing (`generateMarketingCampaignDraft`):** Accepts both `segment` and `target_segment` without `NOT NULL` constraint errors.
- **Computer Vision (`ingestVisionEvent`):** Accepts `payload.queue_length` / `payload.count` and `payload.occupied` in addition to top-level fields.

---

## 2. Tests Executed
- `npm --prefix apps/cloud-api run check:bundle` — **PASS** (`wrangler deploy --dry-run`)
- `npm run lint:backend` — **PASS** (0 errors)
- `npm run build` — **PASS** (0 errors)
- `node tests/run-electron-node-test.cjs tests/ai-copilot-tools.test.ts` — **35/35 passed**
- `node tests/run-electron-node-test.cjs tests/ai-e2e-routes.test.ts` — **19/19 passed**
- `node tests/run-electron-node-test.cjs tests/ai-security.test.ts` — **15/15 passed**
- `node tests/run-electron-node-test.cjs tests/openrouter-ai.test.ts` — **46/46 passed** (up from 1 fatal crash)
- `node tests/run-electron-node-test.cjs tests/ai-remediation-regression.test.ts` — **25/25 passed**

---

## 3. Remaining Limitations, Migration Requirements & Deployment Risks
- **Remaining Limitations:** `/api/ai/speech/transcribe` remains a config-check stub (no Whisper/Sarvam audio inference), Computer Vision is JSON event ingestion (no camera ML), Gemini Direct is not implemented, and Invoice OCR is text-paste parsing (no image/PDF OCR).
- **Migration Requirements (before Cloud deploy):** Production D1 (`orderitup-d1-prod`) must have migrations `0034` through `0037` applied (`wrangler d1 migrations apply orderitup-d1-prod --remote`) before deploying the updated `apps/cloud-api` worker.
- **Deployment Risks:** Deploying `apps/cloud-api` without applying `0035`–`0037` first will cause `/api/platform-admin/ai/*` and `/api/ai/conversations*` to fail on missing D1 tables (though `enforceCloudAiBudget` fails open gracefully if HQ tables are absent).
