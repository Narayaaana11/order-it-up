const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const wwwDir = path.join(projectRoot, 'www');
const androidDir = path.join(projectRoot, 'android');

const checks = [];
function assertCheck(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
  if (!condition) {
    console.error(`[FAIL] ${name}${detail ? `: ${detail}` : ''}`);
  } else {
    console.log(`[PASS] ${name}${detail ? ` (${detail})` : ''}`);
  }
}

assertCheck('www directory exists', fs.existsSync(wwwDir), wwwDir);
assertCheck('www/index.html exists', fs.existsSync(path.join(wwwDir, 'index.html')));
assertCheck('www/auth/login/index.html exists', fs.existsSync(path.join(wwwDir, 'auth', 'login', 'index.html')));
assertCheck('www/pos/index.html exists', fs.existsSync(path.join(wwwDir, 'pos', 'index.html')));
assertCheck('www/tables/index.html exists', fs.existsSync(path.join(wwwDir, 'tables', 'index.html')));
assertCheck('www/kds/index.html exists', fs.existsSync(path.join(wwwDir, 'kds', 'index.html')));
assertCheck('www/_next/static exists', fs.existsSync(path.join(wwwDir, '_next', 'static')));

assertCheck('android project exists', fs.existsSync(androidDir), androidDir);
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
assertCheck('AndroidManifest.xml exists', fs.existsSync(manifestPath));

if (fs.existsSync(manifestPath)) {
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  assertCheck('INTERNET permission declared', manifest.includes('android.permission.INTERNET'));
  assertCheck('ACCESS_NETWORK_STATE permission declared', manifest.includes('android.permission.ACCESS_NETWORK_STATE'));
}

const stringsPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
if (fs.existsSync(stringsPath)) {
  const stringsXml = fs.readFileSync(stringsPath, 'utf8');
  assertCheck('App name is Order It Up', stringsXml.includes('Order It Up'));
}

const debugApkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const requireApk = process.argv.includes('--require-apk');
if (fs.existsSync(debugApkPath)) {
  const size = fs.statSync(debugApkPath).size;
  assertCheck('Debug APK exists and is non-empty', size > 100_000, `${(size / (1024 * 1024)).toFixed(2)} MB`);
} else if (requireApk) {
  assertCheck('Debug APK exists', false, debugApkPath);
} else {
  console.log(`[INFO] Debug APK not yet built at ${debugApkPath}`);
}

const failed = checks.filter((c) => !c.ok);
if (failed.length > 0) {
  console.error(`\n[verify-android-build] ${failed.length} check(s) failed.`);
  process.exit(1);
}

console.log(`\n[verify-android-build] All ${checks.length} check(s) passed.`);
