import type { PaymentFixtureState } from '../api/payment-fixture-state.ts';

/**
 * Temporary business values. The backend owns every one of them; they are collected here so they
 * can be replaced in one place. See "Backend gaps" in docs/payment-and-receipts.md.
 */
export const paymentFixturePolicy = {
  /** P11: BH05 refreshes a pending QR this often (D5). */
  pollIntervalMs: 3_000,
  /** R6: longest receipt email address. */
  maxEmailLength: 100,
  /** R6: an address ending with this domain simulates a failed email delivery. */
  failingEmailDomain: '@fail.test',
  /** D11: quick cash amounts above the due amount. */
  quickAmountSteps: [50_000, 100_000, 200_000, 500_000],
  /** G2: bank account shown under the QR. */
  accountLabel: 'MB Bank · 0123456789 · CAFEINN',
};

export type PaymentFixturePolicy = typeof paymentFixturePolicy;

/** Session storage key of the cash "error after collection" demo flag (P7, 4a). */
export const fixturePaymentStorageKey = 'cafeinn.fixture.payment';
const failAfterCollect = 'fail-after-collect';

/**
 * Reads and clears the one-shot 4a demo flag: the next cash confirmation takes the 4a path. Any
 * storage failure means the flag is off.
 */
export function readFixturePaymentFlag(getStorage: () => Pick<Storage, 'getItem' | 'removeItem'> | undefined): boolean {
  try {
    const storage = getStorage();
    if (storage?.getItem(fixturePaymentStorageKey) !== failAfterCollect) return false;
    storage.removeItem(fixturePaymentStorageKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * The illustrative QR (Figma Cafe/Payment/DemoQR): a fixed 21×21 pattern with three finder
 * squares, drawn as SVG and encoded as a data URL. It encodes nothing (D27, "QR minh họa").
 */
export function fixtureQrImage(): string {
  const size = 21;
  const cells: string[] = [];
  const finder = (x: number, y: number) => x < 7 && y < 7 && (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4));
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inFinder = finder(x, y) || finder(size - 1 - x, y) || finder(x, size - 1 - y);
      const nearFinder = (x < 8 && y < 8) || (x > size - 9 && y < 8) || (x < 8 && y > size - 9);
      const filled = inFinder || (!nearFinder && (x * 7 + y * 13 + x * y) % 5 < 2);
      if (filled) cells.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 25 25" shape-rendering="crispEdges"><rect x="-2" y="-2" width="25" height="25" fill="#fff"/><g fill="#1f1a17">${cells.join('')}</g></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

/**
 * Demo collections next to the POS and rental seeds: every seeded paid order gets the cash
 * collection that paid it (the paid table order also has its receipt), and one table order holds a cash
 * collection in reconciliation (4a, the BH05Reconcile sample). The unpaid table order with a
 * surcharge, the takeaway order and the checked-out unpaid rental already exist.
 */
export function seedPayments(state: PaymentFixtureState) {
  const { pos, room } = state;
  for (const order of room.orders.filter((item) => item.status === 'PAID')) {
    const amount = order.paidAmount;
    const payment = state.addPayment({
      orderId: order.id, method: 'CASH', status: 'CONFIRMED', amount, cashReceived: amount, change: 0,
      transferContent: null, bankReference: null, reconciliationReason: null, reportedAmount: null, shiftId: state.lastShiftId(),
    });
    state.settle(payment, payment.shiftId);
    // The paid table order already has its receipt (the reprint sample, R2).
    if (order.serviceType === 'DINE_IN' && state.receipts.length === 0) {
      state.receipts.push({ id: state.takeReceiptId(), paymentId: payment.id, issuedAt: room.nowIso(), content: null, deliveries: [{ channel: 'VIEW', at: room.nowIso(), delivered: true }] });
    }
  }

  const table = pos.tables.find((item) => item.code === 'B08')!;
  const created = new Date(room.time() - 12 * 60_000).toISOString();
  const order = {
    id: room.takeOrderId(), rentalIds: [], status: 'OPEN' as const, itemsAmount: 0, pendingItems: 0, paidAmount: 0,
    serviceType: 'DINE_IN' as const, tableId: table.id, serviceRentalId: null, createdAt: created, shiftId: pos.shift.current?.id ?? null,
  };
  room.orders.push(order);
  table.occupancy = 'OCCUPIED';
  for (const [name, quantity] of [['Bạc xỉu', 2], ['Brownie', 1]] as const) {
    const item = pos.menuItems.find((candidate) => candidate.name === name)!;
    pos.addLine(order, { menuItemId: item.id, quantity, notes: null }, created).preparedQuantity = quantity;
  }
  pos.syncOrderSummary(order);
  const due = state.orders.getOrder(order.id).amounts.due;
  state.addPayment({
    orderId: order.id, method: 'CASH', status: 'NEEDS_RECONCILIATION', amount: due, cashReceived: 200_000, change: 200_000 - due,
    transferContent: null, bankReference: null, reconciliationReason: 'ORDER_UPDATE_FAILED', reportedAmount: null, shiftId: state.lastShiftId(),
  });
}
