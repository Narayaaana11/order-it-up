import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Downloads — Order It Up',
  description: 'Download Order It Up for Android POS (APK) and Desktop POS (Windows, macOS, Linux) with offline billing and built-in auto-update support.',
};

const ANDROID_APK_URL = '/downloads/order-it-up-latest.apk';
const ANDROID_MANIFEST_URL = '/downloads/android-update.json';
const ANDROID_VERSION = '2.4.7';
const ANDROID_VERSION_CODE = 20407;
const ANDROID_SIZE_MB = '7.88 MB';

export default function DownloadsPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-slate-900 space-y-6">
      <div className="mb-4">
        <Link href="/" className="text-sm font-semibold text-orange-700 hover:text-orange-800">
          ← Back to Order It Up
        </Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight">Download Order It Up</h1>
        <p className="mt-2 text-base text-slate-600">
          Install Order It Up on **Android** phones/tablets and **Desktop POS** counters with offline-first billing, dynamic UPI QR, and auto-update support.
        </p>
      </div>

      {/* Android POS (APK) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Android POS (APK)</h2>
            <p className="text-sm text-slate-600">
              Version {ANDROID_VERSION} (build {ANDROID_VERSION_CODE}) · {ANDROID_SIZE_MB} · Android 8.0+
            </p>
          </div>
          <a
            href={ANDROID_APK_URL}
            download="order-it-up-latest.apk"
            className="inline-flex items-center justify-center rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white hover:bg-orange-700 transition-colors"
          >
            Download APK
          </a>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-700 space-y-1.5">
          <div className="font-semibold text-slate-900">What&apos;s new in {ANDROID_VERSION}</div>
          <ul className="list-disc ps-5 space-y-1">
            <li>On-screen dynamic UPI QR with optional UTR/reference and Mark as Paid</li>
            <li>Upgraded Orders Bill/Receipt UI with GST breakdown and manual payment confirmation</li>
            <li>Offline caching for catalog, tables, customers, add-on groups, and cash closures</li>
            <li>Hardened native SQLite threading, Bluetooth timeout watchdog, and Keystore recovery</li>
            <li>
              Self-hosted APK auto-update manifest:{' '}
              <a href={ANDROID_MANIFEST_URL} className="font-mono text-xs text-orange-700 underline">
                android-update.json
              </a>
            </li>
          </ul>
        </div>
      </section>

      {/* Desktop POS */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Desktop POS (Electron)</h2>
            <p className="text-sm text-slate-600">
              Windows (x64 &amp; ARM64), macOS, and Linux · Offline SQLite + ESC/POS printing + built-in auto-updater
            </p>
          </div>
          <Link
            href="/request-access/"
            className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
          >
            Get Desktop Installer
          </Link>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-700 space-y-2">
          <div className="font-semibold text-slate-900">Built Windows Packages</div>
          <ul className="list-disc ps-5 space-y-1 font-mono text-xs">
            <li>order-it-up-1.0.0-win-x64.exe (135.14 MB — NSIS installer)</li>
            <li>order-it-up-1.0.0-win-x64.appx (185.52 MB — Windows x64 package)</li>
            <li>order-it-up-1.0.0-win-arm64.appx (183.71 MB — Windows ARM64 package)</li>
          </ul>
          <p className="text-xs text-slate-600 pt-1">
            Desktop installers exceed Cloudflare Pages&apos; 25 MB static asset limit and auto-update via <code className="font-mono">electron-updater</code> (GitHub Releases). Publish the installers to your GitHub Release to enable direct desktop links and automatic updates.
          </p>
        </div>
      </section>
    </main>
  );
}
