import type { Receipt, ReceiptChannel, ReceiptResult } from '../schemas/payment.schema.ts';
import { receiptChannelSchema } from '../schemas/payment.schema.ts';
import { isEmailAddress } from '../email-address.ts';
import { PaymentError } from './payment-error.ts';
import { receiptCode, type FixtureReceipt, type PaymentFixtureState } from './payment-fixture-state.ts';
import type { PaymentStore } from './payment-store.ts';

/**
 * In-memory stand-in for the receipt endpoints (R1–R6): one receipt per confirmed collection,
 * reused by every later channel, so a reprint never collects or allocates anything.
 */
export function createReceiptStore(state: PaymentFixtureState, payments: Pick<PaymentStore, 'getPaymentSummary'>) {
  const { replay } = state;

  /** R2: the receipt as first issued; later reads and reprints return the same content. */
  function toDto(receipt: FixtureReceipt): Receipt {
    receipt.content ??= contentOf(receipt);
    return structuredClone(receipt.content);
  }

  function contentOf(receipt: FixtureReceipt): Receipt {
    const payment = state.findPayment(receipt.paymentId)!;
    const summary = payments.getPaymentSummary(payment.orderId!);
    const { items, surcharges, roomCharge, total } = summary.amounts;
    return {
      id: receipt.id,
      code: receiptCode(receipt.id),
      paymentId: payment.id,
      issuedAt: receipt.issuedAt,
      order: summary.order,
      shift: state.toDto(payment).shift,
      items: summary.items,
      surcharges: summary.surcharges,
      roomCharges: summary.roomCharges,
      amounts: { items, surcharges, roomCharge, total },
      method: payment.method,
      amountReceived: payment.method === 'CASH' ? payment.cashReceived! : payment.amount,
      change: payment.change ?? 0,
      bankReference: payment.bankReference,
    };
  }

  /** R6: required, an email address, at most the fixture's length. */
  function validEmail(email: unknown): email is string {
    return typeof email === 'string' && email.trim().length <= state.policy.maxEmailLength && isEmailAddress(email.trim());
  }

  return {
    /** POST /payments/:id/receipt (R1–R6): issue on first use, reprint afterwards, on any channel. */
    issueReceipt(paymentId: number, { channel, email, requestId }: { channel: ReceiptChannel; email?: string; requestId: string }): ReceiptResult {
      return replay('receipt', paymentId, requestId, () => {
        const payment = state.findPayment(paymentId);
        if (!payment || payment.orderId === null) throw new PaymentError(404, 'PAYMENT_NOT_FOUND');
        if (!receiptChannelSchema.safeParse(channel).success) throw new PaymentError(400, 'VALIDATION_ERROR');
        if (payment.status !== 'CONFIRMED') throw new PaymentError(409, 'RECEIPT_NOT_ALLOWED');
        if (channel === 'EMAIL' && !validEmail(email)) throw new PaymentError(400, 'INVALID_EMAIL');
        // Writes start here.
        let receipt = state.receipts.find((item) => item.paymentId === paymentId);
        const firstIssue = !receipt;
        if (!receipt) {
          receipt = { id: state.takeReceiptId(), paymentId, issuedAt: state.room.nowIso(), content: null, deliveries: [] };
          receipt.content = contentOf(receipt);
          state.receipts.push(receipt);
        }
        const delivered = !(channel === 'EMAIL' && email!.trim().toLowerCase().endsWith(state.policy.failingEmailDomain));
        receipt.deliveries.push({ channel, at: state.room.nowIso(), delivered });
        state.record(firstIssue ? 'RECEIPT_ISSUED' : 'RECEIPT_REPRINTED', paymentId, { kenh: channel, delivered });
        // R6: a failed email keeps the receipt; the user retries on the same receipt.
        if (!delivered) throw new PaymentError(502, 'EMAIL_DELIVERY_FAILED', { receiptId: receipt.id });
        return { receipt: toDto(receipt), firstIssue };
      });
    },

    /** GET /orders/:id/receipt: the receipt of the order's confirmed collection, without issuing one. */
    getOrderReceipt(orderId: number): Receipt | null {
      payments.getPaymentSummary(orderId); // ORDER_NOT_FOUND for an unknown order
      const confirmed = state.paymentsOf(orderId).filter((payment) => payment.status === 'CONFIRMED').at(-1);
      const receipt = confirmed && state.receipts.find((item) => item.paymentId === confirmed.id);
      return receipt ? toDto(receipt) : null;
    },
  };
}

export type ReceiptStore = ReturnType<typeof createReceiptStore>;
