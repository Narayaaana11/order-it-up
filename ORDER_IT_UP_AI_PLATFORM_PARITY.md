# Order It Up — AI Platform Parity Matrix (Updated Post-Step 3)

**Date:** 2026-12-21

| AI Capability | Desktop POS (`main/`) | Cloud API (`apps/cloud-api/` — Local Build) | Guest QR (`/menu`) | Android (`order-it-up-react-apk/`) | Super Admin HQ (`landing/`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **OpenRouter Config & Ask** | Full | Full + Budget & Provider Guard | N/A | Inherited via Web/Cloud | N/A |
| **9 Copilot Tools** | **9/9 Working** | SQL context in `/ask` (no 9-tool dispatch) | N/A | Inherited via Web/Cloud | N/A |
| **Conversations History** | Full | Full (`0037` + `ai-parity.ts`) | N/A | Inherited via Web/Cloud | N/A |
| **Daily Briefing & Insights** | Full | Full (`ai-parity.ts`) | N/A | Inherited via Web/Cloud | N/A |
| **Procurement / CRM / Staff / KDS / Delivery** | Full | Full (`ai-parity.ts`) | N/A | Inherited via Web/Cloud | N/A |
| **Proposals & Marketing AI** | Full | Full (`0037` + `ai-parity.ts`) | N/A | Inherited via Web/Cloud | N/A |
| **Invoice OCR (Text Parser)** | Fixed (GST/Total/Lines) | Fixed (`ai-parity.ts`) | N/A | Inherited via Web/Cloud | N/A |
| **Dish Sommelier & Virtual Waiter** | Full | Full (`ai-parity.ts`) | Works locally & in Cloud build | Inherited via Guest QR | N/A |
| **Voice Ordering & Speech STT** | Text parser only; `/speech/transcribe` stub | Missing | N/A | No `RECORD_AUDIO` perm; no native STT | N/A |
| **Menu Copy & Review AI** | Backend only (**no UI**) | Missing | N/A | Missing | N/A |
| **Computer Vision** | JSON ingest only | Missing | N/A | No native vision ML | N/A |
| **AI Super Admin HQ** | Syncs `ai_usage` via outbox | Routes + `0035–0036` verified locally (**unapplied on prod D1**) | N/A | N/A | UI exists (`AiControlCenterPanel.tsx`) |
| **Gemini Direct / Langfuse** | Gemini Missing; Langfuse ready | Both Missing | N/A | Missing | N/A |
