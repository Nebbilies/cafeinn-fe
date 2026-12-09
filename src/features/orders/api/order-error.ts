import { ApiError } from '../../../shared/api/api-error.ts';

export type OrderErrorDetails = {
  menuItemId?: number;
  minQuantity?: number;
  orderItemId?: number;
  remainingQuantity?: number;
};

/** An order or preparation API error with the details the contract adds to some codes. */
export class OrderError extends ApiError {
  readonly menuItemId?: number;
  readonly minQuantity?: number;
  readonly orderItemId?: number;
  readonly remainingQuantity?: number;

  constructor(status: number, code: string, details: OrderErrorDetails = {}) {
    super(status, code);
    this.menuItemId = details.menuItemId;
    this.minQuantity = details.minQuantity;
    this.orderItemId = details.orderItemId;
    this.remainingQuantity = details.remainingQuantity;
  }
}
