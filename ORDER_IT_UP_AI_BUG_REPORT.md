# Order It Up — Prioritized AI Bug Report (Updated Post-Step 3)

**Date:** 2026-12-21

## Resolved in Step 3 (Verified Locally)
- **BUG-AI-01 (P0 — Fixed):** `payment_split` Copilot tool now queries `bills.payment_details` (handling split payments, null/malformed JSON, cancelled orders, and `start_date`/`end_date`).
- **BUG-AI-02 (P0 — Fixed Locally):** Verified `0035_ai_control_centre.sql`, `0036_ai_hq_policies_budgets.sql`, and new `0037_ai_tenant_parity.sql` cleanly on disposable local D1 (`0001`–`0037`). *(Pending approved remote D1 migration.)*
- **BUG-AI-03 (P0 — Fixed Locally):** Implemented `enforceCloudAiBudget` (`429 AI_BUDGET_EXCEEDED`, `503 AI_PROVIDER_DISABLED`) and `recordCloudAiUsage` in `apps/cloud-api/src/routes/ai-parity.ts`. *(Pending approved Cloud Worker deploy.)*
- **BUG-AI-04 (P1 — Fixed Locally):** Added Cloud API parity endpoints (`/conversations*`, `/dish-sommelier`, `/waiter-chat`, `/procurement-recommendations`, `/crm-insights`, `/kds-eta`, `/staff-demand`, `/delivery-intelligence`, `/proposals*`, `/marketing/*`, `/invoice-ocr`).
- **BUG-AI-05 (P1 — Fixed):** Fixed Invoice OCR regexes for `GST %`, `CGST + SGST`, `IGST`, `Subtotal` vs `Grand Total`, and structured line items.
- **BUG-AI-06 (P1 — Fixed):** Replaced stale `mobile/lib/services/api_service.dart` assertion in `tests/openrouter-ai.test.ts` (`46/46` passing).
- **BUG-AI-07 & BUG-AI-08 (P2 — Fixed):** Fixed `generateMarketingCampaignDraft` (`target_segment`/`segment`) and `ingestVisionEvent` (`payload.count`/`queue_length`/`occupied`).

## Remaining Open Issues (P2 / Unimplemented)
1. **Production Cloud Deployment Pending:** `0034`–`0037` D1 migrations and `apps/cloud-api` worker changes are local only until deployment is approved.
2. **BUG-AI-09 (P2):** `POST /api/ai/speech/transcribe` is a config-check stub (no Whisper/Sarvam audio transcription).
3. **BUG-AI-10 (P2):** No frontend UI for Review AI, Menu Copy/Translation AI, or POS Voice Ordering; `whatsapp-order-assistant` is not wired to Baileys/Cloud WhatsApp; Gemini Direct is not implemented; `computeSalesForecast` uses DOW mean with fixed `±15%` bands.
