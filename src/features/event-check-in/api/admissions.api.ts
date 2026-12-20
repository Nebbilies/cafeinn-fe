import { z } from 'zod';
import { staffRequest } from '../../auth/api/auth.api.ts';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';
import { admissionReference } from '../admission-references.ts';

const id = z.int().positive();
const count = z.int().nonnegative();
const instant = z.iso.datetime();
export const contextSchema = z.object({
  programId: id, opensAt: instant, closesAt: instant, canAdmit: z.boolean(),
  reason: z.enum(['EVENT_ADMISSION_CLOSED', 'EVENT_ADMISSION_UPDATING']).nullable(),
  capacity: count, surchargePerPerson: count, arrived: count, held: count, remaining: count,
});
const attendance = z.object({
  attendanceId: id, bookingCode: z.string().nullable(), contactName: z.string().nullable(),
  phone: z.string().nullable(), arrivedGuestCount: count, createdAt: instant,
});
const history = z.object({ items: z.array(attendance), pagination: paginationSchema });
const storedReceipt = z.object({
  attendanceId: id, checkInId: id, surchargeId: id, guestCount: count, unitPrice: count, amount: count,
  bookingCode: z.string().nullable(), bookingStatus: z.enum(['PARTIALLY_ARRIVED', 'ARRIVED']).nullable(),
  bookingArrivedGuestCount: count.nullable(), bookingHeldGuestCount: count.nullable(),
  arrived: count, held: count, remaining: count, createdAt: instant,
});
const detail = attendance.extend({
  checkIns: z.array(z.object({
    id, guestCount: count, createdAt: instant,
    operation: z.object({ operationId: admissionReference, receipt: storedReceipt }).nullish(),
    metadata: z.object({
      source: z.enum(['BOOKING', 'WALK_IN', 'ALREADY_SEATED']), employeeId: id.nullable(),
      representativeName: z.string().nullable(), diningTableId: id.nullable(),
    }).nullable(),
    surcharge: z.object({ id, unitPrice: count, amount: count, orderId: id.nullable(),
      collectedAmount: count, remainingAmount: count }).nullable(),
  })),
});
const receipt = storedReceipt.extend({ replayed: z.boolean() });
export type AdmissionContext = z.infer<typeof contextSchema>;
export type Attendance = z.infer<typeof attendance>;
export type AttendanceDetail = z.infer<typeof detail>;
export type AdmissionReceipt = z.infer<typeof receipt>;
export type DirectSource = 'WALK_IN' | 'ALREADY_SEATED';
type Batch = { operationId: string; guestCount: number; guestConfirmed: true; expectedSurchargePerPerson: number; diningTableId?: number };
export type AdmissionRequest =
  | { kind: 'booking'; body: Batch & { bookingCode: string; bookingContact: { type: 'PHONE' | 'EMAIL'; value: string };
      representativeName?: string; expectedArrivedGuestCount: number } }
  | { kind: 'direct'; body: Batch & { source: DirectSource; contactName: string; phone: string; newGuestsConfirmed: boolean } }
  | { kind: 'batch'; attendanceId: number; body: Batch & { source: DirectSource; expectedArrivedGuestCount: number } };

const path = (programId: number) => '/programs/' + programId + '/admissions';
export async function readContext(programId: number, signal: AbortSignal) {
  return contextSchema.parse(await staffRequest(path(programId) + '/context', 'GET', undefined, signal));
}
export async function listAttendances(programId: number, page: number, pageSize: number, search: string, signal: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (search) params.set('search', search);
  return history.parse(await staffRequest(path(programId) + '?' + params, 'GET', undefined, signal));
}
export async function readAttendance(programId: number, attendanceId: number, signal: AbortSignal) {
  return detail.parse(await staffRequest(path(programId) + '/' + attendanceId, 'GET', undefined, signal));
}
export async function recordArrival(programId: number, request: AdmissionRequest, expectedSessionId: string, signal: AbortSignal) {
  const suffix = request.kind === 'batch' ? request.attendanceId + '/batches'
    : { booking: 'bookings', direct: 'walk-ins' }[request.kind];
  return receipt.parse(await staffRequest(path(programId) + '/' + suffix, 'POST', { ...request.body, expectedSessionId }, signal));
}
