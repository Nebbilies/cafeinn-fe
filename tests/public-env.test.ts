import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const envModule = new URL('../src/shared/config/env.ts', import.meta.url).href;

function readEnv(base: string, orders = 'false', preparation = 'false') {
  return spawnSync(process.execPath, [
    '--input-type=module', '-e',
    `import { publicEnvironment, liveOrdersEnabled } from ${JSON.stringify(envModule)};
     console.log(JSON.stringify([publicEnvironment.apiBaseUrl, liveOrdersEnabled]));`,
  ], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NEXT_PUBLIC_API_BASE_URL: base,
      NEXT_PUBLIC_LIVE_ORDERS: orders,
      NEXT_PUBLIC_LIVE_PREPARATION: preparation,
    },
  });
}

test('public API base accepts HTTPS, same-origin proxy and HTTP loopback', () => {
  for (const [input, expected] of [
    ['https://api.example.test/api/v1/', 'https://api.example.test/api/v1'],
    ['/api/v1', '/api/v1'],
    ['http://localhost:4000/api/v1', 'http://localhost:4000/api/v1'],
    ['http://127.23.4.5:4000/api/v1', 'http://127.23.4.5:4000/api/v1'],
    ['http://[::1]:4000/api/v1', 'http://[::1]:4000/api/v1'],
  ]) {
    const result = readEnv(input);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [expected, false]);
  }
});

test('public API base rejects remote HTTP, non-HTTP transports and invalid URLs', () => {
  for (const input of ['http://api.example.test/api/v1', 'http://127.example.test/api/v1', 'http://localhost.example.test',
    'http://192.168.1.2/api/v1', 'ftp://localhost', '//localhost/api/v1', '/other', 'invalid']) {
    const result = readEnv(input);
    assert.equal(result.status, 1, input);
    assert.match(result.stderr, /ZodError/, input);
  }
});

test('orders are live only when both orders and preparation are enabled', () => {
  for (const [orders, preparation, expected] of [
    ['false', 'true', false],
    ['true', 'false', false],
    ['true', 'true', true],
  ] as const) {
    const result = readEnv('/api/v1', orders, preparation);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), ['/api/v1', expected]);
  }
});
