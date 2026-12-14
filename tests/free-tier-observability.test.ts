/**
 * Free-Tier Observability Adapters Unit Tests
 *
 * Verifies offline-first fail-open/no-op behavior, DSN parsing, and HTTP
 * payload formatting for Sentry/Bugsink/GlitchTip, Healthchecks.io,
 * Aptabase, PostHog, and GrowthBook.
 *
 * Usage: node tests/run-electron-node-test.cjs tests/free-tier-observability.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSentryDsn,
  captureSentryException,
  pingHeartbeat,
  trackAptabaseEvent,
  trackPostHogEvent,
  getFeatureFlags,
} from '../main/services/free-tier-observability';

test('parseSentryDsn parses valid Sentry/Bugsink/GlitchTip DSNs and rejects invalid ones', () => {
  const parsed = parseSentryDsn('https://abc123def@o123.ingest.sentry.io/456789');
  assert.deepEqual(parsed, {
    endpoint: 'https://o123.ingest.sentry.io/api/456789/envelope/',
    publicKey: 'abc123def',
    projectId: '456789',
  });

  assert.equal(parseSentryDsn(''), null);
  assert.equal(parseSentryDsn('not-a-url'), null);
  assert.equal(parseSentryDsn('https://no-key.example.com/123'), null);
  assert.equal(parseSentryDsn('https://key@example.com/'), null);
});

test('all observability adapters no-op safely when FLO_MATRIX_OFFLINE=1', async () => {
  const prevOffline = process.env.FLO_MATRIX_OFFLINE;
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;

  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  process.env.FLO_MATRIX_OFFLINE = '1';
  try {
    assert.equal(await captureSentryException(new Error('boom'), { dsn: 'https://k@host.io/1' }), false);
    assert.equal(await pingHeartbeat('https://hc-ping.com/test-uuid', 'ok'), false);
    assert.equal(await trackAptabaseEvent('app_launch', undefined, { appKey: 'A-US-123' }), false);
    assert.equal(await trackPostHogEvent('user-1', 'signup', undefined, { apiKey: 'phc_test' }), false);
    const flags = await getFeatureFlags({ beta_printer: false }, { clientKey: 'sdk-test' });
    assert.deepEqual(flags, { beta_printer: false });
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevOffline === undefined) delete process.env.FLO_MATRIX_OFFLINE;
    else process.env.FLO_MATRIX_OFFLINE = prevOffline;
  }
});

test('captureSentryException sends valid Sentry envelope when configured', async () => {
  const prevOffline = process.env.FLO_MATRIX_OFFLINE;
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];

  delete process.env.FLO_MATRIX_OFFLINE;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
  }) as typeof fetch;

  try {
    const ok = await captureSentryException(new Error('printer timeout'), {
      dsn: 'https://pub123@bugsink.example.com/42',
      release: '1.2.3',
      tags: { handler: 'uncaughtException' },
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://bugsink.example.com/api/42/envelope/');
    assert.equal(calls[0].init?.method, 'POST');
    const body = String(calls[0].init?.body || '');
    assert.ok(body.includes('"release":"1.2.3"'));
    assert.ok(body.includes('"value":"printer timeout"'));
    assert.ok(body.includes('"handler":"uncaughtException"'));
  } finally {
    globalThis.fetch = originalFetch;
    if (prevOffline !== undefined) process.env.FLO_MATRIX_OFFLINE = prevOffline;
  }
});

test('pingHeartbeat appends /fail on failure and no-ops when url is missing', async () => {
  const prevOffline = process.env.FLO_MATRIX_OFFLINE;
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];

  delete process.env.FLO_MATRIX_OFFLINE;
  globalThis.fetch = (async (url: string | URL | Request) => {
    urls.push(String(url));
    return new Response('OK', { status: 200 });
  }) as typeof fetch;

  try {
    assert.equal(await pingHeartbeat(undefined, 'ok'), false);
    assert.equal(await pingHeartbeat('https://hc-ping.com/uuid-1/', 'ok'), true);
    assert.equal(await pingHeartbeat('https://hc-ping.com/uuid-1/', 'fail'), true);
    assert.deepEqual(urls, ['https://hc-ping.com/uuid-1', 'https://hc-ping.com/uuid-1/fail']);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevOffline !== undefined) process.env.FLO_MATRIX_OFFLINE = prevOffline;
  }
});

test('getFeatureFlags merges remote GrowthBook defaults and falls back on network error', async () => {
  const prevOffline = process.env.FLO_MATRIX_OFFLINE;
  const originalFetch = globalThis.fetch;

  delete process.env.FLO_MATRIX_OFFLINE;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ features: { new_kds: { defaultValue: true } } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  try {
    const merged = await getFeatureFlags({ new_kds: false, offline_safe: true }, { clientKey: 'sdk-abc' });
    assert.deepEqual(merged, { new_kds: true, offline_safe: true });

    globalThis.fetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;
    const fallback = await getFeatureFlags({ new_kds: false }, { clientKey: 'sdk-abc' });
    assert.deepEqual(fallback, { new_kds: false });
  } finally {
    globalThis.fetch = originalFetch;
    if (prevOffline !== undefined) process.env.FLO_MATRIX_OFFLINE = prevOffline;
  }
});
