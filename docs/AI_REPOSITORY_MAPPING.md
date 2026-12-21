# Order It Up AI — Repository Mapping & Implementation Specification

> **Status:** ACTIVE DESIGN & RELEASE 1–5 IMPLEMENTATION REFERENCE
> **Scope:** Maps Modules **A–N** (`A01`–`N15`) and **Super Admin HQ** (`HQ01`–`HQ24`) across `main/` (Electron + Express `:3001`), `apps/cloud-api/` (Cloudflare Worker + D1), `desktop-ui/` (Next.js 16 / React 19), `landing/` (Founder HQ Portal), `shared/` (Entitlements & Permissions), and `tests/`.

---

## 1. Architecture & Stack Alignment

| Layer | Repository Location | Key Responsibilities |
| :--- | :--- | :--- |
| **Local POS AI Backend** | `main/routes/ai.ts`, `main/services/ai-tools.ts`, `main/services/ai-intelligence.ts`, `main/services/openrouter.ts` | Deterministic BI, forecasting, BCG menu engineering, role-aware Copilot tools, conversational ordering, proposals, and `safeStorage`-encrypted OpenRouter calls. |
| **Local SQLite Schema** | `main/db.ts` (`v100`, `v101`) | `ai_conversations`, `ai_messages`, `ai_forecasts`, `ai_usage_logs`, `business_goals`, `ai_action_proposals`, `marketing_campaigns`. |
| **Offline Sync Bridge** | `main/services/cloud-sync.ts`, `apps/cloud-api/src/routes/sync.ts` | Enqueues privacy-safe `ai.usage` telemetry in `cloud_sync_outbox` and upserts into Cloud D1 `ai_request_telemetry` & `ai_usage_daily`. |
| **Cloud POS Parity** | `apps/cloud-api/src/routes/pos-parity.ts` | `/api/ai/config`, `/api/ai/test-connection`, `/api/ai/briefing`, `/api/ai/insights`, `/api/ai/ask`. |
| **Super Admin HQ (API + D1)** | `apps/cloud-api/src/routes/platform-admin.ts`, `apps/cloud-api/migrations/0035_ai_control_centre.sql`, `0036_ai_hq_policies_budgets.sql` | `/api/platform-admin/ai/providers`, `/models`, `/usage`, `/health`, `/benchmarks`, `/prompts`, `/budgets`, `/announcements` (zero tenant PII). |
| **Owner & HQ UI** | `desktop-ui/src/app/(dashboard)/ai-insights/page.tsx`, `landing/src/components/dashboard/AiControlCenterPanel.tsx` | Daily briefing, multilingual Copilot (`en`/`te`/`hi`), 7-day forecast, BCG matrix, procurement, CRM RFM, proposals, marketing drafts, and Founder HQ AI Control Centre. |
| **Verification** | `tests/ai-copilot-tools.test.ts` | `npm run test:ai-copilot-tools` (34+ deterministic assertions covering migrations, PII isolation, role gating, forecasting, procurement, OCR, CRM, KDS ETA, staff demand, marketing, proposals, conversational ordering, and delivery). |

---

## 2. Implemented Endpoints Reference

### Local POS Express (`main/routes/ai.ts`)
- `GET/POST /api/ai/config`, `POST /api/ai/test-connection`
- `GET /api/ai/briefing` (`A20`, `B01`–`B09`)
- `GET/POST /api/ai/goals` (`B14`, `B20`)
- `GET /api/ai/insights` (`E01`–`E05`, `C01`–`C03`, `F01`–`F03`)
- `POST /api/ai/ask`, `GET /api/ai/conversations`, `GET /api/ai/conversations/:id` (`A01`–`A18`)
- `GET /api/ai/procurement-recommendations` (`D02`–`D06`)
- `POST /api/ai/invoice-ocr` (`D16`–`D18`)
- `GET /api/ai/crm-insights` (`G01`–`G08`)
- `GET /api/ai/kds-eta` (`F04`–`F16`)
- `GET /api/ai/staff-demand` (`K01`–`K04`)
- `GET /api/ai/delivery-intelligence` (`L01`–`L08`)
- `POST /api/ai/dish-sommelier`, `POST /api/ai/waiter-chat` (`H06`, `H14`–`H15`)
- `POST /api/ai/voice-order`, `POST /api/ai/whatsapp-order-assistant` (`H01`–`H18`)
- `GET /api/ai/marketing/campaigns`, `POST /api/ai/marketing/draft`, `POST /api/ai/marketing/campaigns/:id/approve` (`I05`–`I09`, `I20`)
- `GET /api/ai/proposals`, `POST /api/ai/proposals/generate`, `POST /api/ai/proposals/:id/decide` (`N02`–`N05`, `N11`)

### Super Admin HQ (`apps/cloud-api/src/routes/platform-admin.ts`)
- `GET/POST /api/platform-admin/ai/providers` (`HQ01`, `HQ15`)
- `GET/POST /api/platform-admin/ai/models` (`HQ02`–`HQ04`, `HQ21`)
- `GET /api/platform-admin/ai/usage` (`HQ05`–`HQ10`)
- `GET /api/platform-admin/ai/health` (`HQ12`–`HQ14`, `HQ24`)
- `GET /api/platform-admin/ai/benchmarks` (`B19` anonymized cross-restaurant metrics)
