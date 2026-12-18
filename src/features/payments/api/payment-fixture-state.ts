import { createOrderStore, type PosFixtureState } from '../../orders/fixture.ts';
import { statusPaymentState, type FixtureOrder, type FixturePaymentLock, type FixturePaymentState } from '../../room-bookings/fixture.ts';
import { shiftCode } from '../../shifts/fixture.ts';
import { paymentFixturePolicy, type PaymentFixturePolicy } from '../fixtures/payment.fixture.ts';
import { PaymentError } from './payment-error.ts';
import type {
  Payment, PaymentMethod, PaymentRefund, PaymentRefundStatus, PaymentStatus, Receipt, ReceiptChannel, ReconciliationReason,
} from '../schemas/payment.schema.ts';

/** GIAO_DICH. `orderId` is kept for a pending or 4a collection too, which the ERD cannot store (G14). */
export type FixturePayment = {
  id: number;
  orderId: number | null;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  cashReceived: number | null;
  change: number | null;
  transferContent: string | null;
  bankReference: string | null;
  reconciliationReason: ReconciliationReason | null;
  reportedAmount: number | null;
  shiftId: number;
  createdAt: string;
  /** F20: a full refund resolved this collection in reconciliation; its order is unlocked. */
  resolvedAt: string | null;
};

/**
 * What the refund state tells payments and shifts (BL-062), so neither imports refunds. The
 * defaults describe a counter without refunds.
 */
export type FixtureRefundResolvers = {
  /** Completed refunds of an order and what can still be requested from its collection (F2, F16). */
  amountsOf: (orderId: number) => { refunded: number; refundable: number };
  /** The order's refund requests, oldest first (BH06, D10). */
  requestsOf: (orderId: number) => PaymentRefund[];
  /** The latest request on a collection that is not rejected (BH05Reconcile). */
  requestOf: (paymentId: number) => { id: number; code: string; status: PaymentRefundStatus } | null;
  /** Completed refunds a shift paid, by method (S5): cash leaves its drawer. */
  refundedBy: (shiftId: number) => { cash: number; transfer: number };
  /** Requests neither completed nor rejected (S7 backlog). */
  open: () => { id: number; code: string; orderId: number | null; amount: number; status: 'PENDING_APPROVAL' | 'APPROVED' | 'FAILED' }[];
};

/** PHAN_BO_THU: the part of a confirmed collection that pays one source of the order. */
export type FixtureAllocation = {
  id: number; paymentId: number; orderId: number; source: 'ITEMS' | 'SURCHARGE' | 'ROOM_CHARGE'; sourceId: number | null; amount: number;
};

/**
 * BIEN_LAI: one per confirmed collection (R2, R4). `content` is what the receipt says, fixed when it is
 * first issued, so every read and reprint shows the same receipt even if the order's rental moves later
 * (PR #15 B5); a seeded receipt has none until it is first read. `deliveries` is the separate history
 * of every channel.
 */
export type FixtureReceipt = {
  id: number; paymentId: number; issuedAt: string;
  content: Receipt | null;
  deliveries: { channel: ReceiptChannel; at: string; delivered: boolean }[];
};

export type PaymentAuditEntry = {
  action: 'PAYMENT_CONFIRMED' | 'PAYMENT_MISMATCH' | 'PAYMENT_REQUESTED' | 'PAYMENT_CANCELLED' | 'RECEIPT_ISSUED' | 'RECEIPT_REPRINTED';
  paymentId: number;
  at: string;
  payload: unknown;
};

export type PaymentFixtureOptions = {
  policy?: PaymentFixturePolicy;
  /** The one-shot 4a demo flag (P7); read on every cash confirmation. */
  consumeFailFlag?: () => boolean;
};

export const paymentCode = (id: number) => `GD${String(id).padStart(3, '0')}`;
export const receiptCode = (id: number) => `BL${String(id).padStart(3, '0')}`;

/**
 * Mutable in-memory collections, allocations and receipts next to the POS fixture state. Creating it
 * installs the payment resolvers on the room state, so the order and rental DTOs show the payment
 * state and lock that these collections imply.
 */
export function createPaymentFixtureState(pos: PosFixtureState, options: PaymentFixtureOptions = {}) {
  const { room } = pos;
  const policy = options.policy ?? paymentFixturePolicy;
  const orders = createOrderStore(pos);
  const payments: FixturePayment[] = [];
  const allocations: FixtureAllocation[] = [];
  const receipts: FixtureReceipt[] = [];
  const audit: PaymentAuditEntry[] = [];
  /** Bank transaction ids already processed, with the collection they produced (P10 A09). */
  const bankTransactions = new Map<string, number>();
  /** Demo switches: the next settlement fails after the money was recorded (P7). */
  const failures = { nextSettlement: false };
  let nextPaymentId = 1;
  let nextAllocationId = 1;
  let nextReceiptId = 1;
  let nextBankTransaction = 1;

  const refunds: FixtureRefundResolvers = {
    amountsOf: () => ({ refunded: 0, refundable: 0 }), requestsOf: () => [], requestOf: () => null, refundedBy: () => ({ cash: 0, transfer: 0 }), open: () => [],
  };

  const paymentsOf = (orderId: number) => payments.filter((payment) => payment.orderId === orderId);
  /** A collection resolved by a full refund (F20) no longer locks its order. */
  const inFlight = (orderId: number, status: 'PENDING' | 'NEEDS_RECONCILIATION') => paymentsOf(orderId)
    .some((payment) => payment.status === status && payment.resolvedAt === null);

  function stateOf(order: FixtureOrder): FixturePaymentState {
    if (order.status !== 'OPEN') return statusPaymentState(order);
    if (inFlight(order.id, 'PENDING')) return 'AWAITING_BANK';
    if (inFlight(order.id, 'NEEDS_RECONCILIATION')) return 'NEEDS_RECONCILIATION';
    return 'UNPAID';
  }

  function lockOf(orderId: number): FixturePaymentLock {
    if (pos.findOrder(orderId)?.status !== 'OPEN') return null;
    if (inFlight(orderId, 'PENDING')) return 'PAYMENT_PENDING';
    if (inFlight(orderId, 'NEEDS_RECONCILIATION')) return 'PAYMENT_NEEDS_RECONCILIATION';
    return null;
  }

  room.payment.stateOf = stateOf;
  room.payment.lockOf = lockOf;
  room.payment.refundsOf = (orderId) => refunds.amountsOf(orderId);

  const currentShiftId = () => pos.shift.current?.id ?? null;
  /** The last shift opened, for money that arrives while none is open. */
  const lastShiftId = () => pos.shift.latest?.id ?? 1;

  function record(action: PaymentAuditEntry['action'], paymentId: number, payload: unknown = null) {
    audit.push({ action, paymentId, at: room.nowIso(), payload });
  }

  function addPayment(fields: Omit<FixturePayment, 'id' | 'createdAt' | 'shiftId' | 'resolvedAt'> & { shiftId?: number }): FixturePayment {
    const payment: FixturePayment = {
      ...fields, id: nextPaymentId++, createdAt: room.nowIso(), shiftId: fields.shiftId ?? currentShiftId() ?? lastShiftId(), resolvedAt: null,
    };
    payments.push(payment);
    return payment;
  }

  /**
   * P6/P10: one step that confirms the collection on `shiftId`, allocates it to every source of the
   * order and marks the order paid, so BH10 (`ORDER_UNPAID`) and the POS read the result at once.
   */
  function settle(payment: FixturePayment, shiftId: number) {
    const orderId = payment.orderId!;
    const order = orders.getOrder(orderId);
    const stored = pos.findOrder(orderId)!;
    const allocate = (source: FixtureAllocation['source'], sourceId: number | null, amount: number) => {
      if (amount > 0) allocations.push({ id: nextAllocationId++, paymentId: payment.id, orderId, source, sourceId, amount });
    };
    allocate('ITEMS', null, order.amounts.items);
    for (const surcharge of order.surcharges) allocate('SURCHARGE', surcharge.id, surcharge.amount);
    for (const rental of room.rentals.filter((item) => stored.rentalIds.includes(item.id))) allocate('ROOM_CHARGE', rental.id, rental.billing?.amount ?? 0);
    Object.assign(payment, { status: 'CONFIRMED', reconciliationReason: null, shiftId });
    stored.status = 'PAID';
    stored.paidAmount = order.amounts.total;
    record('PAYMENT_CONFIRMED', payment.id, { orderId, method: payment.method, amount: payment.amount });
  }

  /**
   * A repeated request id returns a copy of the first response; the same id sent for another
   * order or collection is rejected instead of replaying that result (BL-058 G5, G7). Each feature
   * has its own prefix and error class.
   */
  const replayFor = (prefix: string, fail: (status: number, code: string) => Error) => (
    function replay<T>(kind: string, target: number, requestId: string | undefined, run: () => T): T {
      if (typeof requestId !== 'string' || requestId === '') throw fail(400, 'VALIDATION_ERROR');
      const key = `${prefix}:${kind}:${requestId}`;
      if (pos.processed.has(key)) {
        const stored = pos.processed.get(key) as { target: number; result: T };
        if (stored.target !== target) throw fail(409, 'VALIDATION_ERROR');
        return structuredClone(stored.result);
      }
      const result = run();
      pos.processed.set(key, { target, result: structuredClone(result) });
      return result;
    }
  );

  function toDto(payment: FixturePayment): Payment {
    return {
      id: payment.id, code: paymentCode(payment.id), method: payment.method, status: payment.status, amount: payment.amount,
      cashReceived: payment.cashReceived, change: payment.change, transferContent: payment.transferContent, bankReference: payment.bankReference,
      reconciliationReason: payment.reconciliationReason, reportedAmount: payment.reportedAmount,
      shift: { id: payment.shiftId, code: shiftCode(payment.shiftId) }, createdAt: payment.createdAt,
      refundRequest: refunds.requestOf(payment.id), resolvedAt: payment.resolvedAt,
    };
  }

  return {
    pos,
    room,
    policy,
    orders,
    payments,
    allocations,
    receipts,
    audit,
    bankTransactions,
    failures,
    refunds,
    consumeFailFlag: options.consumeFailFlag ?? (() => false),
    paymentsOf,
    stateOf,
    lockOf,
    currentShiftId,
    lastShiftId,
    addPayment,
    settle,
    record,
    replay: replayFor('payment', (status, code) => new PaymentError(status, code)),
    replayFor,
    toDto,
    findPayment: (id: number) => payments.find((payment) => payment.id === id),
    takeReceiptId: () => nextReceiptId++,
    /** Refund transactions share the GD sequence of collections (ERD `GIAO_DICH`, `loai = Hoan`). */
    takeTransactionId: () => nextPaymentId++,
    takeBankTransaction: () => `FT${String(nextBankTransaction++).padStart(6, '0')}`,
  };
}

export type PaymentFixtureState = ReturnType<typeof createPaymentFixtureState>;
