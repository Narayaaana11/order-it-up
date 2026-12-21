# Order It Up — AI Gap Analysis

This document details all concrete gaps, broken paths, missing integrations, security/quota inconsistencies, and platform parity mismatches found during code-level verification.

---

## 1. Broken & Defective Implementations

| Severity | Finding | Location | Impact |
| :--- | :--- | :--- | :--- |
| **High** | **Briefing CSV Export fails auth (`401`)** | [ai-insights/page.tsx#L753](file:///d:/narayana/order-it-up/desktop-ui/src/app/%28dashboard%29/ai-insights/page.tsx#L753) | `window.open('${api.defaults.baseURL}/ai/export/briefing.csv')` does not send the `Authorization: Bearer` header required by `requireRole(...ROLE_ACCESS.ownerManager)`. |
| **High** | **Cloud AI API key stored in plaintext** | [pos-parity.ts#L290-L315](file:///d:/narayana/order-it-up/apps/cloud-api/src/routes/pos-parity.ts#L290-L315) | Unlike local POS (`safeStorage` encryption), Cloud POS Parity stores `apiKey` in plaintext inside D1 settings JSON. |
| **Medium** | **Unenforced Rate/Quota & Usage Logging** | [ai.ts#L85-L144](file:///d:/narayana/order-it-up/main/routes/ai.ts#L85-L144), [ai.ts#L785-L952](file:///d:/narayana/order-it-up/main/routes/ai.ts#L785-L952) | `checkAiRateAndQuota` is only attached to `/ai/voice-order`, `/ai/dish-sommelier`, and `/ai/waiter-chat` (missing from `/ai/ask`, `/ai/menu/generate-copy`, `/ai/reviews/draft-reply`). Conversely, `ai_usage_logs` and `cloudSync.recordAiUsageTelemetry()` are only recorded in `/ai/ask`—LLM usage from Sommelier, Waiter, Menu Copy, and Review Replies is untracked. |

---

## 2. Partially Implemented & Disconnected Workflows

1. **Sarvam AI & OpenAI Whisper STT (`/api/ai/speech/transcribe`)**
   * **Gap:** Only checks if `SARVAM_API_KEY` or `OPENAI_API_KEY` is set in `process.env`. There is no multipart audio upload, no file/buffer handling, and no HTTP call to Sarvam or OpenAI Whisper.
2. **Purchase Invoice OCR (`/api/ai/invoice-ocr`)**
   * **Gap:** Only runs 4 regex patterns on pasted `raw_text` (`invoice_number`, `invoice_date`, `total_amount`, `tax_amount`). `extracted_lines` is hardcoded to `[]`. No image/PDF upload or OCR engine (Tesseract / Vision LLM) exists.
3. **Marketing Campaigns & Action Proposals**
   * **Gap:** Approving a marketing campaign (`POST /api/ai/marketing/campaigns/:id/approve`) sets `status = 'approved'` in SQLite but never sends via WhatsApp (`whatsapp.ts` / `whatsapp-cloud.ts`) or Email (`email-provider.ts` has 0 callers in `main/`).
   * **Gap:** Approving a `purchase_draft` proposal (`POST /api/ai/proposals/:id/decide`) sets `status = 'approved'` without creating a draft record in `purchase_orders`.
4. **WhatsApp & Briefing Dispatch**
   * **Gap:** `processConversationalOrderText` (`/api/ai/whatsapp-order-assistant`) is not hooked into Baileys incoming message events in `main/services/whatsapp.ts`. `buildFormattedBriefingText` (`/api/ai/briefing/format`) has no scheduled cron/timer to dispatch daily briefings.
5. **Super Admin HQ Policies & Budgets**
   * **Gap:** `ai_tenant_budgets` (monthly token caps & USD micro-caps) and `ai_prompt_templates` in Cloud D1 (`0036_ai_hq_policies_budgets.sql`) are **never read or enforced** by `pos-parity.ts` (`/api/ai/ask`) or synced down to local POS instances.
6. **Google Gemini Direct**
   * **Gap:** Seeded in D1 `ai_providers` (`is_enabled = 0`), but no Gemini API client exists.
7. **Unconnected Backend Endpoints (Zero UI Callers)**
   * `GET/POST /api/ai/goals`
   * `POST /api/ai/menu/generate-copy`
   * `POST /api/ai/reviews/draft-reply`
   * `POST /api/ai/vision/ingest-event`
   * `POST /api/ai/voice-order`
   * `POST /api/ai/whatsapp-order-assistant`
   * `POST /api/ai/speech/transcribe`
   * `POST /api/ai/briefing/format`

---

## 3. Cloud POS Parity Gaps (`apps/cloud-api/src/routes/pos-parity.ts`)

| Endpoint | Local POS (`main/routes/ai.ts`) | Cloud API (`pos-parity.ts`) |
| :--- | :--- | :--- |
| `/api/ai/config` | Encrypted key, `api_key_masked`, `has_key`, `popular_models`, default `openrouter/free` | Plaintext key, `hasApiKey`, default `openai/gpt-4o-mini` |
| `/api/ai/briefing` | Full `yesterday`, `today_pacing`, `anomalies`, `top_items_yesterday`, `goals` | Only `baseline_7d_avg_revenue` and `low_stock` anomaly |
| `/api/ai/insights` | `bcg_matrix`, `prep_forecast`, `sales_forecast`, `kitchen_metrics` | Flat `insights[]` array (incompatible with `ai-insights/page.tsx`) |
| `/api/ai/ask` | 9 SQLite tools, `en`/`te`/`hi`, conversation history, `action_item`, local fallback | Basic 7-day summary prompt, no tools, no history, no fallback |
| **16+ Other AI Routes** | Implemented (`/goals`, `/procurement-recommendations`, `/invoice-ocr`, `/crm-insights`, `/kds-eta`, `/staff-demand`, `/delivery-intelligence`, `/marketing/*`, `/proposals/*`, `/conversations*`, `/dish-sommelier`, `/waiter-chat`, `/voice-order`, `/whatsapp-order-assistant`, `/menu/generate-copy`, `/reviews/draft-reply`, `/vision/ingest-event`, `/speech/transcribe`, `/briefing/format`, `/export/briefing.csv`) | **MISSING** |

---

## 4. Android (`order-it-up-react-apk`) Parity Gaps

* `order-it-up-react-apk` is a Capacitor 8 shell wrapping `desktop-ui` static export.
* **Missing:** No native speech recognition plugin (`@capacitor-community/speech-recognition`), no native TTS plugin, no camera/document-scanner plugin for Invoice OCR, and no offline SQLite AI mirror (relies on LAN/Cloud API connectivity).
* `window.SpeechRecognition` in Android WebView is unreliable without native permissions/plugins, and `window.open` CSV export fails in WebView.

---

## 5. Missing Tests & Verification

* No automated tests for: `/api/ai/insights` prep forecaster & kitchen bottleneck math, `/api/ai/menu/generate-copy`, `/api/ai/reviews/draft-reply`, `/api/ai/vision/ingest-event`, `/api/ai/briefing/format`, `/api/ai/export/briefing.csv`, `pos-parity.ts` AI endpoints, `platform-admin.ts` HQ AI endpoints, or Langfuse trace delivery.
* No forecast accuracy benchmark against historical multi-month restaurant datasets.
