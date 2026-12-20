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
const tableOptions = z.object({
  items: z.array(z.object({ id, code: z.string() })),
  pagination: paginationSchema,
});
export type AdmissionContext = z.infer<typeof contextSchema>;
export type Attendance = z.infer<typeof attendance>;
export type AttendanceDetail = z.infer<typeof detail>;
export type AdmissionReceipt = z.infer<typeof receipt>;
const directSource = z.enum(['WALK_IN', 'ALREADY_SEATED']);
const batch = z.strictObject({
  operationId: z.uuid(), guestCount: id, guestConfirmed: z.literal(true),
  expectedSurchargePerPerson: count, diningTableId: id.optional(),
});
export const admissionRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('booking'), body: batch.extend({
    bookingCode: z.string(), bookingContact: z.strictObject({ type: z.enum(['PHONE', 'EMAIL']), value: z.string() }),
    representativeName: z.string().optional(), expectedArrivedGuestCount: count,
  }) }),
  z.strictObject({ kind: z.literal('direct'), body: batch.extend({
    source: directSource, contactName: z.string(), phone: z.string(), newGuestsConfirmed: z.boolean(),
  }) }),
  z.strictObject({ kind: z.literal('batch'), attendanceId: id, body: batch.extend({
    source: directSource, expectedArrivedGuestCount: count,
  }) }),
]);
export type DirectSource = z.infer<typeof directSource>;
export type AdmissionRequest = z.infer<typeof admissionRequestSchema>;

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
export async function readAdmissionTables(programId: number, page: number, search: string, signal: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), pageSize: '50' });
  if (search) params.set('search', search);
  return tableOptions.parse(await staffRequest(path(programId) + '/tables?' + params, 'GET', undefined, signal));
}
export async function recordArrival(programId: number, request: AdmissionRequest, expectedSessionId: string, signal: AbortSignal) {
  const suffix = request.kind === 'batch' ? request.attendanceId + '/batches'
    : { booking: 'bookings', direct: 'walk-ins' }[request.kind];
  return receipt.parse(await staffRequest(path(programId) + '/' + suffix, 'POST', { ...request.body, expectedSessionId }, signal));
}
