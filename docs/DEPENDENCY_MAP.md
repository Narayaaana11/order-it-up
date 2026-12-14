# Order It Up — Dependency Map

> **Status:** Current (verified against `package.json`, `desktop-ui/package.json`, `apps/cloud-api/package.json`, `landing/package.json`, `mobile/pubspec.yaml`)

## 1. Root / Electron Backend (`package.json`)

- **Runtime:** Node.js `>=22.12.0` (verified on `v22.13.1`), Electron `^45.6.1`, TypeScript `^6.0.3`
- **Web & Realtime:** `express` `^5.3.0`, `ws` `^8.23.1`, `cors` `^2.8.5`, `express-rate-limit` `^8.7.5`, `bonjour-service` `^1.4.4`
- **Database & Storage:** `better-sqlite3` `^13.2.0` (native addon rebuilt for Electron), `mongodb` `^7.10.0`, `@aws-sdk/client-s3` `^3.1185.0`, `@googleapis/drive` `^27.1.0`
- **Auth & Security:** `jsonwebtoken` `^9.0.2`, `bcryptjs` `^3.0.3`
- **Financial & Locale:** `decimal.js` `^10.6.0`, `libphonenumber-js` `^1.13.18`
- **Printing & QR:** `@point-of-sale/codepage-encoder` `3.0.2`, `qrcode` `^1.5.3`
- **Messaging & Logging:** `@whiskeysockets/baileys` `^7.0.2`, `electron-log` `^5.4.4`, `pino` `^10.4.0`, `electron-updater` `^6.8.11`
- **Testing & Tooling:** `ts-node` `^10.9.2`, `supertest` `^7.3.2`, `fast-check` `^4.11.0`, `eslint` `^10.16.0`, `electron-builder` `^26.15.3`

## 2. Frontend (`desktop-ui/package.json`)

- **Framework:** `next` `^16.5.0` (webpack static export `output: "export"` for desktop/web), `react` `^19.3.1`, `react-dom` `^19.3.1`
- **State & Networking:** `zustand` `^5.1.0`, `axios` `^1.22.0`
- **UI & Styling:** `tailwindcss` `^4.3.3`, `radix-ui` `^1.8.2`, `lucide-react` `^1.88.0`, `vaul` `^1.1.2`, `react-hot-toast` `^2.6.1`, `@dnd-kit/core` / `@dnd-kit/react` `^0.5.3`, `shadcn` `^4.24.1`
- **i18n & Formatting:** `use-intl` `^4.15.1`, `libphonenumber-js` `^1.13.18`
- **Printing & Mobile:** `@point-of-sale/receipt-printer-encoder` `^4.0.1`, `qrcode` `^1.5.4`, `@capacitor/core` `^9.1.0`
- **E2E Testing:** `@playwright/test` `^1.65.2`

## 3. Cloud Edge API (`apps/cloud-api/package.json`)

- **Framework:** `hono` `^4.3.0`, `@cloudflare/workers-types` `^4.20240405.0`
- **CLI / Bundler:** `wrangler` `^3.50.0` (installed `3.114.17`)
- **Workspace Link:** `order-it-up` (`file:../..`) for `shared/` types and contracts

## 4. Landing Portal (`landing/package.json`)

- **Framework:** `next` `16.3.4`, `react` `19.2.8`, `lucide-react` `^1.40.0`, `tailwindcss` `^4`, `typescript` `5.9.3`

## 5. Mobile App (`mobile/pubspec.yaml`)

- **SDK:** Dart `^3.5.0`
- **State & Routing:** `flutter_riverpod` `^2.6.1`, `go_router` `^14.8.1`
- **Networking & Realtime:** `dio` `^5.8.0+1`, `web_socket_channel` `^3.0.3`, `connectivity_plus` `^6.1.4`
- **Local Storage & Security:** `sqflite` `^2.4.2`, `flutter_secure_storage` `^9.2.4`, `shared_preferences` `^2.5.3`
- **UI & Printing:** `google_fonts` `^6.2.1`, `fl_chart` `^0.70.2`, `qr_flutter` `^4.1.0`, `pdf` `^3.11.3`, `printing` `^5.14.2`, `intl` `^0.20.2`

## 6. Cross-Module Dependency Rules

- `shared/print/` must remain pure (enforced by `eslint.config.mjs` `no-restricted-imports` and `tests/kernel-purity.test.ts`).
- `desktop-ui/` imports `@countries` (`../main/countries.ts`), `@print/*` (`../shared/print/*`), and `@shared/*` (`../shared/*`) via `tsconfig.json` path aliases.
- `apps/cloud-api/` imports `shared/cloud-types.ts` and `shared/role-permissions.ts` via relative paths.
- `scripts/check-backend-cloud-parity.cjs` enforces that `apps/cloud-api/` is the sole canonical Cloudflare backend.
