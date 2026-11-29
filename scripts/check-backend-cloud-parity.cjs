#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const cloudApiSrc = path.join(rootDir, 'apps', 'cloud-api', 'src');
const cloudMigrations = path.join(rootDir, 'apps', 'cloud-api', 'migrations');
const legacyBackendApi = path.join(rootDir, 'backend', 'src', 'api');
const legacyBackendMigrations = path.join(rootDir, 'backend', 'migrations');
const legacyBackendTypes = path.join(rootDir, 'backend', 'src', 'types', 'cloud-types.ts');

const errors = [];

if (!fs.existsSync(path.join(cloudApiSrc, 'index.ts'))) {
  errors.push('Missing canonical apps/cloud-api/src/index.ts');
}
if (!fs.existsSync(cloudMigrations) || fs.readdirSync(cloudMigrations).filter((f) => f.endsWith('.sql')).length === 0) {
  errors.push('Missing canonical SQL migrations in apps/cloud-api/migrations');
}
if (fs.existsSync(legacyBackendApi)) {
  errors.push('Duplicate backend/src/api directory must not exist; import from apps/cloud-api/src instead.');
}
if (fs.existsSync(legacyBackendMigrations)) {
  errors.push('Duplicate backend/migrations directory must not exist; use apps/cloud-api/migrations instead.');
}
if (fs.existsSync(legacyBackendTypes)) {
  errors.push('Duplicate backend/src/types/cloud-types.ts must not exist; use shared/cloud-types.ts instead.');
}

if (errors.length > 0) {
  console.error('❌ Single backend parity check failed:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('✅ Single canonical backend verified (apps/cloud-api/src + apps/cloud-api/migrations, zero duplicates).');
