import assert from 'node:assert/strict';
import test from 'node:test';

const schema = await import('../src/features/payments/schemas/payment.schema.ts');

const order = { id: 1, code: 'DH001', serviceType: 'DINE_IN', status: 'OPEN', table: { id: 1, code: 'B01' }, rental: null };
const shift = { id: 1, code: 'Ca 01' };
const cash = {
  id: 1, code: 'GD001', method: 'CASH', status: 'CONFIRMED', amount: 175_000, cashReceived: 200_000, change: 25_000,
  transferContent: null, bankReference: null, reconciliationReason: null, reportedAmount: null, shift, createdAt: '2026-12-10T03:10:00.000Z',
  refundRequest: null, resolvedAt: null,
};
const transfer = {
  ...cash, id: 2, code: 'GD002', method: 'BANK_TRANSFER', status: 'PENDING', cashReceived: null, change: null, transferContent: 'CAFEINN DH001 GD002',
};
const summary = {
  order, paymentState: 'UNPAID',
  items: [{ id: 1, name: 'Cà phê sữa', notes: 'Ít đá', quantity: 2, cancelledQuantity: 0, unitPrice: 35_000, amount: 70_000 }],
  surcharges: [{ id: 1, label: 'Acoustic', unitPrice: 30_000, quantity: 2, amount: 60_000 }],
  roomCharges: [],
  amounts: { items: 115_000, surcharges: 60_000, roomCharge: 0, total: 175_000, paid: 0, due: 175_000, refunded: 0 },
  activePayment: null, unresolvedPayments: [], lastPayment: null, shift, allowedActions: ['PAY_CASH', 'PAY_QR'], blockers: [],
  refunds: [{ id: 1, code: 'YC001', status: 'COMPLETED', processing: false, amount: 20_000, method: 'CASH', completedAt: '2026-12-10T04:00:00.000Z' }],
};
const qr = { imageDataUrl: 'data:image/svg+xml;base64,AAAA', transferContent: 'CAFEINN DH001 GD002', amount: 175_000, accountLabel: 'MB Bank', expiresAt: null };
const receipt = {
  id: 1, code: 'BL001', paymentId: 1, issuedAt: '2026-12-10T03:11:00.000Z', order: { ...order, status: 'PAID' }, shift,
  items: summary.items, surcharges: summary.surcharges, roomCharges: [{
    rentalId: 7, room: { code: 'P02', name: 'Phòng Lá' }, checkedInAt: '2026-12-10T02:30:00.000Z', checkedOutAt: '2026-12-10T03:10:00.000Z', billedMinutes: 60, amount: 60_000,
  }],
  amounts: { items: 115_000, surcharges: 60_000, roomCharge: 60_000, total: 235_000 }, method: 'CASH', amountReceived: 250_000, change: 15_000, bankReference: null,
};

test('payment DTOs parse', () => {
  assert.equal(schema.paymentSummarySchema.parse(summary).amounts.due, 175_000);
  assert.equal(schema.paymentSchema.parse(cash).change, 25_000);
  assert.equal(schema.paymentSchema.parse(transfer).cashReceived, null);
  assert.equal(schema.paymentResultSchema.parse({ payment: cash, summary }).payment.code, 'GD001');
  assert.equal(schema.qrResultSchema.parse({ payment: transfer, qr, summary }).qr.amount, 175_000);
  assert.equal(schema.paymentDetailSchema.parse({ payment: transfer, qr: null, summary }).qr, null);
  assert.equal(schema.receiptResultSchema.parse({ receipt, firstIssue: true }).receipt.code, 'BL001');
  assert.equal(schema.orderReceiptSchema.parse(null), null);
  // BL-062: the request on a collection and its resolution, and the order's refunds.
  assert.equal(schema.paymentSchema.safeParse({ ...transfer, refundRequest: { id: 1, code: 'YC001', status: 'APPROVED' }, resolvedAt: '2026-12-10T04:00:00.000Z' }).success, true);
  assert.equal(schema.paymentSchema.safeParse({ ...cash, refundRequest: undefined }).success, false);
  assert.equal(schema.paymentSummarySchema.safeParse({ ...summary, refunds: undefined }).success, false);
  assert.equal(schema.paymentSummarySchema.safeParse({ ...summary, amounts: { ...summary.amounts, refunded: -1 } }).success, false);
  assert.equal(schema.paymentSchema.parse({ ...transfer, status: 'NEEDS_RECONCILIATION', reconciliationReason: 'AMOUNT_MISMATCH', reportedAmount: 170_000 }).reportedAmount, 170_000);
});

test('cash and transfer fields must agree with the method', () => {
  assert.throws(() => schema.paymentSchema.parse({ ...cash, cashReceived: 100_000, change: 0 })); // less than the amount
  assert.throws(() => schema.paymentSchema.parse({ ...cash, change: 20_000 })); // wrong change
  assert.throws(() => schema.paymentSchema.parse({ ...cash, cashReceived: null, change: null })); // cash without the amount handed over
  assert.throws(() => schema.paymentSchema.parse({ ...transfer, cashReceived: 175_000, change: 0 })); // a transfer has no cash
});

test('unknown states, reasons, actions and malformed values fail', () => {
  assert.throws(() => schema.paymentSchema.parse({ ...cash, status: 'REFUNDED' }));
  assert.throws(() => schema.paymentSchema.parse({ ...transfer, reconciliationReason: 'BANK_DOWN' }));
  assert.throws(() => schema.paymentSummarySchema.parse({ ...summary, paymentState: 'PARTIAL' }));
  assert.throws(() => schema.paymentSummarySchema.parse({ ...summary, allowedActions: ['REFUND'] }));
  assert.throws(() => schema.paymentSummarySchema.parse({ ...summary, blockers: ['BANK_DOWN'] }));
  assert.throws(() => schema.paymentSchema.parse({ ...cash, amount: 1.5 }));
  assert.throws(() => schema.paymentSchema.parse({ ...cash, amount: -1 }));
  assert.throws(() => schema.paymentSchema.parse({ ...cash, createdAt: 'yesterday' }));
  assert.throws(() => schema.qrInstructionSchema.parse({ ...qr, imageDataUrl: 'https://example.com/qr.png' }));
  assert.throws(() => schema.receiptSchema.parse({ ...receipt, method: 'CARD' }));
});

test('contract drift fails: a missing or renamed field is rejected', () => {
  const without = <T extends object>(value: T, key: keyof T) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
  assert.throws(() => schema.paymentSummarySchema.parse({ ...summary, amounts: without(summary.amounts, 'due') }));
  assert.throws(() => schema.paymentSchema.parse(without(cash, 'shift')));
  const { amountReceived, ...renamed } = receipt;
  assert.throws(() => schema.receiptSchema.parse({ ...renamed, cashReceived: amountReceived }));
  assert.throws(() => schema.receiptResultSchema.parse({ receipt }));
});
