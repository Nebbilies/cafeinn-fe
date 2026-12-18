import { ApiError } from '../../../shared/api/api-error.ts';
import type { CancelBlocker } from '../schemas/order.schema.ts';

export type OrderErrorDetails = {
  cancelBlockers?: CancelBlocker[];
  menuItemId?: number;
  minQuantity?: number;
  orderItemId?: number;
  remainingQuantity?: number;
};

/** An order or preparation API error with the details the contract adds to some codes. */
export class OrderError extends ApiError {
  readonly cancelBlockers?: CancelBlocker[];
  readonly menuItemId?: number;
  readonly minQuantity?: number;
  readonly orderItemId?: number;
  readonly remainingQuantity?: number;

  constructor(status: number, code: string, details: OrderErrorDetails = {}) {
    super(status, code);
    this.cancelBlockers = details.cancelBlockers;
    this.menuItemId = details.menuItemId;
    this.minQuantity = details.minQuantity;
    this.orderItemId = details.orderItemId;
    this.remainingQuantity = details.remainingQuantity;
  }
}
