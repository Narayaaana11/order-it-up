import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

export interface CloudHarnessClient {
  url: string;
  seed: {
    orgId: string;
    restaurantId: string;
    branchId: string;
    terminalId: string;
    terminalToken: string;
    revokedTerminalId: string;
    revokedTerminalToken: string;
    ownerEmail: string;
    ownerPassword: string;
    ownerJwt: string;
  };
  setOutage: (enabled: boolean) => Promise<void>;
  setForce500: (enabled: boolean) => Promise<void>;
  setTerminalStatus: (terminalId: string, status: 'active' | 'revoked') => Promise<void>;
  inspect: () => Promise<{
    syncedOrders: any[];
    syncEvents: any[];
    syncedClosures: any[];
    customerPayments: any[];
    masterProducts: any[];
    qrOrders: any[];
  }>;
  close: () => Promise<void>;
}

export async function launchCloudApiHarness(): Promise<CloudHarnessClient> {
  const repoRoot = path.resolve(__dirname, '..', '..', '..');
  const child: ChildProcess = spawn(
    'node',
    ['tests/run-electron-node-test.cjs', 'tests/helpers/cloud-api-e2e-harness.ts'],
    {
      cwd: repoRoot,
      env: { ...process.env, CLOUD_E2E_PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  const url = await new Promise<string>((resolve, reject) => {
    let buffer = '';
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for Cloud API harness. Output:\n${buffer}`));
    }, 30_000);

    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      buffer += text;
      const match = /CLOUD_E2E_READY\s+url=(http:\/\/[^\s]+)/.exec(buffer);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    };

    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Cloud API harness exited early with code ${code}. Output:\n${buffer}`));
    });
  });

  const seedRes = await fetch(`${url}/__e2e__/seed`);
  const seed = await seedRes.json();

  return {
    url,
    seed,
    setOutage: async (enabled: boolean) => {
      await fetch(`${url}/__e2e__/outage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
    },
    setForce500: async (enabled: boolean) => {
      await fetch(`${url}/__e2e__/force500`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
    },
    setTerminalStatus: async (terminalId: string, status: 'active' | 'revoked') => {
      await fetch(`${url}/__e2e__/terminal-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminalId, status }),
      });
    },
    inspect: async () => {
      const res = await fetch(`${url}/__e2e__/inspect`);
      return res.json();
    },
    close: async () => {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 2000);
        child.once('exit', () => {
          clearTimeout(t);
          resolve();
        });
      });
    },
  };
}
