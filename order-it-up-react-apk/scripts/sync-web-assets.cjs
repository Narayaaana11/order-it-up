const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(projectRoot, '..');
const desktopUiDir = path.join(repoRoot, 'desktop-ui');
const desktopOutDir = path.join(desktopUiDir, 'out');
const wwwDir = path.join(projectRoot, 'www');
const androidDir = path.join(projectRoot, 'android');

const args = new Set(process.argv.slice(2));
const skipBuild = args.has('--skip-build');
const skipCapSync = args.has('--skip-cap-sync');

function run(cmd, cmdArgs, cwd, envOverrides = {}, useShell = false) {
  const result = spawnSync(cmd, cmdArgs, {
    cwd,
    env: { ...process.env, ...envOverrides },
    stdio: 'inherit',
    shell: useShell,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

if (!skipBuild) {
  console.log('[sync-web-assets] Building desktop-ui static export (NEXT_BUILD_MODE=web)...');
  const nextCli = require.resolve('next/dist/bin/next', { paths: [desktopUiDir] });
  run(process.execPath, [nextCli, 'build', '--webpack'], desktopUiDir, {
    NEXT_BUILD_MODE: 'web',
  }, false);
}

if (!fs.existsSync(desktopOutDir)) {
  console.error(`[sync-web-assets] Missing static export directory: ${desktopOutDir}`);
  process.exit(1);
}

console.log(`[sync-web-assets] Copying ${desktopOutDir} -> ${wwwDir}`);
fs.rmSync(wwwDir, { recursive: true, force: true });
fs.cpSync(desktopOutDir, wwwDir, { recursive: true });

const requiredRoutes = [
  'index.html',
  'auth/login/index.html',
  'pos/index.html',
  'tables/index.html',
  'kds/index.html',
  'dashboard/index.html',
  'tablet-pos/index.html',
  'tablet-waiter/index.html',
  'orders/index.html',
  'settings/index.html',
];

for (const route of requiredRoutes) {
  const fullPath = path.join(wwwDir, route);
  if (!fs.existsSync(fullPath)) {
    console.error(`[sync-web-assets] Missing required exported route: ${route}`);
    process.exit(1);
  }
}

const nextStaticDir = path.join(wwwDir, '_next', 'static');
if (!fs.existsSync(nextStaticDir)) {
  console.error(`[sync-web-assets] Missing _next/static assets in ${wwwDir}`);
  process.exit(1);
}

if (!skipCapSync && fs.existsSync(androidDir)) {
  console.log('[sync-web-assets] Running npx cap sync android...');
  run('npx', ['cap', 'sync', 'android'], projectRoot, {}, process.platform === 'win32');
}

console.log('[sync-web-assets] Web assets synced successfully.');
