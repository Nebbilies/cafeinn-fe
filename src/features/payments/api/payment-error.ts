import { ApiError } from '../../../shared/api/api-error.ts';
import type { PaymentSummary } from '../schemas/payment.schema.ts';

export type PaymentErrorDetails = {
  /** `CASH_INSUFFICIENT`: the amount due now. */
  due?: number;
  /** `AMOUNT_CHANGED`: the server's summary, which replaces the one on screen (P4). */
  summary?: PaymentSummary;
  /** `EMAIL_DELIVERY_FAILED`: the receipt that was kept (R6). */
  receiptId?: number;
};

/** A payment or receipt API error with the details the contract adds to some codes. */
export class PaymentError extends ApiError {
  readonly due?: number;
  readonly summary?: PaymentSummary;
  readonly receiptId?: number;

  constructor(status: number, code: string, details: PaymentErrorDetails = {}) {
    super(status, code);
    this.due = details.due;
    this.summary = details.summary;
    this.receiptId = details.receiptId;
  }
}
