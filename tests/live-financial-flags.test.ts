import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';

test('receipt delivery requires its own setting and the receipt master flag', () => {
  const script = "import * as env from './src/shared/config/env.ts'; console.log(JSON.stringify([env.liveReceiptsEnabled, env.liveRefundsEnabled, env.liveReceiptPrint, env.liveReceiptEmail]));";
  for (const [enabled, print, expected] of [
    ['false', 'browser', [false, false, null, false]],
    ['true', 'invalid', [true, false, null, true]],
    ['true', 'backend', [true, false, 'backend', true]],
  ] as const) {
    const processResult = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, NEXT_PUBLIC_LIVE_RECEIPTS: enabled, NEXT_PUBLIC_LIVE_REFUNDS: 'false',
        NEXT_PUBLIC_LIVE_RECEIPT_PRINT: print, NEXT_PUBLIC_LIVE_RECEIPT_EMAIL: 'true' },
      encoding: 'utf8',
    });
    assert.equal(processResult.status, 0, processResult.stderr);
    assert.deepEqual(JSON.parse(processResult.stdout), expected);
  }
});
