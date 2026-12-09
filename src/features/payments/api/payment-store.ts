import { orderCode } from '../../room-bookings/fixture.ts';
import type {
  PaymentBlocker, PaymentDetail, PaymentResult, PaymentSummary, QrInstruction, QrResult,
} from '../schemas/payment.schema.ts';
import { fixtureQrImage } from '../fixtures/payment.fixture.ts';
import { PaymentError } from './payment-error.ts';
import { paymentCode, shiftCode, type FixturePayment, type PaymentFixtureState } from './payment-fixture-state.ts';

/** Reasons a recheck can settle (P15, D22); every other reconciliation needs BL-062. */
const recheckable = new Set(['ORDER_UPDATE_FAILED', 'NO_OPEN_SHIFT']);

/**
 * In-memory stand-in for the payment endpoints (docs/payment-and-receipts.md). Every check runs
 * before the first write, so a rejected request changes nothing; the backend remains the authority.
 */
export function createPaymentStore(state: PaymentFixtureState) {
  const { pos, orders } = state;

  function latest(orderId: number, test: (payment: FixturePayment) => boolean) {
    return state.paymentsOf(orderId).filter(test).at(-1);
  }

  /** P1: why the order cannot be collected now, most specific first. */
  function blockersOf(orderId: number, due: number): PaymentBlocker[] {
    const order = pos.findOrder(orderId)!;
    const blockers: PaymentBlocker[] = [];
    const lock = state.lockOf(orderId);
    if (order.status === 'CANCELLED') blockers.push('ORDER_CANCELLED');
    else if (order.status === 'PAID') blockers.push('ORDER_ALREADY_PAID');
    else if (lock) blockers.push(lock);
    else if (due === 0) blockers.push('NOTHING_TO_COLLECT');
    if (!pos.shift.current) blockers.push('SHIFT_NOT_OPEN');
    return blockers;
  }

  /** P1/P2: the order's three sources counted once, its payment state and what may be done now. */
  function summaryOf(orderId: number): PaymentSummary {
    const order = orders.getOrder(orderId);
    const stored = pos.findOrder(orderId)!;
    const active = latest(orderId, (payment) => payment.status === 'PENDING' || payment.status === 'NEEDS_RECONCILIATION');
    const confirmed = stored.status === 'PAID' ? latest(orderId, (payment) => payment.status === 'CONFIRMED') : undefined;
    const blockers = blockersOf(orderId, order.amounts.due);
    const shift = pos.shift.current;
    return {
      order: {
        id: order.id,
        code: order.code,
        serviceType: order.serviceType,
        status: order.status,
        table: order.table && { id: order.table.id, code: order.table.code },
        rental: order.rental && {
          id: order.rental.id,
          room: { code: order.rental.room.code, name: order.rental.room.name },
          booking: order.rental.booking && { code: order.rental.booking.code },
        },
      },
      paymentState: state.stateOf(stored),
      items: order.items.filter((item) => item.quantity > item.cancelledQuantity).map((item) => ({
        id: item.id, name: item.menuItem.name, notes: item.notes, quantity: item.quantity, cancelledQuantity: item.cancelledQuantity,
        unitPrice: item.unitPrice, amount: item.amount,
      })),
      surcharges: order.surcharges,
      roomCharges: state.room.rentals.filter((rental) => stored.rentalIds.includes(rental.id) && rental.billing && rental.checkedOutAt).map((rental) => {
        const roomOf = state.room.roomById(rental.roomId)!;
        return {
          rentalId: rental.id, room: { code: roomOf.code, name: roomOf.name }, checkedInAt: rental.checkedInAt, checkedOutAt: rental.checkedOutAt!,
          billedMinutes: rental.billing!.billableMinutes, amount: rental.billing!.amount,
        };
      }),
      amounts: order.amounts,
      activePayment: active ? { id: active.id, code: paymentCode(active.id), status: active.status as 'PENDING' | 'NEEDS_RECONCILIATION' } : null,
      lastPayment: confirmed ? {
        id: confirmed.id, code: paymentCode(confirmed.id), method: confirmed.method, amount: confirmed.amount,
        receiptId: state.receipts.find((receipt) => receipt.paymentId === confirmed.id)?.id ?? null,
      } : null,
      shift: shift ? { id: shift.id, code: shiftCode(shift.id) } : null,
      allowedActions: blockers.length === 0 ? ['PAY_CASH', 'PAY_QR'] : [],
      blockers,
    };
  }

  function qrOf(payment: FixturePayment): QrInstruction {
    return { imageDataUrl: fixtureQrImage(), transferContent: payment.transferContent!, amount: payment.amount, accountLabel: state.policy.accountLabel, expiresAt: null };
  }

  function findPayment(id: number) {
    const payment = state.findPayment(id);
    if (!payment || payment.orderId === null) throw new PaymentError(404, 'PAYMENT_NOT_FOUND');
    return payment;
  }

  /**
   * A repeated request id returns a copy of the first response; the same id sent for another
   * order or collection is rejected instead of replaying that result (BL-058 G5, G7).
   */
  function replay<T>(kind: string, target: number, requestId: string | undefined, run: () => T): T {
    if (typeof requestId !== 'string' || requestId === '') throw new PaymentError(400, 'VALIDATION_ERROR');
    const key = `payment:${kind}:${requestId}`;
    if (pos.processed.has(key)) {
      const stored = pos.processed.get(key) as { target: number; result: T };
      if (stored.target !== target) throw new PaymentError(409, 'VALIDATION_ERROR');
      return structuredClone(stored.result);
    }
    const result = run();
    pos.processed.set(key, { target, result: structuredClone(result) });
    return result;
  }

  const isMoney = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

  /** P1 and P4: the order can be collected and the client saw the amount due now. */
  function assertCollectable(orderId: number, expectedAmount: unknown): PaymentSummary {
    const summary = summaryOf(orderId);
    if (!isMoney(expectedAmount)) throw new PaymentError(400, 'VALIDATION_ERROR');
    const [blocker] = summary.blockers;
    if (blocker) throw new PaymentError(409, blocker);
    if (expectedAmount !== summary.amounts.due) throw new PaymentError(409, 'AMOUNT_CHANGED', { summary });
    return summary;
  }

  return {
    /** GET /orders/:id/payment */
    getPaymentSummary(orderId: number): PaymentSummary {
      return summaryOf(orderId);
    },

    /** POST /orders/:id/payments/cash (P3–P7). */
    payCash(orderId: number, { expectedAmount, cashReceived, requestId }: { expectedAmount: number; cashReceived: number; requestId: string }): PaymentResult {
      return replay('cash', orderId, requestId, () => {
        const summary = assertCollectable(orderId, expectedAmount);
        if (!isMoney(cashReceived)) throw new PaymentError(400, 'VALIDATION_ERROR');
        const due = summary.amounts.due;
        if (cashReceived < due) throw new PaymentError(409, 'CASH_INSUFFICIENT', { due });
        // Writes start here.
        const payment = state.addPayment({
          orderId, method: 'CASH', status: 'CONFIRMED', amount: due, cashReceived, change: cashReceived - due,
          transferContent: null, bankReference: null, reconciliationReason: null, reportedAmount: null,
        });
        const failed = state.failures.nextSettlement || state.consumeFailFlag();
        state.failures.nextSettlement = false;
        if (failed) {
          // P7 (4a): the money is recorded with its shift; the order stays open and locked.
          Object.assign(payment, { status: 'NEEDS_RECONCILIATION', reconciliationReason: 'ORDER_UPDATE_FAILED' });
          state.record('PAYMENT_MISMATCH', payment.id, { reason: 'ORDER_UPDATE_FAILED' });
        } else {
          state.settle(payment, payment.shiftId);
        }
        return { payment: state.toDto(payment), summary: summaryOf(orderId) };
      });
    },

    /** POST /orders/:id/payments/qr (P8). */
    requestQr(orderId: number, { expectedAmount, requestId }: { expectedAmount: number; requestId: string }): QrResult {
      return replay('qr', orderId, requestId, () => {
        const summary = assertCollectable(orderId, expectedAmount);
        const payment = state.addPayment({
          orderId, method: 'BANK_TRANSFER', status: 'PENDING', amount: summary.amounts.due, cashReceived: null, change: null,
          transferContent: null, bankReference: null, reconciliationReason: null, reportedAmount: null,
        });
        payment.transferContent = `CAFEINN ${orderCode(orderId)} ${paymentCode(payment.id)}`;
        state.record('PAYMENT_REQUESTED', payment.id, { orderId, amount: payment.amount });
        return { payment: state.toDto(payment), qr: qrOf(payment), summary: summaryOf(orderId) };
      });
    },

    /** GET /payments/:id: polled while pending (P11) and read by the reconciliation dialog. */
    getPayment(id: number): PaymentDetail {
      const payment = findPayment(id);
      return { payment: state.toDto(payment), qr: payment.status === 'PENDING' ? qrOf(payment) : null, summary: summaryOf(payment.orderId!) };
    },

    /** POST /payments/:id/cancel (P12): only a pending QR; a settled one is reported, not changed. */
    cancelPayment(id: number, { requestId }: { requestId: string }): PaymentResult {
      return replay('cancel', id, requestId, () => {
        const payment = findPayment(id);
        if (payment.status === 'CONFIRMED' || payment.status === 'NEEDS_RECONCILIATION') throw new PaymentError(409, 'PAYMENT_ALREADY_SETTLED');
        if (payment.status === 'PENDING') {
          payment.status = 'CANCELLED';
          state.record('PAYMENT_CANCELLED', payment.id);
        }
        return { payment: state.toDto(payment), summary: summaryOf(payment.orderId!) };
      });
    },

    /** POST /payments/:id/recheck (P15): settles the same collection or changes nothing. */
    recheckPayment(id: number, { requestId }: { requestId: string }): PaymentResult {
      return replay('recheck', id, requestId, () => {
        const payment = findPayment(id);
        if (payment.status !== 'NEEDS_RECONCILIATION' || !recheckable.has(payment.reconciliationReason ?? '')) {
          throw new PaymentError(409, 'PAYMENT_NOT_RECHECKABLE');
        }
        const order = orders.getOrder(payment.orderId!);
        if (order.status !== 'OPEN' || order.amounts.due !== payment.amount) throw new PaymentError(409, 'PAYMENT_NOT_RECHECKABLE');
        // P13: a transfer that arrived without a shift settles on the shift open now; 4a keeps its own.
        let shiftId = payment.shiftId;
        if (payment.reconciliationReason === 'NO_OPEN_SHIFT') {
          const open = state.currentShiftId();
          if (open === null) throw new PaymentError(409, 'SHIFT_NOT_OPEN');
          shiftId = open;
        }
        state.settle(payment, shiftId);
        return { payment: state.toDto(payment), summary: summaryOf(payment.orderId!) };
      });
    },
  };
}

export type PaymentStore = ReturnType<typeof createPaymentStore>;
