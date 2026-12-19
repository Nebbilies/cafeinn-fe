import { ApiError } from '../../../shared/api/api-error.ts';
import type { RefundRequest } from '../schemas/refund.schema.ts';

export type RefundErrorDetails = {
  /** `REFUND_AMOUNT_EXCEEDED`: what can still be requested from the source (F2). */
  refundable?: number;
  /** `INSUFFICIENT_DRAWER_CASH`: the expected cash of the open shift (F21). */
  available?: number;
  /** `REFUND_STATE_CHANGED`, `REFUND_IN_PROGRESS`, `REFUND_ALREADY_COMPLETED`: the request as it is now. */
  request?: RefundRequest;
};

/** A refund API error with the details the contract adds to some codes. */
export class RefundError extends ApiError {
  readonly refundable?: number;
  readonly available?: number;
  readonly request?: RefundRequest;

  constructor(status: number, code: string, details: RefundErrorDetails = {}) {
    super(status, code);
    this.refundable = details.refundable;
    this.available = details.available;
    this.request = details.request;
  }
}
