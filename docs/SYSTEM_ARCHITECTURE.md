# Order It Up — System Architecture

> **Status:** Current (verified against `main` / `engineering/production-readiness`)  
> **Companion guide:** See [ARCHITECTURE_AND_TEAM_GUIDE.md](ARCHITECTURE_AND_TEAM_GUIDE.md) and [PRODUCTION_STATUS.md](PRODUCTION_STATUS.md).

## 1. Platform Overview

Order It Up is an offline-first Restaurant Point of Sale (POS), Kitchen Display System (KDS), Waiter Tablet, and Multi-Branch Cloud SaaS platform.

### Core Architectural Invariants
1. **Offline-First POS Core:** Billing, orders, table management, KDS (`:3002`), waiter server (`:3003`), inventory deduction, and thermal ESC/POS printing operate locally on SQLite without internet connectivity.
2. **Backend Authority:** Financial totals, tax calculations (via `decimal.js` and Country Tax Packs), discounts, loyalty ledgers, inventory deductions, and payment state transitions are computed and enforced server-side.
3. **Zero-Data-Loss Migrations:** Local SQLite (`v1` → `v101`) and Cloud D1 (`0001` → `0037`) use forward-only versioned migrations with automatic pre-migration backups (`main/db.ts`).
4. **Decoupled Domains:** UI language (`desktop-ui/src/lib/i18n/`), tenant regional settings (currency display, digits, calendar), and tax/compliance rules (`main/tax-packs/`) are independent.

## 2. Multi-Surface Topology

```mermaid
flowchart TD
    subgraph Desktop["Electron Counter Terminal (Node 22 / Electron 45)"]
        Main["main/index.ts (Lifecycle, IPC, Tray, Auto-Updater)"]
        API["main/server.ts (Express API & WS :3001)"]
        KDS["main/kds-server.ts (KDS HTTP & WS :3002)"]
        Waiter["main/server-app.ts (Waiter HTTP Proxy :3003)"]
        SQLite[("Local SQLite WAL\nPRAGMA user_version = 99")]
        Print["main/printers/ (ESC/POS USB/TCP/Spooler/Raster)"]
        Outbox["main/services/cloud-sync.ts\n(Outbox + WSS Relay)"]

        Main --> API
        Main --> KDS
        Main --> Waiter
        API <--> SQLite
        API --> Print
        API --> Outbox
    end

    subgraph Renderer["Next.js 16 + React 19 + Zustand (desktop-ui/)"]
        POS["/pos, /tables, /orders, /dashboard, /settings"]
        TabletPOS["/tablet-pos, /tablet-waiter (Capacitor Android)"]
        Standalone["/kds-standalone, /server-standalone, /qr, /menu"]
    end

    subgraph Cloud["Cloudflare Edge SaaS (apps/cloud-api/)"]
        Worker["Hono / Fetch Worker (src/index.ts)"]
        D1[("Cloudflare D1\nMigrations 0001–0031")]
        DO["Durable Object: RealtimeHub"]
        KV["EDGE_KV (Rate limits / Cache)"]
        R2["R2 / S3 Archive Storage"]

        Worker <--> D1
        Worker <--> DO
        Worker <--> KV
        Worker <--> R2
    end

    subgraph Clients["External & LAN Clients"]
        Kitchen["Kitchen Displays (Browser -> :3002/kds-standalone)"]
        Handset["Waiter Tablets / Flutter Mobile (mobile/ -> :3003 or Cloud)"]
        Guest["Customer QR Menu (landing/ & Cloud Worker)"]
    end

    Renderer <-->|HTTP/WS :3001 + IPC| Main
    Kitchen <-->|WS :3002/kds| KDS
    Handset <-->|HTTP :3003 / HTTPS| Waiter
    Outbox <-->|HTTPS / WSS| Worker
    Guest <-->|HTTPS| Worker
```

## 3. Codebase Modules

| Directory | Purpose | Runtime / Stack |
|---|---|---|
| `main/` | Electron main process, Express API (`:3001`), KDS (`:3002`), Waiter (`:3003`), SQLite (`db.ts`), printing, sync | TypeScript → `dist/`, Node 22, Electron 45, `better-sqlite3` |
| `desktop-ui/` | Primary POS, ERP, KDS, Waiter, and Capacitor tablet UI | Next.js 16.5.0 (static export `out/`), React 19.3.1, Zustand 5, Tailwind CSS 4 |
| `apps/cloud-api/` | Multi-tenant SaaS Edge API, D1 migrations, Durable Objects (`RealtimeHub`), R2 archival | Cloudflare Workers, Wrangler 3, D1, TypeScript |
| `shared/` | Pure print kernel (`shared/print/`), role permissions (`role-permissions.ts`), feature catalog, Cloud types | Pure TypeScript (zero Node/framework imports in `shared/print/`) |
| `landing/` | Marketing site, installer downloads, Cloud Web Portal demo/role workspace | Next.js 16.3.4, React 19.2.8, Tailwind CSS 4 |
| `mobile/` | Companion Android/iOS app for Waiter, Kitchen, Cashier, and Owner | Flutter / Dart SDK `^3.5.0`, Riverpod, GoRouter, Dio, `sqflite` |
| `tests/` | 142+ unit, integration, security, migration, and E2E test suites | Node `--test`, `ts-node`, Electron Node harness, Playwright |
| `scripts/` | Build, parity checks, D1 rehearsal, translation checks, release gates | Node `.cjs` / `.js` |

## 4. IPC & Preload Boundary (`main/preload.ts` ↔ `main/ipc.ts`)

- `contextIsolation` is enabled and `nodeIntegration` is disabled via `main/window-options.ts`.
- `main/preload.ts` exposes a narrow `window.electronAPI` bridge via `contextBridge.exposeInMainWorld`.
- `main/ipc.ts` enforces `isTrustedSender(event)` (verifying `http://localhost:` or `http://127.0.0.1:` origin) on all `ipcMain.handle` channels, masks `SENSITIVE_SETTING_KEYS`, and validates `ALLOWED_IPC_KEYS` on `set-setting`.
- `documentNonce` (`randomUUID()`) is registered synchronously on `window-document` and verified on `window-ready` to prevent stale-frame readiness races.
