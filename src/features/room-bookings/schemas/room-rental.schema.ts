import { z } from 'zod';

// Rental DTOs follow the contract in docs/study-room-check-in-out.md, served by the backend and the fixture
// alike. API functions parse responses with them so a contract drift fails at the boundary instead of inside
// components. Live answers pass through `room-rentals.adapter.ts` first (N4). `PAY` and
// `ORDER_CANCELLATION_PENDING` come only from the fixture; the backend sends a subset of these enums.

const isoInstant = z.iso.datetime({ offset: true });
const money = z.number().int().nonnegative();
const minutes = z.number().int().nonnegative();
const roomRef = z.object({ id: z.number().int(), code: z.string(), name: z.string() });

export const roomRentalStatusSchema = z.enum(['IN_USE', 'CHECKED_OUT', 'COMPLETED']);
export const rentalActionSchema = z.enum(['EXTEND', 'MOVE', 'CHECK_OUT', 'PAY', 'CONFIRM_READY']);
export const readyBlockerSchema = z.enum(['ORDER_UNPAID', 'ITEMS_PENDING', 'ORDER_CANCELLATION_PENDING']);
export const checkInBlockerSchema = z.enum(['ROOM_OCCUPIED', 'ROOM_NOT_READY', 'ROOM_UNAVAILABLE', 'SLOT_CONFLICT', 'TOO_EARLY']);
export const moveTargetReasonSchema = z.enum(['ROOM_OCCUPIED', 'ROOM_NOT_READY', 'ROOM_UNAVAILABLE', 'SLOT_CONFLICT', 'CAPACITY_EXCEEDED']);
export const rentalEndReasonSchema = z.enum(['CHECKED_OUT', 'MOVED']);

/** Values fixed at check-in (R1) and carried over on transfer (R12). */
export const rentalSnapshotSchema = z.object({
  hourlyRate: money,
  minimumDurationMinutes: minutes,
  roundingBlockMinutes: z.number().int().positive(),
});

export const rentalBillingSchema = z.object({ actualMinutes: minutes, billableMinutes: minutes, amount: money });

export const rentalOrderSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  status: z.enum(['OPEN', 'PAID', 'CANCELLED']),
  /** BL-060: derived by the server from the order and its collections. */
  paymentState: z.enum(['UNPAID', 'AWAITING_BANK', 'NEEDS_RECONCILIATION', 'PAID', 'CANCELLED']),
  roomCharge: money,
  itemsAmount: money,
  paidAmount: money,
  total: money,
});

export const roomRentalSchema = z.object({
  id: z.number().int(),
  room: roomRef,
  booking: z.object({ id: z.number().int(), code: z.string() }).nullable(),
  checkInType: z.enum(['BOOKED', 'WALK_IN']),
  contactName: z.string(),
  phone: z.string(),
  guestCount: z.number().int().positive(),
  checkedInAt: isoInstant,
  expectedCheckoutAt: isoInstant,
  checkedOutAt: isoInstant.nullable(),
  snapshot: rentalSnapshotSchema,
  status: roomRentalStatusSchema,
  endReason: rentalEndReasonSchema.nullable(),
  movedFromRentalId: z.number().int().nullable(),
  movedToRentalId: z.number().int().nullable(),
  overstay: z.boolean(),
  estimatedAmount: money,
  billing: rentalBillingSchema.nullable(),
  order: rentalOrderSchema.nullable(),
  readyBlockers: z.array(readyBlockerSchema),
  allowedActions: z.array(rentalActionSchema),
});

export const moveOptionsSchema = z.object({
  rooms: z.array(roomRef.extend({
    capacity: z.number().int().positive(),
    available: z.boolean(),
    reason: moveTargetReasonSchema.nullable(),
  })),
  /** Charge of the current rental if it were moved now (no minimum, R13). */
  currentCharge: money,
});

/** Informative only: the checkout result is the source of truth (D11). */
export const checkoutPreviewSchema = z.object({
  at: isoInstant,
  actualMinutes: minutes,
  billableMinutes: minutes,
  roomCharge: money,
  itemsAmount: money,
  total: money,
});

export const moveResultSchema = z.object({ from: roomRentalSchema, to: roomRentalSchema });

export type RoomRental = z.infer<typeof roomRentalSchema>;
export type RoomRentalStatus = z.infer<typeof roomRentalStatusSchema>;
export type RentalAction = z.infer<typeof rentalActionSchema>;
export type ReadyBlocker = z.infer<typeof readyBlockerSchema>;
export type CheckInBlocker = z.infer<typeof checkInBlockerSchema>;
export type MoveTargetReason = z.infer<typeof moveTargetReasonSchema>;
export type RentalEndReason = z.infer<typeof rentalEndReasonSchema>;
export type RentalSnapshot = z.infer<typeof rentalSnapshotSchema>;
export type RentalBilling = z.infer<typeof rentalBillingSchema>;
export type RentalOrder = z.infer<typeof rentalOrderSchema>;
export type MoveOptions = z.infer<typeof moveOptionsSchema>;
export type CheckoutPreview = z.infer<typeof checkoutPreviewSchema>;
export type MoveResult = z.infer<typeof moveResultSchema>;
