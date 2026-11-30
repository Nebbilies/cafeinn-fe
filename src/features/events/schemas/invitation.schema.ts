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

export const emailDeliveryStatuses = ['SENT', 'FAILED'] as const;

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

export const invitationSchema = z.object({
  id: z.number().int().positive(),
  programId: z.number().int().positive(),
  artistId: z.number().int().positive(),
  startsAt: z.string(),
  endsAt: z.string(),
  content: z.string(),
  fee: z.number().int().min(0),
  responseDeadline: z.string(),
  status: z.enum(invitationStatuses),
  createdAt: z.string(),
  updatedAt: z.string(),
  artist: invitationArtistSummarySchema.optional(),
  emailDeliveryStatus: z.enum(emailDeliveryStatuses).nullable().optional(),
});

export type ArtistInvitation = z.infer<typeof invitationSchema>;

export const invitationListSchema = z
  .union([
    z.array(invitationSchema),
    z.object({
      items: z.array(invitationSchema),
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
      .positive('events.invitations.errors.artistRequired'),
    eventDate: calendarDateSchema,
    startTime: z.string().regex(localTimePattern, 'events.programs.errors.timeRequired'),
    endTime: z.string().regex(localTimePattern, 'events.programs.errors.timeRequired'),
    content: z
      .string()
      .trim()
      .min(1, 'events.invitations.errors.contentRequired')
      .max(2000, 'events.invitations.errors.contentTooLong'),
    fee: z
      .number()
      .int('events.invitations.errors.feeInvalid')
      .min(0, 'events.invitations.errors.feeInvalid')
      .max(4_294_967_295, 'events.invitations.errors.feeInvalid'),
    responseDeadlineDate: calendarDateSchema,
    responseDeadlineTime: z
      .string()
      .regex(localTimePattern, 'events.programs.errors.deadlineRequired'),
  })
  .superRefine((values, ctx) => {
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
    .max(500, 'events.invitations.errors.reasonTooLong'),
});

export type SupersedeInvitationValues = z.infer<typeof supersedeInvitationSchema>;

export function formatInvitationCode(id: number): string {
  return 'LM' + String(id).padStart(3, '0');
}

export function isValidInvitationToken(token: string): boolean {
  return INVITATION_TOKEN_PATTERN.test(token);
}

export function canResendOrSupersede(invitation: Pick<ArtistInvitation, 'status'>): boolean {
  return invitation.status === 'PENDING';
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
