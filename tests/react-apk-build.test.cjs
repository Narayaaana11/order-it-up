const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');

test('order-it-up-react-apk Capacitor configuration is valid', () => {
  const capConfig = fs.readFileSync(
    path.join(repoRoot, 'order-it-up-react-apk', 'capacitor.config.ts'),
    'utf8',
  );
  assert.match(capConfig, /appId:\s*'com\.orderitup\.reactpos'/);
  assert.match(capConfig, /appName:\s*'Order It Up'/);
  assert.match(capConfig, /webDir:\s*'www'/);
});

test('OrderItUpNativePlugin is implemented and registered in MainActivity', () => {
  const pluginPath = path.join(
    repoRoot,
    'order-it-up-react-apk',
    'android',
    'app',
    'src',
    'main',
    'java',
    'com',
    'orderitup',
    'reactpos',
    'OrderItUpNativePlugin.java',
  );
  const mainActivityPath = path.join(
    repoRoot,
    'order-it-up-react-apk',
    'android',
    'app',
    'src',
    'main',
    'java',
    'com',
    'orderitup',
    'reactpos',
    'MainActivity.java',
  );

  assert.equal(fs.existsSync(pluginPath), true);
  assert.equal(fs.existsSync(mainActivityPath), true);

  const pluginSrc = fs.readFileSync(pluginPath, 'utf8');
  assert.match(pluginSrc, /@CapacitorPlugin\(name = "OrderItUpNative"\)/);
  assert.match(pluginSrc, /sqliteTransaction/);
  assert.match(pluginSrc, /secureSet/);
  assert.match(pluginSrc, /printEscPosTcp/);

  const mainSrc = fs.readFileSync(mainActivityPath, 'utf8');
  assert.match(mainSrc, /registerPlugin\(OrderItUpNativePlugin\.class\)/);
});

test('desktop-ui api.ts excludes Capacitor from window.location.origin cloud fallback', () => {
  const apiSrc = fs.readFileSync(
    path.join(repoRoot, 'desktop-ui', 'src', 'lib', 'api.ts'),
    'utf8',
  );
  assert.match(apiSrc, /!isCapacitorEnvironment\(\)/);
  assert.match(apiSrc, /enqueueOutboxInTransaction/);
});

test('android-db.ts preserves business records and prunes only delivered outbox rows', () => {
  const dbSrc = fs.readFileSync(
    path.join(repoRoot, 'desktop-ui', 'src', 'lib', 'platform', 'android-db.ts'),
    'utf8',
  );
  assert.match(dbSrc, /DELETE FROM sync_outbox WHERE status = 'delivered'/);
  assert.doesNotMatch(dbSrc, /DELETE FROM orders/i);
  assert.doesNotMatch(dbSrc, /DELETE FROM payments/i);
});
