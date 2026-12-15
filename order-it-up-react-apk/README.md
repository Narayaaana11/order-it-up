# Order It Up — React Android APK (`order-it-up-react-apk`)

Native Android Capacitor wrapper for **Order It Up**, consuming the production static export of `desktop-ui/` as the single source of truth for the UI.

## Overview

- **Application ID**: `com.orderitup.reactpos`
- **Display Name**: `Order It Up`
- **Capacitor Version**: `8.7.1` (compatible with Node.js 22)
- **Web Source**: `../desktop-ui` (exported via `NEXT_BUILD_MODE=web` into `www/`)
- **Native Capabilities**: `OrderItUpNativePlugin.java` (persistent WAL SQLite, Android Keystore AES-GCM secure storage, hardware capability registry, TCP/Bluetooth ESC/POS printing)

## Quick Start

From repository root:

```bash
npm run sync:android:react-apk
npm run build:android:react-apk
npm run verify:android:react-apk
```

See [docs/BUILD_GUIDE.md](docs/BUILD_GUIDE.md) for signing, prerequisites, and release builds.
