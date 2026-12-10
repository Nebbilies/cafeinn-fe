import assert from 'node:assert/strict';
import test from 'node:test';

const { isEmailAddress } = await import('../src/features/payments/email-address.ts');
const { validateReceiptEmail } = await import('../src/features/payments/payment-view.ts');
const { setupPayments, rejects } = await import('./support/payment-fixture.ts');

const valid = ['a@b.co', 'khach@cafeinn.vn', 'first.last+tag@mail.example.com', 'a@b.c', 'x@sub.domain.vn', 'A@B.VN'];
const invalid = ['', 'plain', '@b.co', 'a@', 'a@b', 'a@.co', 'a@b.', 'a@@b.co', 'a@b@c.co', 'a b@c.co', 'a@b .co', 'a@b.co\t', '.@', 'a@.'];

test('R6: one email check for the form and the store, the same answers as before', () => {
  for (const email of valid) assert.equal(isEmailAddress(email), true, email);
  for (const email of invalid) assert.equal(isEmailAddress(email), false, JSON.stringify(email));
  for (const email of valid) assert.equal(validateReceiptEmail(email), null, email);
  for (const email of invalid.filter((item) => item.trim() !== '' && item.trim() === item)) {
    assert.equal(validateReceiptEmail(email), 'apiErrors.INVALID_EMAIL', JSON.stringify(email));
  }
});

test('R6: a 10,000-character input is answered at once, by the form and by the store', () => {
  const long = [`${'a'.repeat(10_000)}`, `${'a@'.repeat(5_000)}`, `${'a'.repeat(9_998)}@`, `${'@'.repeat(10_000)}`, `a@${'b'.repeat(9_998)}`];
  const started = performance.now();
  for (const text of long) {
    assert.equal(isEmailAddress(text), false);
    assert.equal(validateReceiptEmail(text), 'apiErrors.INVALID_EMAIL');
  }
  assert.equal(isEmailAddress(`a@${'b'.repeat(9_995)}.vn`), true);
  assert.ok(performance.now() - started < 50, 'linear time');

  const env = setupPayments('10:00');
  const order = env.tableOrder(1, true);
  const { payment } = env.payments.payCash(order.id, { expectedAmount: 175_000, cashReceived: 175_000, requestId: env.id() });
  rejects(() => env.receipts.issueReceipt(payment.id, { channel: 'EMAIL', email: `${'a@'.repeat(5_000)}`, requestId: env.id() }), 'INVALID_EMAIL');
  rejects(() => env.receipts.issueReceipt(payment.id, { channel: 'EMAIL', email: 'a@b', requestId: env.id() }), 'INVALID_EMAIL');
  assert.equal(env.receipts.issueReceipt(payment.id, { channel: 'EMAIL', email: 'khach@cafeinn.vn', requestId: env.id() }).firstIssue, true);
});
