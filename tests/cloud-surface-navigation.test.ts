import assert from 'node:assert/strict';
import { isDesktopOnlyRoute, shouldHideInCloud } from '../desktop-ui/src/lib/cloud-surface';

assert.equal(isDesktopOnlyRoute('/settings'), false, 'settings is unified across Web and Desktop');
assert.equal(isDesktopOnlyRoute('/settings?tab=kds'), false);
assert.equal(isDesktopOnlyRoute('/whatsapp'), false);
assert.equal(isDesktopOnlyRoute('/ai-insights'), false);
assert.equal(isDesktopOnlyRoute('/online-orders'), false);
assert.equal(isDesktopOnlyRoute('/customers'), false);
assert.equal(isDesktopOnlyRoute('/pos'), false);

assert.equal(shouldHideInCloud('/settings', false), false, 'web shares settings with desktop');
assert.equal(shouldHideInCloud('/settings', true), false, 'the desktop shell keeps settings');
assert.equal(shouldHideInCloud('/pos', false), false, 'web shares POS with desktop');
assert.equal(shouldHideInCloud('/customers', false), false);

console.log('Unified Web + Desktop navigation surface gate passed.');
