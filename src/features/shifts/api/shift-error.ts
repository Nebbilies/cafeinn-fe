import { ApiError } from '../../../shared/api/api-error.ts';
import type { CurrentShift } from '../../orders/schemas/order.schema.ts';
import type { ClosingPreview, OpeningPreview } from '../schemas/shift.schema.ts';

export type ShiftErrorDetails = {
  /** `SHIFT_ALREADY_OPEN`: the open shift (S4). */
  current?: CurrentShift['shift'];
  /** `SHIFT_HANDOVER_CHANGED`: the handover as it is now (S4). */
  openingPreview?: OpeningPreview;
  /** `SHIFT_TOTALS_CHANGED`, `BACKLOG_NOT_CONFIRMED`: the form's new values (S10, S8). */
  closingPreview?: ClosingPreview;
};

/** A shift API error with the details the contract adds to some codes. */
export class ShiftError extends ApiError {
  readonly current?: CurrentShift['shift'];
  readonly openingPreview?: OpeningPreview;
  readonly closingPreview?: ClosingPreview;

  constructor(status: number, code: string, details: ShiftErrorDetails = {}) {
    super(status, code);
    this.current = details.current;
    this.openingPreview = details.openingPreview;
    this.closingPreview = details.closingPreview;
  }
}
