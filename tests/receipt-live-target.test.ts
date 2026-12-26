import { matchingReceiptAllocations } from '../src/features/payments/payment-live-allocation.ts';
﻿import assert from 'node:assert/strict';
import { test } from 'node:test';
import { receiptCanIssue, receiptMatchesTarget } from '../src/features/payments/api/receipt-live.api.ts';
import { liveReceiptRecipient, liveReceiptSchema } from '../src/features/payments/schemas/receipt-live.schema.ts';

test('a transaction receipt must match its verified order and rental allocation', () => {
  const instant = '2026-12-25T00:00:00.000Z';
  const receipt = liveReceiptSchema.parse({
    receiptId: 7, transactionId: 8, transactionCode: 'T8', issuedAt: instant, transactionCreatedAt: instant,
    documentLabel: 'Internal receipt', isLegalInvoice: false, disclaimer: 'Internal', copyKind: 'ORIGINAL',
    isCopy: false, currency: 'VND',
    payment: { method: 'CASH', cashTendered: 20, change: 0, transferContent: null, bankReference: null },
    groups: { items: [], surcharges: [], discounts: [], roomCharges: [{ orderId: 5, orderCode: 'O5', roomRentalId: 6,
      roomId: 4, roomCode: 'R4', roomName: 'Room', checkedInAt: instant, checkedOutAt: instant, amount: 20, allocatedAmount: 20 }] },
    totals: { itemsAmount: 0, surchargesAmount: 0, roomChargesAmount: 20, discountAmount: 0, transactionAmount: 20 },
  });
  assert.equal(receiptMatchesTarget(receipt, { transactionId: 8, orderId: 5, rentalId: 6 }), true);
  assert.equal(receiptMatchesTarget(receipt, { transactionId: 9, orderId: 5, rentalId: 6 }), false);
  assert.equal(receiptMatchesTarget(receipt, { transactionId: 8, orderId: 7, rentalId: 6 }), false);
  assert.equal(receiptMatchesTarget(receipt, { transactionId: 8, orderId: 5, rentalId: 7 }), false);
});

test('reconciliation evidence matches the exact source kind, identifier and amount', () => {
  const planned = [{ eventSurchargeId: 6, amount: 10 }, { roomRentalId: 6, amount: 20 }];
  assert.equal(matchingReceiptAllocations(planned, [...planned].reverse()), true);
  assert.equal(matchingReceiptAllocations(planned, [{ orderId: 6, amount: 10 }, planned[1]]), false);
  assert.equal(matchingReceiptAllocations(planned, [{ eventSurchargeId: 6, amount: 11 }, planned[1]]), false);
  assert.equal(matchingReceiptAllocations(planned, [planned[0], { roomRentalId: 9, amount: 20 }]), false);
});

test('BH10 requires room allocation evidence for the exact collection before issuing', () => {
  const target = { transactionId: 8, orderId: 5, rentalId: 6 };
  assert.equal(receiptCanIssue(target, { transactionId: 8 }), false);
  assert.equal(receiptCanIssue(target, { transactionId: 8, rentalIds: [] }), false);
  assert.equal(receiptCanIssue(target, { transactionId: 8, rentalIds: [7] }), false);
  assert.equal(receiptCanIssue(target, { transactionId: 9, rentalIds: [6] }), false);
  assert.equal(receiptCanIssue(target, { transactionId: 8, rentalIds: [6] }), true);
  assert.equal(receiptCanIssue({ transactionId: 8, orderId: 5 }, { transactionId: 8 }), true);
});

test('receipt delivery caps the recipient at the backend limit', () => {
  const address = 'a'.repeat(60) + '@' + 'b'.repeat(35) + '.com';
  assert.equal(address.length, 100);
  assert.equal(liveReceiptRecipient.safeParse(address).success, true);
  assert.equal(liveReceiptRecipient.safeParse('a' + address).success, false);
  assert.equal(liveReceiptRecipient.safeParse(null).success, false);
});

test('reconciliation allocation comparison preserves multiplicity regardless of order', () => {
  const surcharge = { eventSurchargeId: 6, amount: 10 };
  const rental = { roomRentalId: 6, amount: 20 };
  assert.equal(matchingReceiptAllocations([surcharge, rental, surcharge], [rental, surcharge, surcharge]), true);
  assert.equal(matchingReceiptAllocations([surcharge, rental, surcharge], [rental, surcharge, rental]), false);
  assert.equal(matchingReceiptAllocations([surcharge, rental, surcharge], [rental, surcharge]), false);
});
