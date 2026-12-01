import { z } from 'zod';
import { artistKinds } from './artist.schema.ts';
import {
  calendarDateSchema,
  toVietnamDateAndTime,
  toVietnamIso,
  type Program,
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

const localTimePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export const assignmentArtistSchema = z.object({
  id: z.number().int().positive(),
  stageName: z.string().min(1),
  kind: z.enum(artistKinds).optional(),
  email: z.string().email().optional(),
  phone: z.string().nullable().optional(),
});

export const artistAssignmentSchema = z.object({
  scheduleSlotId: z.number().int().positive(),
  artistId: z.number().int().positive(),
  invitationId: z.number().int().positive().nullable().optional(),
  status: z.enum(assignmentStatuses),
  reason: z.string().nullable().optional(),
  artist: assignmentArtistSchema.optional(),
});

export type ArtistAssignment = z.infer<typeof artistAssignmentSchema>;

export const scheduleSlotSchema = z.object({
  id: z.number().int().positive(),
  scheduleVersionId: z.number().int().positive(),
  startsAt: z.string(),
  endsAt: z.string(),
  kind: z.enum(scheduleSlotKinds),
  stage: z.string().min(1).max(50),
  artistAssignments: z.array(artistAssignmentSchema).default([]),
});

export type ScheduleSlot = z.infer<typeof scheduleSlotSchema>;

export const scheduleVersionSchema = z.object({
  id: z.number().int().positive(),
  programId: z.number().int().positive(),
  version: z.number().int().positive(),
  reason: z.string().nullable().optional(),
  status: z.enum(scheduleVersionStatuses),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  scheduleSlots: z.array(scheduleSlotSchema).default([]),
});

export type ScheduleVersion = z.infer<typeof scheduleVersionSchema>;

export const scheduleVersionListSchema = z
  .union([
    z.array(scheduleVersionSchema),
    z.object({
      items: z.array(scheduleVersionSchema),
    }),
  ])
  .transform((value) => (Array.isArray(value) ? value : value.items));

export const publishChecklistItemSchema = z.object({
  key: z.string().min(1),
  label: z.string().optional(),
  status: z.enum(publishCheckOutcomes),
  message: z.string().nullable().optional(),
});

export type PublishChecklistItem = z.infer<typeof publishChecklistItemSchema>;

export const publishChecklistSchema = z.object({
  scheduleVersionId: z.number().int().positive().optional(),
  canPublish: z.boolean().optional(),
  items: z.array(publishChecklistItemSchema),
});

export type PublishChecklist = z.infer<typeof publishChecklistSchema>;

export const scheduleSlotFormSchema = z
  .object({
    eventDate: calendarDateSchema,
    startTime: z.string().regex(localTimePattern, 'events.programs.errors.timeRequired'),
    endTime: z.string().regex(localTimePattern, 'events.programs.errors.timeRequired'),
    kind: z.enum(scheduleSlotKinds),
    stage: z
      .string()
      .trim()
      .min(1, 'events.schedules.errors.stageRequired')
      .max(50, 'events.schedules.errors.stageTooLong'),
  })
  .refine((values) => values.startTime < values.endTime, {
    path: ['endTime'],
    message: 'events.programs.errors.endBeforeStart',
  });

export type ScheduleSlotFormValues = z.infer<typeof scheduleSlotFormSchema>;

export const attachAssignmentFormSchema = z.object({
  artistId: z
    .number({ message: 'events.invitations.errors.artistRequired' })
    .int('events.invitations.errors.artistRequired')
    .positive('events.invitations.errors.artistRequired'),
  invitationId: z.number().int().positive().nullable().optional(),
});

export type AttachAssignmentFormValues = z.infer<typeof attachAssignmentFormSchema>;

export const createVersionReasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'events.schedules.errors.reasonRequired')
    .max(255, 'events.schedules.errors.reasonTooLong'),
});

export const cancelProgramFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'events.schedules.errors.cancelReasonRequired')
    .max(500, 'events.schedules.errors.cancelReasonTooLong'),
});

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

export function canPublishChecklist(checklist: PublishChecklist): boolean {
  if (checklist.items.length === 0) return false;
  const allApplicablePass = checklist.items.every((item) => item.status !== 'FAIL');
  if (checklist.canPublish !== undefined) {
    return checklist.canPublish && allApplicablePass;
  }
  return allApplicablePass;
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

/**
 * Detects unhandled time gaps between consecutive sorted slots in a schedule version (QD15).
 */
export function detectScheduleGaps(
  slots: ReadonlyArray<Pick<ScheduleSlot, 'startsAt' | 'endsAt'>>,
): Array<{ startsAt: string; endsAt: string }> {
  if (slots.length < 2) return [];
  const sorted = [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const gaps: Array<{ startsAt: string; endsAt: string }> = [];
  let maxEndIso = sorted[0].endsAt;
  let maxEndMs = Date.parse(maxEndIso);

  for (let i = 1; i < sorted.length; i += 1) {
    const slot = sorted[i];
    const startMs = Date.parse(slot.startsAt);
    const endMs = Date.parse(slot.endsAt);
    if (startMs > maxEndMs) {
      gaps.push({ startsAt: maxEndIso, endsAt: slot.startsAt });
    }
    if (endMs > maxEndMs) {
      maxEndMs = endMs;
      maxEndIso = slot.endsAt;
    }
  }
  return gaps;
}

export function defaultSlotFormValues(
  program: Pick<Program, 'startsAt' | 'endsAt'>,
): ScheduleSlotFormValues {
  const start = toVietnamDateAndTime(program.startsAt);
  const end = toVietnamDateAndTime(program.endsAt);
  return {
    eventDate: start.date,
    startTime: start.time,
    endTime: end.time,
    kind: 'PERFORMANCE',
    stage: 'Sân khấu chính',
  };
}

export function slotToFormValues(slot: ScheduleSlot): ScheduleSlotFormValues {
  const start = toVietnamDateAndTime(slot.startsAt);
  const end = toVietnamDateAndTime(slot.endsAt);
  return {
    eventDate: start.date,
    startTime: start.time,
    endTime: end.time,
    kind: slot.kind,
    stage: slot.stage,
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
