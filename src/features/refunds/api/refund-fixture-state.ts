import type { FixtureAllocation, FixturePayment, PaymentFixtureState } from '../../payments/fixture.ts';
import type { FixtureAccount } from '../../room-bookings/fixture.ts';
import type { PaymentMethod, PaymentRefund } from '../../payments/schemas/payment.schema.ts';
import type { RefundItem, RefundStatus, RefundTarget } from '../schemas/refund.schema.ts';

/** YEU_CAU_HOAN. The hold is not stored: it is the amount of every request in a held state (F2). */
export type FixtureRefundRequest = {
  id: number;
  target: RefundTarget;
  /** The collection the request refunds; for an ALLOCATION target, the allocation's collection. */
  paymentId: number;
  orderId: number | null;
  source: 'ITEMS' | 'SURCHARGE' | 'ROOM_CHARGE' | 'COLLECTION';
  amount: number;
  items: RefundItem[];
  reason: string;
  status: RefundStatus;
  requestedBy: FixtureAccount;
  requestedAt: string;
  /** The latest decision: approval, rejection or withdrawal (F7, F18). */
  decision: { by: FixtureAccount; basis: string; at: string } | null;
};

/**
 * GIAO_DICH with `loai = Hoan`: one execution attempt. It takes its number from the collections' GD
 * sequence but is not a collection, so payment summaries and receipts stay as they are.
 */
export type FixtureRefundTransaction = {
  id: number;
  requestId: number;
  method: PaymentMethod;
  amount: number;
  /** The shift open at execution (F9); a later result does not move it (F14). */
  shiftId: number;
  status: 'PENDING' | 'SUCCEEDED' | 'REFUSED';
  startedAt: string;
  completedAt: string | null;
  bankReference: string | null;
};

export const refundCode = (id: number) => `YC${String(id).padStart(3, '0')}`;

/** F2: these states hold their amount; COMPLETED counts as refunded; REJECTED releases it. */
export const heldStatuses: ReadonlySet<RefundStatus> = new Set(['PENDING_APPROVAL', 'APPROVED', 'FAILED']);

/** F20: reasons a recheck cannot settle, so only a full refund resolves them. */
export const refundableReasons: ReadonlySet<string> = new Set(['LATE_PAYMENT', 'AMOUNT_MISMATCH', 'REFERENCE_MISMATCH', 'SOURCE_INVALID']);

/**
 * Refund requests and refund transactions next to the payment state (docs/refunds-and-shifts.md,
 * "Shared fixture state"). Creating it installs the refund resolvers on the payment state, so order
 * amounts, BH05, BH06, the drawer and the backlog read these requests without importing refunds.
 */
export function createRefundFixtureState(payments: PaymentFixtureState) {
  const { room, pos } = payments;
  const requests: FixtureRefundRequest[] = [];
  const transactions: FixtureRefundTransaction[] = [];
  let nextRequestId = 1;

  const latestTransaction = (request: FixtureRefundRequest) => transactions.findLast((item) => item.requestId === request.id);
  const pendingTransaction = (request: FixtureRefundRequest) => {
    const latest = latestTransaction(request);
    return request.status === 'APPROVED' && latest?.status === 'PENDING' ? latest : undefined;
  };
  const completedTransaction = (request: FixtureRefundRequest) => (request.status === 'COMPLETED' ? latestTransaction(request) : undefined);
  /** D20: "Chờ xử lý" is a refund waiting for its result, or one the bank refused. */
  const processing = (request: FixtureRefundRequest) => request.status === 'FAILED' || pendingTransaction(request) !== undefined;

  const sum = (items: FixtureRefundRequest[]) => items.reduce((total, request) => total + request.amount, 0);
  const onAllocation = (allocationId: number) => requests.filter((request) => request.target.kind === 'ALLOCATION' && request.target.allocationId === allocationId);
  const onCollection = (paymentId: number) => requests.filter((request) => request.target.kind === 'COLLECTION' && request.target.paymentId === paymentId);

  /** F2: collected, completed refunds, held amounts and what is left, for any set of requests on one source. */
  function amounts(collected: number, onSource: FixtureRefundRequest[]) {
    const refunded = sum(onSource.filter((request) => request.status === 'COMPLETED'));
    const held = sum(onSource.filter((request) => heldStatuses.has(request.status)));
    return { collected, refunded, held, refundable: Math.max(0, collected - refunded - held) };
  }

  const allocationAmounts = (allocation: FixtureAllocation) => amounts(allocation.amount, onAllocation(allocation.id));
  /** What a collection in reconciliation actually brought in: the bank's amount when it differs. */
  const receivedOf = (payment: FixturePayment) => payment.reportedAmount ?? payment.amount;
  const collectionAmounts = (payment: FixturePayment) => amounts(receivedOf(payment), onCollection(payment.id));

  /** Allocations of the order's confirmed collections (one per source, BL-060 P6). */
  const allocationsOf = (orderId: number) => payments.allocations.filter((allocation) => allocation.orderId === orderId
    && payments.findPayment(allocation.paymentId)?.status === 'CONFIRMED');

  /** F5/F19: units of a line in held requests and in completed ones. */
  function unitsOf(orderItemId: number) {
    const units = { heldPrepared: 0, held: 0, refundedPrepared: 0, refunded: 0 };
    for (const request of requests) {
      const held = heldStatuses.has(request.status);
      if (!held && request.status !== 'COMPLETED') continue;
      for (const item of request.items) {
        if (item.orderItemId !== orderItemId) continue;
        if (held) {
          units.heldPrepared += item.preparedQuantity;
          units.held += item.unpreparedQuantity;
        } else {
          units.refundedPrepared += item.preparedQuantity;
          units.refunded += item.unpreparedQuantity;
        }
      }
    }
    return units;
  }

  function unitsTaken(orderItemId: number) {
    const units = unitsOf(orderItemId);
    return { prepared: units.heldPrepared + units.refundedPrepared, unprepared: units.held + units.refunded };
  }

  /** F19: held and refunded unprepared units leave the remainder, so preparation, readiness and release follow. */
  pos.refunds.unitsOf = (lineId) => {
    const units = unitsOf(lineId);
    return { held: units.held, refunded: units.refunded };
  };

  /** Recomputes the order summary the rental store and table release read, after a request changed its units. */
  function syncOrder(request: FixtureRefundRequest) {
    const order = request.orderId === null || request.items.length === 0 ? undefined : pos.findOrder(request.orderId);
    if (order) pos.syncOrderSummary(order);
  }

  /** F5: what can still be chosen from a line; cancelled units never can. */
  function availableUnits(orderItemId: number) {
    const line = pos.lines.find((item) => item.id === orderItemId);
    if (!line) return { prepared: 0, unprepared: 0 };
    const taken = unitsTaken(orderItemId);
    return {
      prepared: Math.max(0, line.preparedQuantity - taken.prepared),
      unprepared: Math.max(0, line.quantity - line.cancelledQuantity - line.preparedQuantity - taken.unprepared),
    };
  }

  function paymentRefundOf(request: FixtureRefundRequest): PaymentRefund {
    const latest = latestTransaction(request);
    return {
      id: request.id, code: refundCode(request.id), status: request.status, processing: processing(request), amount: request.amount,
      method: latest?.method ?? null, completedAt: completedTransaction(request)?.completedAt ?? null,
    };
  }

  payments.refunds.amountsOf = (orderId) => allocationsOf(orderId).reduce((total, allocation) => {
    const own = allocationAmounts(allocation);
    return { refunded: total.refunded + own.refunded, refundable: total.refundable + own.refundable };
  }, { refunded: 0, refundable: 0 });
  payments.refunds.requestsOf = (orderId) => requests.filter((request) => request.orderId === orderId).map(paymentRefundOf);
  payments.refunds.requestOf = (paymentId) => {
    const latest = onCollection(paymentId).findLast((request) => request.status !== 'REJECTED');
    return latest ? { id: latest.id, code: refundCode(latest.id), status: latest.status, processing: processing(latest) } : null;
  };
  payments.refunds.refundedBy = (shiftId) => transactions.reduce((total, item) => {
    if (item.shiftId !== shiftId || item.status !== 'SUCCEEDED') return total;
    return item.method === 'CASH' ? { ...total, cash: total.cash + item.amount } : { ...total, transfer: total.transfer + item.amount };
  }, { cash: 0, transfer: 0 });
  payments.refunds.open = () => requests.filter((request) => heldStatuses.has(request.status)).map((request) => ({
    id: request.id, code: refundCode(request.id), orderId: request.orderId, amount: request.amount,
    status: request.status === 'APPROVED' && processing(request) ? 'PROCESSING' : request.status as 'PENDING_APPROVAL' | 'APPROVED' | 'FAILED',
  }));

  return {
    payments,
    room,
    pos,
    requests,
    transactions,
    latestTransaction,
    pendingTransaction,
    completedTransaction,
    processing,
    allocationAmounts,
    collectionAmounts,
    receivedOf,
    allocationsOf,
    availableUnits,
    syncOrder,
    takeRequestId: () => nextRequestId++,
  };
}

export type RefundFixtureState = ReturnType<typeof createRefundFixtureState>;
