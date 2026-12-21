# Order It Up — AI Production Readiness & Remediation Plan

**Current Verdict:** **NOT PRODUCTION-READY FOR END-TO-END CLOUD/OMNICHANNEL AI**; **READY FOR CONTROLLED LOCAL DESKTOP BETA** (Offline BI engines, Ask OIU Copilot, Dish Sommelier, and Virtual Waiter are functional and tested locally).

---

## 1. Readiness Assessment by Subsystem

| Subsystem | Readiness | Blocker Summary |
| :--- | :--- | :--- |
| **Offline Deterministic BI & Copilot Tools** | **Ready (Beta)** | 35/35 tests pass; needs unit tests for prep/bottleneck math & real-world forecast accuracy check. |
| **OpenRouter & Guest QR AI (Desktop/LAN)** | **Ready (Beta)** | 15/15 security tests pass; needs `ai_usage_logs` + rate-limit consistency across all LLM routes. |
| **AI Insights Dashboard UI** | **Needs Fixes** | Fix authenticated CSV download (`api.get` blob instead of `window.open`), add Goals UI, wire/hide unimplemented cards. |
| **Cloud POS AI Parity** | **Not Ready** | Major schema mismatches on `/briefing`, `/insights`, `/ask`, `/config`; 16+ routes missing; plaintext API key in D1. |
| **Super Admin HQ AI Control Centre** | **Not Ready** | `ai_tenant_budgets` and `ai_prompt_templates` are CRUD-only and not enforced at runtime. |
| **Voice STT, Invoice OCR, CV, WhatsApp/Email AI** | **Not Ready** | STT is an env-var check; OCR is text-only regex; CV is JSON ingest only; WhatsApp/Email dispatch is disconnected. |
| **Android APK AI** | **Not Ready** | No native speech/camera plugins; WebView CSV/mic behavior unverified. |

---

## 2. Prioritized Remediation Plan

### P0 — Critical Security, Broken UI & Telemetry Fixes (Effort: ~2–3 days)
1. **Fix Briefing CSV Export Auth** ([ai-insights/page.tsx#L753](file:///d:/narayana/order-it-up/desktop-ui/src/app/%28dashboard%29/ai-insights/page.tsx#L753)): Replace `window.open(...)` with an authenticated `api.get('/ai/export/briefing.csv', { responseType: 'blob' })` download trigger.
2. **Encrypt Cloud OpenRouter Keys** ([pos-parity.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/routes/pos-parity.ts)): Encrypt tenant `ai_config.apiKey` at rest in D1 (AES-GCM using Worker secret) and mask it in `GET /api/ai/config`.
3. **Unify Rate Limits & Usage Logging** ([ai.ts](file:///d:/narayana/order-it-up/main/routes/ai.ts)): Record `ai_usage_logs` + `cloudSync.recordAiUsageTelemetry()` for `dish-sommelier`, `waiter-chat`, `menu/generate-copy`, and `reviews/draft-reply`; apply `checkAiRateAndQuota` consistently to `/ai/ask` and content endpoints.

### P1 — Connect Existing Half-Wired Workflows (Effort: ~5–7 days)
4. **Enforce HQ Budgets & Prompt Templates** ([pos-parity.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/routes/pos-parity.ts), [platform-admin.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/routes/platform-admin.ts)): Check `ai_tenant_budgets` (`hard_cap_enabled`, `monthly_token_limit`) before serving `/api/ai/ask` in Cloud API, and apply active `ai_prompt_templates`.
5. **Wire Proposal & Campaign Execution** ([ai.ts](file:///d:/narayana/order-it-up/main/routes/ai.ts)):
   * On `purchase_draft` approval, insert a real `draft` row into `purchase_orders`.
   * On `marketing_campaign` approval/send, dispatch via `whatsapp.ts` / `whatsapp-cloud.ts` or `getEmailProvider()`, respecting `whatsapp_blocklist`.
6. **Add Business Goals UI & Connect Content Endpoints**: Add a Goals management modal in `ai-insights/page.tsx`, wire `menu/generate-copy` into Products, and wire `reviews/draft-reply` into a Reviews/Feedback panel (or hide unused endpoints behind feature flags).

### P2 — Cloud Parity & Real External Integrations (Effort: ~8–12 days)
7. **Align Cloud POS Parity Schemas** ([pos-parity.ts](file:///d:/narayana/order-it-up/apps/cloud-api/src/routes/pos-parity.ts)): Align `/api/ai/briefing`, `/api/ai/insights`, `/api/ai/config`, and `/api/ai/ask` response shapes with `desktop-ui` expectations, and port remaining read-only analytical endpoints (`/procurement-recommendations`, `/crm-insights`, `/staff-demand`, `/goals`).
8. **Implement Real STT & OCR Pipelines**:
   * Replace `/api/ai/speech/transcribe` placeholder with multipart audio upload -> Sarvam AI / OpenAI Whisper API call -> transcript -> `processConversationalOrderText()`.
   * Add image/PDF upload + Vision LLM / OCR extraction for `/api/ai/invoice-ocr` to populate `extracted_lines`.
9. **Wire WhatsApp Incoming Order Bot & Daily Briefing Scheduler**: Hook `processConversationalOrderText()` behind an opt-in setting in `whatsapp.ts` and add a timezone-aware daily briefing job using `buildFormattedBriefingText()`.

### P3 — Android Native Polish & Verification (Effort: ~4–6 days)
10. **Android Capacitor Plugins & Testing**: Add `@capacitor-community/speech-recognition` (or native audio capture) and `@capacitor/filesystem` / `@capacitor/share` for CSV exports in `order-it-up-react-apk`, and verify end-to-end on Android hardware.
11. **Expand Automated Test Suite**: Add integration tests for `pos-parity.ts` AI routes, `platform-admin.ts` budget enforcement, prep/bottleneck calculations, and `menu/generate-copy` / `reviews/draft-reply`.
