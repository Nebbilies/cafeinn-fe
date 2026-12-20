import { z } from 'zod';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';

// Limits follow the backend room schema: code ≤ 10 characters, name ≤ 50, capacity 1–255, hourly rate an
// unsigned integer, minimum duration 1–65535 minutes, amenities ≤ 200 or null.
export const maxRoomCodeLength = 10;
export const maxHourlyRate = 4_294_967_295;
export const maxMinimumDurationMinutes = 65_535;
export const maxAmenitiesLength = 200;

/** `Room` of the backend: GET /rooms, GET /rooms/:id and the answers of POST and PATCH. */
export const studyRoomSchema = z.object({
  id: z.int().positive(),
  code: z.string(),
  name: z.string(),
  capacity: z.int().min(1).max(255),
  hourlyRate: z.int().min(0).max(maxHourlyRate),
  minimumDurationMinutes: z.int().min(1).max(maxMinimumDurationMinutes),
  amenities: z.string().max(maxAmenitiesLength).nullable(),
  status: z.enum(['ACTIVE', 'MAINTENANCE']),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type StudyRoom = z.infer<typeof studyRoomSchema>;

export const studyRoomPageSchema = z.object({ items: z.array(studyRoomSchema), pagination: paginationSchema });
export type StudyRoomPage = z.infer<typeof studyRoomPageSchema>;

const editableFields = z.object({
  code: z.string().trim().toUpperCase().min(1).max(maxRoomCodeLength),
  name: z.string().trim().min(1).max(50),
  capacity: z.int().min(1).max(255),
  hourlyRate: z.int().min(0).max(maxHourlyRate),
  minimumDurationMinutes: z.int().min(1).max(maxMinimumDurationMinutes),
  amenities: z.string().trim().max(maxAmenitiesLength).nullable().optional(),
});

/** Body of POST /rooms. A new room is always active; status is not accepted. */
export const createStudyRoomSchema = editableFields.strict();
export type CreateStudyRoomBody = z.input<typeof createStudyRoomSchema>;

/** Body of PATCH /rooms/:id: any of the fields, at least one. Status changes only through maintenance. */
export const patchStudyRoomSchema = editableFields.partial().strict().refine((input) => Object.keys(input).length > 0);
export type PatchStudyRoomBody = z.input<typeof patchStudyRoomSchema>;

// Client-side checks for the form only; the backend remains the authority.
// Messages are translation keys under `studyRooms.errors`.
export const studyRoomFormSchema = z.object({
  code: z.string().trim().min(1, { error: 'codeRequired' }).max(maxRoomCodeLength, { error: 'codeTooLong' }),
  name: z.string().trim().min(1, { error: 'nameRequired' }).max(50, { error: 'nameTooLong' }),
  capacity: z.number({ error: 'capacityInvalid' }).int({ error: 'capacityInvalid' }).min(1, { error: 'capacityInvalid' }).max(255, { error: 'capacityInvalid' }),
  hourlyRate: z.number({ error: 'hourlyRateInvalid' }).int({ error: 'hourlyRateInvalid' }).min(0, { error: 'hourlyRateInvalid' }).max(maxHourlyRate, { error: 'hourlyRateInvalid' }),
  minimumDurationMinutes: z.number({ error: 'minimumDurationInvalid' }).int({ error: 'minimumDurationInvalid' }).min(1, { error: 'minimumDurationInvalid' }).max(maxMinimumDurationMinutes, { error: 'minimumDurationInvalid' }),
  amenities: z.string().trim().max(maxAmenitiesLength, { error: 'amenitiesTooLong' }),
});

export type StudyRoomFormField = keyof z.infer<typeof studyRoomFormSchema>;
export type StudyRoomFormErrors = Partial<Record<StudyRoomFormField, string>>;

// NumberInput can emit digit strings with leading zeros before the field blurs.
function normalizeWholeNumberInput(value: unknown) {
  return typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
}

export function validateStudyRoomForm(values: Record<StudyRoomFormField, unknown>) {
  const result = studyRoomFormSchema.safeParse({
    ...values,
    code: typeof values.code === 'string' ? values.code.trim().toUpperCase() : values.code,
    capacity: normalizeWholeNumberInput(values.capacity),
    hourlyRate: normalizeWholeNumberInput(values.hourlyRate),
    minimumDurationMinutes: normalizeWholeNumberInput(values.minimumDurationMinutes),
  });
  if (result.success) return { data: result.data, errors: {} as StudyRoomFormErrors };
  const errors: StudyRoomFormErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as StudyRoomFormField;
    errors[field] ??= issue.message;
  }
  return { data: null, errors };
}

const instant = z.iso.datetime();

/** `GET /rooms/:id/maintenance-impact`: what entering maintenance would affect. */
export const maintenanceImpactSchema = z.object({
  room: z.object({ id: z.int().positive(), code: z.string(), name: z.string(), status: z.enum(['ACTIVE', 'MAINTENANCE']) }),
  /** Held bookings that still hold the room; each needs one resolution. */
  bookings: z.array(z.object({
    id: z.int().positive(),
    contactName: z.string(),
    guestCount: z.int().min(1).max(255),
    /** The phone to call; present only for a booking without an email. */
    manualContactPhone: z.string().nullable(),
    expectedCheckinAt: instant,
    expectedCheckoutAt: instant,
  })),
  /** Rentals in progress; any of them blocks the action. */
  rentals: z.array(z.object({
    id: z.int().positive(), contactName: z.string(), guestCount: z.int().min(1).max(255), checkedInAt: instant, expectedCheckoutAt: instant,
  })),
});
export type MaintenanceImpact = z.infer<typeof maintenanceImpactSchema>;

export const maxResolutionReasonLength = 255;
const bookingId = z.int().positive();

export const maintenanceResolutionSchema = z.discriminatedUnion('action', [
  z.object({ bookingId, action: z.literal('TRANSFER'), targetRoomId: z.int().positive() }).strict(),
  z.object({ bookingId, action: z.literal('CANCEL'), reason: z.string().trim().min(1).max(maxResolutionReasonLength) }).strict(),
]);
export type MaintenanceResolution = z.input<typeof maintenanceResolutionSchema>;

/** Body of `POST /rooms/:id/enter-maintenance`: one resolution per held booking, none twice. */
export const enterMaintenanceBodySchema = z.object({ resolutions: z.array(maintenanceResolutionSchema) }).strict()
  .refine(({ resolutions }) => new Set(resolutions.map((item) => item.bookingId)).size === resolutions.length);
export type EnterMaintenanceBody = z.input<typeof enterMaintenanceBodySchema>;

/** Answer of enter-maintenance: guests to call, because they have no email. */
export const enterMaintenanceResultSchema = z.object({
  manualContacts: z.array(z.discriminatedUnion('action', [
    z.object({ bookingId, contactName: z.string(), phone: z.string(), action: z.literal('CANCEL') }),
    z.object({ bookingId, contactName: z.string(), phone: z.string(), action: z.literal('TRANSFER'), targetRoomId: z.int().positive() }),
  ])),
});
export type EnterMaintenanceResult = z.infer<typeof enterMaintenanceResultSchema>;
