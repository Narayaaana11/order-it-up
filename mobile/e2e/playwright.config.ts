import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

const rootDir = path.resolve(__dirname, '..', '..');

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL: 'http://localhost:3010',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node tests/run-electron-node-test.cjs tests/e2e-server.cjs',
      url: 'http://localhost:3003/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      cwd: rootDir,
      env: {
        ...process.env,
        E2E_TASK_LOCAL_PORTS: '1',
        E2E_BASE_URL: 'http://localhost:3001',
        E2E_KDS_BASE_URL: 'http://localhost:3002',
        E2E_SERVER_APP_BASE_URL: 'http://localhost:3003',
      },
    },
    {
      command: 'node mobile/e2e/serve-web.cjs',
      url: 'http://localhost:3010/',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      cwd: rootDir,
    },
  ],
  projects: [
    {
      name: 'chromium-desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
