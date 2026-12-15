# Android Build Guide

## Prerequisites

- **Node.js**: `>= 22.12.0` (verified on `v22.13.1`)
- **Java JDK**: JDK 17, 21, or 23 (`JAVA_HOME` auto-detected by `scripts/build-android.cjs`)
- **Android SDK**: `ANDROID_HOME` or `ANDROID_SDK_ROOT` with `platforms;android-36` and `build-tools;35.0.0` / `36.0.0`
- **Gradle**: Uses the bundled Gradle Wrapper (`android/gradlew.bat` / `gradle-8.14.3`)

## Commands (from repo root)

| Command | Description |
| --- | --- |
| `npm run sync:android:react-apk` | Builds `desktop-ui` (`NEXT_BUILD_MODE=web`), copies to `www/`, and runs `npx cap sync android` |
| `npm run build:android:react-apk` | Syncs assets and runs `gradlew assembleDebug` to produce `app-debug.apk` |
| `npm run verify:android:react-apk` | Verifies exported routes, `_next/static`, `AndroidManifest.xml`, and APK artifact |

## Release Signing

Set these environment variables externally before running `node order-it-up-react-apk/scripts/build-android.cjs --release`:

- `OIU_ANDROID_KEYSTORE_PATH`
- `OIU_ANDROID_KEYSTORE_PASSWORD`
- `OIU_ANDROID_KEY_ALIAS`
- `OIU_ANDROID_KEY_PASSWORD`

Never commit keystores or signing secrets to the repository.
