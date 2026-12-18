import { z } from 'zod';
import {
  calendarDateSchema, isValidCoverUrl, programDateAndTime, programKinds, programTimeSchema,
  toVietnamIso, type Program,
} from './program.schema.ts';

export const scheduleVersionStatuses = [
  'DRAFT',
  'FINALIZED',
  'PUBLISHED',
  'SUPERSEDED',
] as const;

export const scheduleSlotKinds = [
  'SOUNDCHECK',
  'PERFORMANCE',
  'BREAK',
  'PREPARATION',
] as const;

export const assignmentStatuses = [
  'PENDING',
  'PARTICIPATING',
  'NOT_PARTICIPATING',
] as const;

export const publishCheckOutcomes = ['PASS', 'FAIL', 'NOT_APPLICABLE'] as const;

export type ScheduleVersionStatus = (typeof scheduleVersionStatuses)[number];
export type ScheduleSlotKind = (typeof scheduleSlotKinds)[number];
export type AssignmentStatus = (typeof assignmentStatuses)[number];
export type PublishCheckOutcome = (typeof publishCheckOutcomes)[number];

const id = z.int().min(1).max(2_147_483_647);
const revision = z.int().min(1).max(4_294_967_295);
const instant = z.iso.datetime({ offset: true }).refine(value => !/\.\d{4}/.test(value)
  && Date.parse(value) >= 1000 && Date.parse(value) <= Date.parse('2038-01-19T03:14:07Z'));
const stamp = z.object({ employeeId: id.nullable(), at: z.iso.datetime() }).nullable();

const reviewedProgram = z.object({
  name: z.string().trim().min(1).max(150),
  description: z.string().max(16_000), // Legacy snapshots may have an empty description.
  coverImageUrl: z.string().min(1).refine(isValidCoverUrl).nullable().optional(),
  kind: z.enum(programKinds),
  areaId: id,
  startsAt: instant,
  endsAt: instant,
  specialEvent: z.object({
    capacityLimit: z.int().min(1).max(65_535),
    surchargePerPerson: z.int().min(0).max(4_294_967_295),
    registrationDeadline: instant,
    cancellationDeadline: instant,
    holdMinutes: z.int().min(1).max(65_535),
  }).optional(),
}).refine(program => (program.kind === 'SPECIAL') === !!program.specialEvent);

export const snapshotSchema = z.object({
  program: reviewedProgram,
  musicCutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
});
export type ScheduleSnapshot = z.infer<typeof snapshotSchema>;

const slotFields = z.object({
  id, startsAt: instant, endsAt: instant,
  stage: z.string().trim().min(1).max(50),
  kind: z.enum(scheduleSlotKinds),
  content: z.string().max(4000).nullable(),
});

export const artistAssignmentSchema = z.object({
  artistId: id,
  invitationId: id.nullable(),
  artistName: z.string(),
  artistEmail: z.string(),
  status: z.enum(assignmentStatuses),
  effectiveStatus: z.enum(assignmentStatuses),
});
export type ArtistAssignment = z.infer<typeof artistAssignmentSchema>;
export const scheduleSlotSchema = slotFields.extend({ assignments: z.array(artistAssignmentSchema) });
export type ScheduleSlot = z.infer<typeof scheduleSlotSchema>;

const summary = z.object({
  id, version: z.int().positive(), reason: z.string().nullable(), status: z.enum(scheduleVersionStatuses),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
});
export type VersionSummary = z.infer<typeof summary>;

const pagination = z.object({
  page: z.int().positive(), pageSize: z.int().min(1).max(50),
  totalItems: z.int().nonnegative(), totalPages: z.int().nonnegative(),
});
export const schedulePageSchema = z.object({ items: z.array(summary), pagination });
export const scheduleVersionSchema = summary.extend({
  programRevision: revision,
  snapshot: snapshotSchema.nullable(),
  slots: z.array(scheduleSlotSchema).refine(slots => new Set(slots.map(slot => slot.id)).size === slots.length),
  finalized: stamp,
  published: stamp,
});
export type ScheduleVersion = z.infer<typeof scheduleVersionSchema>;

export const checklistSchema = z.object({
  versionId: id,
  canFinalize: z.boolean(),
  canPublish: z.boolean(),
  items: z.array(z.object({
    code: z.string().min(1), status: z.enum(publishCheckOutcomes), message: z.string(),
    slotIds: z.array(id), artistId: id.optional(),
  })),
});
export type PublishChecklist = z.infer<typeof checklistSchema>;

const delivery = z.object({ queued: z.int().nonnegative() });
export const transitionSchema = z.object({ version: scheduleVersionSchema, delivery });
export const lifecycleSchema = z.object({
  publicationState: z.enum(['UPDATING', 'CANCELLED']),
  bookingAllowed: z.literal(false), programRevision: revision, delivery,
});
export const releaseSchema = z.object({ invitationId: id, programRevision: revision, delivery });
export const notificationSchema = z.object({
  id, event: z.string(), versionId: id.nullable(), recipient: z.string(),
  status: z.enum(['PENDING', 'SENDING', 'SENT', 'FAILED', 'UNCERTAIN', 'SUPERSEDED']),
  attempts: z.int().nonnegative(), lastAttemptAt: z.iso.datetime().nullable(), createdAt: z.iso.datetime(),
});
export type ScheduleNotification = z.infer<typeof notificationSchema>;
export const notificationPageSchema = z.object({ items: z.array(notificationSchema), pagination });
export const publicScheduleSchema = z.object({
  programId: id, versionId: id, program: reviewedProgram,
  publicationState: z.enum(['PUBLISHED', 'UPDATING', 'CANCELLED']),
  slots: z.array(slotFields.extend({ artists: z.array(z.string()) }).strict()),
  bookingAllowed: z.boolean(),
}).refine(value => value.publicationState === 'PUBLISHED' || (!value.bookingAllowed && !value.slots.length));

// Legacy history can be displayed, but cannot initialize an editor or authorize a transition.
const historyRow = summary.omit({ createdAt: true, updatedAt: true });
/** @deprecated Use schedulePageSchema for the paginated program API. */
export const scheduleVersionListSchema = z.union([
  z.array(historyRow), z.object({ items: z.array(historyRow) }).transform(value => value.items),
]);
/** @deprecated Use checklistSchema to require the version and both decisions. */
export const publishChecklistSchema = z.object({
  canPublish: z.boolean().optional(),
  items: z.array(z.object({ key: z.string(), status: z.enum(publishCheckOutcomes) })),
});

export function canPublishChecklist(checklist: {
  canPublish?: boolean; items: { status: PublishCheckOutcome }[];
}) {
  return checklist.canPublish === true && checklist.items.length > 0 && checklist.items.every(item => item.status !== 'FAIL');
}

export const scheduleSlotFormSchema = z.object({
  eventDate: calendarDateSchema,
  startTime: programTimeSchema,
  endTime: programTimeSchema,
  kind: z.enum(scheduleSlotKinds),
  stage: slotFields.shape.stage,
  content: z.string().trim().max(4000).optional(),
}).refine(values => Date.parse(toVietnamIso(values.eventDate, values.startTime)) <
    Date.parse(toVietnamIso(values.eventDate, values.endTime)), {
  path: ['endTime'], message: 'events.programs.errors.endBeforeStart',
});
export type ScheduleSlotFormValues = z.infer<typeof scheduleSlotFormSchema>;

export const attachAssignmentFormSchema = z.object({ artistId: id, invitationId: id });
export const createVersionReasonSchema = z.object({
  reason: z.string().trim().min(1, 'events.schedules.errors.reasonRequired')
    .max(255, 'events.schedules.errors.reasonTooLong'),
});
export const cancelProgramFormSchema = createVersionReasonSchema;

export function isVersionEditable(
  version: Pick<ScheduleVersion, 'version' | 'status'>,
  allVersions: ReadonlyArray<Pick<ScheduleVersion, 'version'>>,
  programStatus?: Program['status'],
): boolean {
  if (programStatus === 'CANCELLED') return false;
  return isLatestDraft(version, allVersions);
}

export function isLatestDraft(
  version: Pick<ScheduleVersion, 'version' | 'status'>,
  allVersions: ReadonlyArray<Pick<ScheduleVersion, 'version'>>,
): boolean {
  if (version.status !== 'DRAFT' || allVersions.length === 0) return false;
  const maxVersion = Math.max(...allVersions.map((item) => item.version));
  return version.version === maxVersion;
}

/**
 * Returns true when an invitation's [startsAt, endsAt] matches the slot's time window.
 * Prevents linking an artist's acceptance from one time slot to a different slot (QD20).
 */
export function doesInvitationMatchSlotTime(
  invitation: { startsAt: string; endsAt: string },
  slot: Pick<ScheduleSlot, 'startsAt' | 'endsAt'>,
): boolean {
  const invStart = Date.parse(invitation.startsAt);
  const invEnd = Date.parse(invitation.endsAt);
  const slotStart = Date.parse(slot.startsAt);
  const slotEnd = Date.parse(slot.endsAt);
  if (
    Number.isNaN(invStart) ||
    Number.isNaN(invEnd) ||
    Number.isNaN(slotStart) ||
    Number.isNaN(slotEnd)
  ) {
    return false;
  }
  return invStart === slotStart && invEnd === slotEnd;
}

type TimedSlot = Pick<ScheduleSlot, 'startsAt' | 'endsAt'> & { stage?: string };

export function detectScheduleGaps(slots: readonly TimedSlot[], bounds?: TimedSlot) {
  const gaps: { startsAt: string; endsAt: string; stage?: string }[] = [];
  const ends = new Map<string, string>();
  for (const slot of [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    const stage = slot.stage?.toLowerCase() ?? '';
    if (bounds && (Date.parse(slot.endsAt) <= Date.parse(bounds.startsAt) ||
      Date.parse(slot.startsAt) >= Date.parse(bounds.endsAt))) continue;
    const start = bounds && Date.parse(slot.startsAt) < Date.parse(bounds.startsAt) ? bounds.startsAt : slot.startsAt;
    const slotEnd = bounds && Date.parse(slot.endsAt) > Date.parse(bounds.endsAt) ? bounds.endsAt : slot.endsAt;
    const end = ends.get(stage) ?? bounds?.startsAt;
    if (end && Date.parse(end) < Date.parse(start)) {
      gaps.push({ startsAt: end, endsAt: start, ...(stage && { stage }) });
    }
    if (!end || Date.parse(slotEnd) > Date.parse(end)) ends.set(stage, slotEnd);
  }
  for (const [stage, end] of ends) {
    if (bounds && Date.parse(end) < Date.parse(bounds.endsAt)) {
      gaps.push({ stage, startsAt: end, endsAt: bounds.endsAt });
    }
  }
  return gaps;
}

export function defaultSlotFormValues(
  program: Pick<Program, 'startsAt' | 'endsAt'>,
): ScheduleSlotFormValues {
  const start = programDateAndTime(program.startsAt);
  const end = programDateAndTime(program.endsAt);
  return {
    eventDate: start.date,
    startTime: start.time,
    endTime: end.time,
    kind: 'PERFORMANCE',
    stage: 'Sân khấu chính',
  };
}

export function slotToFormValues(slot: Omit<ScheduleSlot, 'id'>): ScheduleSlotFormValues {
  const start = programDateAndTime(slot.startsAt);
  const end = programDateAndTime(slot.endsAt);
  return {
    eventDate: start.date,
    startTime: start.time,
    endTime: end.time,
    kind: slot.kind,
    stage: slot.stage,
    content: slot.content ?? '',
  };
}

export function toSlotPayload(values: ScheduleSlotFormValues) {
  return {
    startsAt: toVietnamIso(values.eventDate, values.startTime),
    endsAt: toVietnamIso(values.eventDate, values.endTime),
    kind: values.kind,
    stage: values.stage.trim(),
  };
}

/**
 * Validates that slot [startsAt, endsAt] lies within [program.startsAt, program.endsAt],
 * reporting start and end boundary violations independently.
 */
export function validateSlotAgainstProgram(
  values: ScheduleSlotFormValues,
  program: Pick<Program, 'startsAt' | 'endsAt'>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const startsAtMs = Date.parse(toVietnamIso(values.eventDate, values.startTime));
  const endsAtMs = Date.parse(toVietnamIso(values.eventDate, values.endTime));
  const programStartMs = Date.parse(program.startsAt);
  const programEndMs = Date.parse(program.endsAt);

  if (startsAtMs < programStartMs) {
    errors.startTime = 'events.schedules.errors.slotOutOfRange';
  }
  if (endsAtMs > programEndMs) {
    errors.endTime = 'events.schedules.errors.slotOutOfRange';
  }
  return errors;
}
