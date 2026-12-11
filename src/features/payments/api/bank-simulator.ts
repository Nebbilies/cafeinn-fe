import type { BankDemoEvent, ReconciliationReason } from '../schemas/payment.schema.ts';
import { PaymentError } from './payment-error.ts';
import type { FixturePayment, PaymentFixtureState } from './payment-fixture-state.ts';

/** What the bank's webhook carries (P10). The fixture trusts `signatureValid` instead of checking a signature. */
export type BankTransfer = { bankTxnId: string; content: string; amount: number; signatureValid?: boolean };
export type TransferOutcome = { outcome: 'DUPLICATE' | 'CONFIRMED' | 'NEEDS_RECONCILIATION'; paymentId: number };

/**
 * Fixture stand-in for the server-side webhook handler (P10, D19, D20) and the fixture-only demo
 * menu that feeds it (D9). The frontend never calls a webhook; this exists only so a demo can
 * reach every outcome, and it disappears with the HTTP adapter.
 */
export function createBankSimulator(state: PaymentFixtureState) {
  const { pos } = state;
  /** The last bank transaction delivered for each requested collection ("Gửi lại webhook"). */
  const lastTransaction = new Map<number, string>();

  /** The collection a QR request created for this content; a late or mismatched record is never the target. */
  const requestFor = (content: string) => state.payments.find((payment) => payment.transferContent === content);

  function reconcile(payment: FixturePayment, reason: ReconciliationReason, fields: Partial<FixturePayment> = {}) {
    Object.assign(payment, { status: 'NEEDS_RECONCILIATION', reconciliationReason: reason, ...fields });
    state.record('PAYMENT_MISMATCH', payment.id, { reason });
  }

  /** A transfer that matches no pending request is recorded on its own, never dropped (D19, D20). */
  function recordSeparately(transfer: BankTransfer, reason: ReconciliationReason, orderId: number | null, shiftId: number) {
    const payment = state.addPayment({
      orderId, method: 'BANK_TRANSFER', status: 'NEEDS_RECONCILIATION', amount: transfer.amount, cashReceived: null, change: null,
      transferContent: transfer.content, bankReference: transfer.bankTxnId, reconciliationReason: reason, reportedAmount: transfer.amount, shiftId,
    });
    state.record('PAYMENT_MISMATCH', payment.id, { reason });
    return payment;
  }

  /** P10: one webhook delivery, processed as the server would under a row lock. */
  function receiveTransfer(transfer: BankTransfer): TransferOutcome {
    const known = state.bankTransactions.get(transfer.bankTxnId);
    if (known !== undefined) return { outcome: 'DUPLICATE', paymentId: known }; // A09: same transaction, nothing changes
    const shiftNow = state.currentShiftId();
    const target = requestFor(transfer.content);
    let result: FixturePayment;
    if (transfer.signatureValid === false) {
      result = recordSeparately(transfer, 'SOURCE_INVALID', null, shiftNow ?? state.lastShiftId());
    } else if (target?.orderId == null) {
      result = recordSeparately(transfer, 'REFERENCE_MISMATCH', null, shiftNow ?? state.lastShiftId());
    } else if (target.status !== 'PENDING' || pos.findOrder(target.orderId)?.status !== 'OPEN') {
      // D20: deliberate deviation from UC-042 A09: a new transfer after settlement or cancellation is kept.
      result = recordSeparately(transfer, 'LATE_PAYMENT', target.orderId, shiftNow ?? target.shiftId);
    } else if (transfer.amount !== target.amount || transfer.amount !== state.orders.getOrder(target.orderId).amounts.due) {
      reconcile(target, 'AMOUNT_MISMATCH', { reportedAmount: transfer.amount, bankReference: transfer.bankTxnId });
      result = target;
    } else if (shiftNow === null) {
      // D19(c): bound to the creating shift until a recheck settles it on the shift open then.
      reconcile(target, 'NO_OPEN_SHIFT', { bankReference: transfer.bankTxnId });
      result = target;
    } else if (state.failures.nextSettlement) {
      // P7: the money is recorded on the receiving shift, but the order could not be settled.
      state.failures.nextSettlement = false;
      reconcile(target, 'ORDER_UPDATE_FAILED', { bankReference: transfer.bankTxnId, shiftId: shiftNow });
      result = target;
    } else {
      target.bankReference = transfer.bankTxnId;
      state.settle(target, shiftNow); // P13: the shift that received the money
      result = target;
    }
    state.bankTransactions.set(transfer.bankTxnId, result.id);
    if (target) lastTransaction.set(target.id, transfer.bankTxnId);
    return { outcome: result.status === 'CONFIRMED' ? 'CONFIRMED' : 'NEEDS_RECONCILIATION', paymentId: result.id };
  }

  /** The order's latest QR request, the target of the demo events. */
  function latestRequest(orderId: number) {
    const payment = state.paymentsOf(orderId).findLast((item) => item.transferContent !== null && requestFor(item.transferContent) === item);
    if (!payment) throw new PaymentError(404, 'PAYMENT_NOT_FOUND');
    return payment;
  }

  return {
    receiveTransfer,

    /** Fixture-only demo menu (D9): each event goes through `receiveTransfer` like a real webhook. */
    simulateBankEvent(orderId: number, event: BankDemoEvent): TransferOutcome | null {
      if (event === 'REOPEN_SHIFT') {
        pos.shift.current ??= { id: state.lastShiftId() + 1, openedAt: state.room.nowIso(), employeeName: 'Lê Thu Trang' };
        state.currentShiftId();
        return null;
      }
      const request = latestRequest(orderId);
      const deliver = (amount: number, bankTxnId = state.takeBankTransaction()) => receiveTransfer({ bankTxnId, content: request.transferContent!, amount });
      switch (event) {
        case 'EXACT':
        case 'LATE':
          return deliver(request.amount);
        case 'WRONG_AMOUNT':
          return deliver(Math.max(1_000, request.amount - 10_000));
        case 'DUPLICATE': {
          const previous = lastTransaction.get(request.id);
          if (!previous) throw new PaymentError(404, 'PAYMENT_NOT_FOUND');
          return deliver(request.amount, previous);
        }
        case 'ORDER_UPDATE_FAILED': {
          state.failures.nextSettlement = true;
          const outcome = deliver(request.amount);
          state.failures.nextSettlement = false;
          return outcome;
        }
        case 'NO_OPEN_SHIFT':
          pos.shift.current = null;
          return deliver(request.amount);
      }
    },
  };
}

export type BankSimulator = ReturnType<typeof createBankSimulator>;
