import type { RentalBilling, RentalEndReason, RentalSnapshot } from '../schemas/room-rental.schema.ts';

// Fixture copy of the backend's room charge rules (R12–R14 in docs/study-room-check-in-out.md).
// Only the fixture store may use it: the UI shows the amounts the backend returns.

const minuteMs = 60_000;

const ceilToBlock = (minutes: number, block: number) => Math.ceil(minutes / block) * block;

type BillInput = { checkedInAt: string; checkedOutAt: string; snapshot: RentalSnapshot; endReason: RentalEndReason };

/**
 * R13: whole minutes with seconds dropped; the minimum applies only to a rental that ends by
 * checkout. R14: `round(rate × billable / 60)`, half up, once on the total.
 */
export function billRental({ checkedInAt, checkedOutAt, snapshot, endReason }: BillInput): RentalBilling {
  const elapsedMs = Date.parse(checkedOutAt) - Date.parse(checkedInAt);
  // Written as !(x > 0), not x <= 0, so that an unparsable time (NaN) is rejected too.
  if (!(elapsedMs > 0)) throw new RangeError('Checkout must be later than check-in.');
  const actualMinutes = Math.floor(elapsedMs / minuteMs);
  const charged = endReason === 'CHECKED_OUT' ? Math.max(actualMinutes, snapshot.minimumDurationMinutes) : actualMinutes;
  const billableMinutes = ceilToBlock(charged, snapshot.roundingBlockMinutes);
  // Integer arithmetic: floor((x + 30) / 60) is x / 60 rounded half up for x ≥ 0.
  const amount = Math.floor((snapshot.hourlyRate * billableMinutes + 30) / 60);
  return { actualMinutes, billableMinutes, amount };
}

/** Charge if the rental were checked out at its expected checkout time. */
export function estimateRentalAmount(snapshot: RentalSnapshot, checkedInAt: string, expectedCheckoutAt: string): number {
  return billRental({ checkedInAt, checkedOutAt: expectedCheckoutAt, snapshot, endReason: 'CHECKED_OUT' }).amount;
}

/** R12: the rental after a transfer keeps rate and block and owes only the rest of the minimum. */
export function carryOverSnapshot(snapshot: RentalSnapshot, movedBilling: RentalBilling): RentalSnapshot {
  return { ...snapshot, minimumDurationMinutes: Math.max(0, snapshot.minimumDurationMinutes - movedBilling.billableMinutes) };
}
