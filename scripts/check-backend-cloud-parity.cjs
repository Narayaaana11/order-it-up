#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const cloudApiSrc = path.join(rootDir, 'apps', 'cloud-api', 'src');
const cloudMigrations = path.join(rootDir, 'apps', 'cloud-api', 'migrations');
const legacyBackendDir = path.join(rootDir, 'backend');

const errors = [];

if (!fs.existsSync(path.join(cloudApiSrc, 'index.ts'))) {
  errors.push('Missing canonical apps/cloud-api/src/index.ts');
}
if (!fs.existsSync(cloudMigrations) || fs.readdirSync(cloudMigrations).filter((f) => f.endsWith('.sql')).length === 0) {
  errors.push('Missing canonical SQL migrations in apps/cloud-api/migrations');
}
if (fs.existsSync(legacyBackendDir)) {
  errors.push('Legacy backend/ directory must not exist; apps/cloud-api is the single canonical backend.');
}

if (errors.length > 0) {
  console.error('❌ Single backend check failed:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('✅ Single canonical Cloudflare backend verified (apps/cloud-api/).');
