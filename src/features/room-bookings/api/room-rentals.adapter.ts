import { moveResultSchema, roomRentalSchema, type MoveResult, type RoomRental } from '../schemas/room-rental.schema.ts';

// Pure mapping of the backend's rental DTOs onto the frontend contract (docs/study-room-check-in-out.md, N4).
// The backend's order carries `status` only; the payment state is derived from it as BL-058 does for live
// orders. A payment state the server already sends is kept. Everything else is parsed unchanged.

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const paymentStateByStatus: Record<string, string> = { OPEN: 'UNPAID', PAID: 'PAID', CANCELLED: 'CANCELLED' };

function withPaymentState(raw: unknown): unknown {
  if (!isRecord(raw) || !isRecord(raw.order) || 'paymentState' in raw.order) return raw;
  const status = raw.order.status;
  const paymentState = typeof status === 'string' ? paymentStateByStatus[status] : undefined;
  return { ...raw, order: { ...raw.order, paymentState } };
}

/** A live `RoomRental` (detail, check-in, walk-in, extension, checkout, ready). */
export function fromLiveRental(raw: unknown): RoomRental {
  return roomRentalSchema.parse(withPaymentState(raw));
}

/** A live transfer result: both rentals mapped. */
export function fromLiveMoveResult(raw: unknown): MoveResult {
  if (!isRecord(raw)) return moveResultSchema.parse(raw);
  return moveResultSchema.parse({ ...raw, from: withPaymentState(raw.from), to: withPaymentState(raw.to) });
}
