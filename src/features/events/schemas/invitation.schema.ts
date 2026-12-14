import { z } from 'zod';
import { artistKinds } from './artist.schema.ts';
import {
  calendarDateSchema,
  isValidCalendarDate,
  toVietnamDateAndTime,
  toVietnamIso,
  type Program,
} from './program.schema.ts';

export const invitationStatuses = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
  'SUPERSEDED',
] as const;

export const emailDeliveryStatuses = ['PENDING', 'CLAIMED', 'SENT', 'FAILED', 'UNKNOWN'] as const;
export const MAX_INVITATION_CONTENT_LENGTH = 10_000;
export const MAX_WITHDRAW_REASON_LENGTH = 255;
const maxInvitationTime = Date.parse('2038-01-19T03:14:07.000Z');

export const publicInvitationOutcomes = [
  'ACCEPTED',
  'DECLINED',
  'EXPIRED',
  'SUPERSEDED',
] as const;

export type InvitationStatus = (typeof invitationStatuses)[number];
export type EmailDeliveryStatus = (typeof emailDeliveryStatuses)[number];
export type PublicInvitationOutcome = (typeof publicInvitationOutcomes)[number];

const localTimePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const INVITATION_TOKEN_PATTERN = /^[0-9a-f]{64}$/i;

export const invitationArtistSummarySchema = z.object({
  id: z.number().int().positive(),
  stageName: z.string().min(1),
  kind: z.enum(artistKinds).optional(),
  email: z.string().email().optional(),
  phone: z.string().nullable().optional(),
});

const invitationFields = z.object({
  id: z.number().int().positive(),
  programId: z.number().int().positive(),
  artistId: z.number().int().positive(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  content: z.string(),
  fee: z.number().int().min(0),
  responseDeadline: z.iso.datetime(),
  status: z.enum(invitationStatuses),
  createdAt: z.iso.datetime(),
});

export const invitationSchema = z.strictObject({
  ...invitationFields.shape,
  title: z.string().min(1),
  artistName: z.string(),
  commitmentReleasedAt: z.iso.datetime().optional(),
  respondedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
  delivery: z.object({
    status: z.enum(emailDeliveryStatuses),
    attempts: z.int().nonnegative(),
    lastAttemptAt: z.iso.datetime().nullable(),
  }),
  snapshotStale: z.literal(true).optional(),
  deliveryWarning: z.object({ code: z.string(), message: z.string().min(1) }).optional(),
});

export const invitationPageSchema = z.object({
  items: z.array(invitationSchema),
  pagination: z.object({
    page: z.int().positive(),
    pageSize: z.int().min(1).max(50),
    totalItems: z.int().nonnegative(),
    totalPages: z.int().nonnegative(),
  }),
});

export type ArtistInvitation = z.infer<typeof invitationSchema>;
export type InvitationPage = z.infer<typeof invitationPageSchema>;
export type InvitationListQuery = {
  page: number;
  pageSize: number;
  status?: InvitationStatus | null;
  artistId?: number;
  startsAfter?: string;
  endsBefore?: string;
};

// Legacy list and public response formats are separate from the current staff API.
const legacyInvitation = invitationFields.extend({
  updatedAt: z.string(),
  artist: invitationArtistSummarySchema.optional(),
  emailDeliveryStatus: z.enum(['SENT', 'FAILED']).nullable().optional(),
});

/** @deprecated Use invitationPageSchema to retain server pagination. */
export const invitationListSchema = z
  .union([
    z.array(legacyInvitation),
    z.object({
      items: z.array(legacyInvitation),
    }),
  ])
  .transform((value) => (Array.isArray(value) ? value : value.items));

export const publicInvitationSummarySchema = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().optional(),
  programName: z.string(),
  artistName: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  fee: z.number().int().min(0),
  content: z.string(),
  responseDeadline: z.string().optional(),
});

export const publicInvitationResponseSchema = z.object({
  outcome: z.enum(publicInvitationOutcomes),
  alreadyResponded: z.boolean(),
  invitation: publicInvitationSummarySchema,
});

export type PublicInvitationResponse = z.infer<typeof publicInvitationResponseSchema>;

export const inviteComposeFormSchema = z
  .object({
    artistId: z
      .number({ message: 'events.invitations.errors.artistRequired' })
      .int('events.invitations.errors.artistRequired')
      .positive('events.invitations.errors.artistRequired')
      .max(2_147_483_647, 'events.invitations.errors.artistRequired'),
    eventDate: calendarDateSchema,
    startTime: z.string().regex(localTimePattern, 'events.programs.errors.timeRequired'),
    endTime: z.string().regex(localTimePattern, 'events.programs.errors.timeRequired'),
    content: z
      .string()
      .trim()
      .min(1, 'events.invitations.errors.contentRequired')
      .max(MAX_INVITATION_CONTENT_LENGTH, 'events.invitations.errors.contentTooLong'),
    fee: z
      .number({ message: 'events.invitations.errors.feeInvalid' })
      .int('events.invitations.errors.feeInvalid')
      .min(0, 'events.invitations.errors.feeInvalid')
      .max(4_294_967_295, 'events.invitations.errors.feeInvalid'),
    responseDeadlineDate: calendarDateSchema,
    responseDeadlineTime: z
      .string()
      .regex(localTimePattern, 'events.programs.errors.deadlineRequired'),
  })
  .superRefine((values, ctx) => {
    for (const [field, time] of [
      ['eventDate', values.startTime],
      ['eventDate', values.endTime],
      ['responseDeadlineDate', values.responseDeadlineTime],
    ] as const) {
      const instant = Date.parse(toVietnamIso(values[field], time));
      if (instant < 1_000 || instant > maxInvitationTime) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'events.invitations.errors.dateRange' });
      }
    }
    if (values.startTime >= values.endTime) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'events.programs.errors.endBeforeStart',
      });
    }
    if (
      isValidCalendarDate(values.eventDate) &&
      isValidCalendarDate(values.responseDeadlineDate)
    ) {
      const startsAtMs = Date.parse(toVietnamIso(values.eventDate, values.startTime));
      const deadlineMs = Date.parse(
        toVietnamIso(values.responseDeadlineDate, values.responseDeadlineTime),
      );
      if (!Number.isNaN(startsAtMs) && !Number.isNaN(deadlineMs) && deadlineMs > startsAtMs) {
        ctx.addIssue({
          code: 'custom',
          path: ['responseDeadlineDate'],
          message: 'events.invitations.errors.deadlineAfterStart',
        });
      }
    }
  });

export type InviteComposeFormValues = z.infer<typeof inviteComposeFormSchema>;

export const supersedeInvitationSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'events.invitations.errors.reasonRequired')
    .max(MAX_WITHDRAW_REASON_LENGTH, 'events.invitations.errors.reasonTooLong'),
});

export type SupersedeInvitationValues = z.infer<typeof supersedeInvitationSchema>;

export function formatInvitationCode(id: number): string {
  return 'LM' + String(id).padStart(3, '0');
}

export function isValidInvitationToken(token: string): boolean {
  return INVITATION_TOKEN_PATTERN.test(token);
}

export function canSendInvitation(program: Pick<Program, 'status' | 'endsAt'>, now = Date.now()) {
  return program.status !== 'CANCELLED' && Date.parse(program.endsAt) > now;
}

export function canResendOrSupersede(
  invitation: Pick<ArtistInvitation, 'status' | 'snapshotStale'> & { responseDeadline?: string },
  now = Date.now(),
): boolean {
  return invitation.status === 'PENDING' && !invitation.snapshotStale &&
    (!invitation.responseDeadline || Date.parse(invitation.responseDeadline) > now);
}

export function canRetryInvitation(invitation: ArtistInvitation, program: Program, now = Date.now()) {
  const { status, attempts } = invitation.delivery;
  return canSendInvitation(program, now) && canResendOrSupersede(invitation, now) &&
    (status === 'PENDING' || status === 'FAILED' || (status === 'UNKNOWN' && attempts > 0));
}

export function toCreateInvitationPayload(values: InviteComposeFormValues) {
  return {
    artistId: values.artistId,
    startsAt: toVietnamIso(values.eventDate, values.startTime),
    endsAt: toVietnamIso(values.eventDate, values.endTime),
    content: values.content.trim(),
    fee: values.fee,
    responseDeadline: toVietnamIso(values.responseDeadlineDate, values.responseDeadlineTime),
  };
}

export type CreateInvitationInput = ReturnType<typeof toCreateInvitationPayload>;

export function defaultInviteFormValues(program: Pick<Program, 'startsAt' | 'endsAt'>) {
  const start = toVietnamDateAndTime(program.startsAt);
  const end = toVietnamDateAndTime(program.endsAt);
  return {
    eventDate: start.date,
    startTime: start.time,
    endTime: end.time,
    responseDeadlineDate: start.date,
    responseDeadlineTime: start.time,
  };
}

/**
 * Validates business rules that depend on the parent program timeframe and current clock:
 * - Invitation [startsAt, endsAt] must lie within [program.startsAt, program.endsAt].
 * - responseDeadline must be in the future (> now).
 */
export function validateInviteAgainstProgram(
  values: InviteComposeFormValues,
  program: Pick<Program, 'startsAt' | 'endsAt'>,
  now: Date = new Date(),
): Record<string, string> {
  const errors: Record<string, string> = {};
  const startsAtMs = Date.parse(toVietnamIso(values.eventDate, values.startTime));
  const endsAtMs = Date.parse(toVietnamIso(values.eventDate, values.endTime));
  const deadlineMs = Date.parse(
    toVietnamIso(values.responseDeadlineDate, values.responseDeadlineTime),
  );
  const programStartMs = Date.parse(program.startsAt);
  const programEndMs = Date.parse(program.endsAt);

  if (startsAtMs < programStartMs) {
    errors.startTime = 'events.invitations.errors.INVITATION_TIME_OUT_OF_RANGE';
  }
  if (endsAtMs > programEndMs) {
    errors.endTime = 'events.invitations.errors.INVITATION_TIME_OUT_OF_RANGE';
  }
  if (deadlineMs <= now.getTime()) {
    errors.responseDeadlineDate = 'events.invitations.errors.deadlineInPast';
  }
  return errors;
}
