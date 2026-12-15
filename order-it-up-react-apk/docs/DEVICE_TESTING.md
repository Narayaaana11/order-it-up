# Device & Acceptance Testing Checklist

## Installing the Debug APK

```bash
adb devices
adb install -r order-it-up-react-apk/android/app/build/outputs/apk/debug/app-debug.apk
```

## Verification Matrix

1. **UI Parity**: Verify login, POS catalog, modifiers, cart, table picker, orders, KDS, and settings on phone and tablet viewports.
2. **Role Routing**: Verify Cashier -> `/pos`, Waiter/Server -> `/tables`, Chef -> `/kds`, Owner/Manager -> `/dashboard`.
3. **Offline Persistence**: Disconnect Wi-Fi/data, create an order, force-stop the APK, relaunch, and verify the pending outbox count remains in `StatusBar`.
4. **Reconnect Sync**: Reconnect to internet or paired Desktop LAN gateway and verify automatic/manual sync clears the outbox without duplicating orders.
5. **Back Button & Lifecycle**: Verify Android hardware back button navigates within history and minimizes on root/login without killing active POS state.
