const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const androidDir = path.join(projectRoot, 'android');
const wwwDir = path.join(projectRoot, 'www');

const args = new Set(process.argv.slice(2));
const isRelease = args.has('--release');
const skipSync = args.has('--skip-sync');

function resolveJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) {
    return process.env.JAVA_HOME;
  }
  const candidates = [
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    'C:\\Program Files\\Java\\jdk-21',
    'C:\\Program Files\\Java\\jdk-17',
    'C:\\Program Files\\Java\\jdk-23',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function resolveAndroidSdk() {
  if (process.env.ANDROID_HOME && fs.existsSync(process.env.ANDROID_HOME)) {
    return process.env.ANDROID_HOME;
  }
  if (process.env.ANDROID_SDK_ROOT && fs.existsSync(process.env.ANDROID_SDK_ROOT)) {
    return process.env.ANDROID_SDK_ROOT;
  }
  const candidates = [
    'D:\\Programs\\android-sdk',
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

if (!skipSync || !fs.existsSync(wwwDir)) {
  const syncResult = spawnSync(process.execPath, [path.join(__dirname, 'sync-web-assets.cjs')], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  if (syncResult.status !== 0) process.exit(syncResult.status || 1);
}

if (!fs.existsSync(androidDir)) {
  console.error(`[build-android] Missing Android project directory: ${androidDir}`);
  console.error('Run "npx cap add android" inside order-it-up-react-apk/ first.');
  process.exit(1);
}

const androidSdk = resolveAndroidSdk();
if (!androidSdk) {
  console.error('[build-android] Android SDK not found. Set ANDROID_HOME or ANDROID_SDK_ROOT.');
  process.exit(1);
}

const localPropsPath = path.join(androidDir, 'local.properties');
if (!fs.existsSync(localPropsPath)) {
  const escapedSdk = androidSdk.replace(/\\/g, '\\\\');
  fs.writeFileSync(localPropsPath, `sdk.dir=${escapedSdk}\n`, 'utf8');
}

const javaHome = resolveJavaHome();
const env = {
  ...process.env,
  ANDROID_HOME: androidSdk,
  ANDROID_SDK_ROOT: androidSdk,
  ...(javaHome ? { JAVA_HOME: javaHome } : {}),
};

if (isRelease) {
  const requiredSigningVars = [
    'OIU_ANDROID_KEYSTORE_PATH',
    'OIU_ANDROID_KEYSTORE_PASSWORD',
    'OIU_ANDROID_KEY_ALIAS',
    'OIU_ANDROID_KEY_PASSWORD',
  ];
  const missing = requiredSigningVars.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error(`[build-android] Release signing variables missing: ${missing.join(', ')}`);
    console.error('Set these environment variables externally or run without --release for a debug APK.');
    process.exit(1);
  }
}

const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const gradleTask = isRelease ? 'assembleRelease' : 'assembleDebug';

console.log(`[build-android] Running ${gradlew} ${gradleTask} (ANDROID_HOME=${androidSdk}${javaHome ? `, JAVA_HOME=${javaHome}` : ''})...`);
const buildResult = spawnSync(gradlew, [gradleTask, '--no-daemon'], {
  cwd: androidDir,
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (buildResult.error) throw buildResult.error;
if (buildResult.status !== 0) {
  process.exit(buildResult.status || 1);
}

const apkPath = isRelease
  ? path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
  : path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

if (!fs.existsSync(apkPath)) {
  console.error(`[build-android] Gradle succeeded but APK was not found at ${apkPath}`);
  process.exit(1);
}

const sizeMb = (fs.statSync(apkPath).size / (1024 * 1024)).toFixed(2);
console.log(`[build-android] APK built successfully: ${apkPath} (${sizeMb} MB)`);
