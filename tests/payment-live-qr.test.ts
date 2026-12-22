import assert from 'node:assert/strict';
import test from 'node:test';
import { liveQrDeadline } from '../src/features/payments/customer-display.ts';

test('a live QR expires at the earlier of BE expiry and the display lease', () => {
  const expiresAt = '2026-12-23T00:02:00.000Z';
  const expiry = Date.parse(expiresAt);
  assert.equal(liveQrDeadline({ expiresAt, freshUntil: expiry - 500 }), expiry - 500);
  assert.equal(liveQrDeadline({ expiresAt, freshUntil: expiry + 500 }), expiry);
});
