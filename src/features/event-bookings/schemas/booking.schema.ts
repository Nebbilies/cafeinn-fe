import { z } from 'zod';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';

const instant = z.iso.datetime();
const count = z.int().nonnegative();
const id = z.int().positive();
const program = z.object({ id, name: z.string(), startsAt: instant, endsAt: instant });
const termsToken = z.string().regex(/^[a-f0-9]{64}$/);
export const terms = program.omit({ id: true }).extend({
  programId: id, areaId: id, capacityLimit: count, surchargePerPerson: count,
  registrationDeadline: instant, cancellationDeadline: instant, holdUntil: instant, termsToken,
});
const reference = z.string().regex(/^SK-\d{6,10}$/).refine(value => {
  const number = Number(value.slice(3));
  return number > 0 && number <= 2147483647 && value === 'SK-' + String(number).padStart(6, '0');
});
export const booking = z.object({
  bookingCode: reference, program, channel: z.enum(['ONLINE', 'STAFF_ASSISTED']),
  status: z.enum(['HELD', 'PARTIALLY_ARRIVED', 'ARRIVED', 'CANCELLED', 'NO_SHOW', 'HOLD_EXPIRED']),
  guestCount: count, arrivedGuestCount: count, heldGuestCount: count, surchargePerPerson: count,
  holdUntil: instant, cancellationDeadline: instant, createdAt: instant, canCancel: z.boolean(),
  cancelledByEvent: z.boolean().default(false),
  cancellationReason: z.enum(['BOOKING_ALREADY_CANCELLED', 'BOOKING_ALREADY_CHECKED_IN', 'BOOKING_HOLD_UNAVAILABLE', 'BOOKING_CANCELLATION_CLOSED']).nullable(),
});
const assisted = booking.extend({
  bookingId: id, contactName: z.string(), email: z.string().nullable(), phone: z.string().nullable(), notes: z.string().nullable(),
});
const deliveryStatus = z.enum(['SENT', 'FAILED', 'UNCERTAIN', 'NO_EMAIL']);
export const delivery = z.object({ deliveryStatus });
export const access = z.object({ accessToken: z.string().min(1), expiresAt: instant });
export const challenge = z.object({ challenge: z.string().min(1), expiresAt: instant });
export const guestReceipt = delivery.extend({ booking, ...access.shape });
export const staffReceipt = delivery.extend({ booking: assisted });
const lookup = { deliveryStatus: deliveryStatus.nullable() };
export const guestPage = z.object({ items: z.array(booking.extend(lookup)), pagination: paginationSchema });
export const staffPage = z.object({ items: z.array(assisted.extend(lookup)), pagination: paginationSchema });

const email = z.string().trim().toLowerCase().pipe(z.email().max(100));
const phone = z.string().trim().min(7).max(32);
const intent = z.strictObject({
  contactName: z.string().trim().min(1).max(100), phone, guestCount: z.int().min(1).max(65535),
  notes: z.string().trim().max(255).optional(), termsToken,
});
export const onlineIntent = intent.extend({ email });
export const staffIntent = intent.extend({ email: email.optional(), guestConfirmed: z.literal(true) });
export const staffSearch = z.discriminatedUnion('by', [
  z.strictObject({ by: z.literal('CODE'), value: reference }),
  z.strictObject({ by: z.literal('EMAIL'), value: email }),
  z.strictObject({ by: z.literal('PHONE'), value: phone }),
]);
export type Access = z.infer<typeof access>;
export type Challenge = z.infer<typeof challenge>;
export type OnlineIntent = z.infer<typeof onlineIntent>;
export type StaffIntent = z.infer<typeof staffIntent>;
export type StaffSearch = z.infer<typeof staffSearch>;
export type Receipt = { booking: z.infer<typeof booking> | z.infer<typeof assisted>; deliveryStatus: z.infer<typeof deliveryStatus> | null };
export type BookingPage = z.infer<typeof guestPage> | z.infer<typeof staffPage>;
export type StaffBooking = z.infer<typeof assisted>;
