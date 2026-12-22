import assert from 'node:assert/strict';
import test from 'node:test';
import { livePaymentPath, livePaymentSourceAllowed, parsePaymentEntry } from '../src/features/payments/payment-view.ts';

test('rooms-only live entry preserves a verified rental context', () => {
  const url = new URL(livePaymentPath(7, 'rental', 91), 'http://localhost');
  assert.equal(url.pathname, '/portal/sales/live-payment');
  const entry = parsePaymentEntry(url.searchParams);
  assert.equal(entry?.source, 'live');
  assert.equal(entry?.rentalId, 91);
  assert.equal(livePaymentSourceAllowed(entry!, true, false), true);
  assert.equal(livePaymentSourceAllowed(entry!, false, true), false);
});

test('a legacy link in a mixed deployment cannot select a live-source record', () => {
  const entry = parsePaymentEntry(new URLSearchParams('order=7'))!;
  assert.equal(livePaymentSourceAllowed(entry, true, true), false);
});
