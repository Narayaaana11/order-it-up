# Android Architecture

## Single UI Source of Truth

`order-it-up-react-apk` never duplicates React screens or components. It packages the static Next.js export (`desktop-ui/out`) into `order-it-up-react-apk/www/` and serves it inside Capacitor's Android WebView (`https://localhost`).

## Native Bridge (`OrderItUpNativePlugin`)

Located at `android/app/src/main/java/com/orderitup/reactpos/OrderItUpNativePlugin.java` and registered in `MainActivity.java`:

- **SQLite (`order_it_up_android.db`)**: WAL-mode `SQLiteOpenHelper` exposing `sqliteExec`, `sqliteQuery`, and atomic `sqliteTransaction`.
- **Secure Storage**: Android Keystore (`AES/GCM/NoPadding`, 256-bit key) encrypting values in `oiu_secure_prefs` (`secureSet`, `secureGet`, `secureRemove`).
- **Hardware Capabilities**: `getHardwareCapabilities()` checks camera, Bluetooth, USB host, and network printer support.
- **ESC/POS Printing**: Raw TCP socket printing (`printEscPosTcp`) and Bluetooth SPP printing (`listBluetoothPrinters`, `printEscPosBluetooth`).

## Role-Based Routing & Lifecycle

- `AuthGuard.tsx` uses `getRoleDefaultRoute(storedUser, false)` for Capacitor so roles land directly on `/pos`, `/tables`, `/kds`, `/dashboard`, `/reports`, or `/auth/login`.
- `CapacitorShellBridge.tsx` handles Android hardware back navigation (`App.addListener('backButton')`), foreground resume (`appStateChange`), and network reconnect (`networkStatusChange`).
