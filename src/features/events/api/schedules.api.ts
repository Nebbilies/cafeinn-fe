import { ApiError } from '@/shared/api/api-error';
import { errorKey, staffRequest } from '@/features/auth/api/auth.api';
import { programSchema, type Program } from '../schemas/program.schema';
import {
  artistAssignmentSchema,
  publishChecklistSchema,
  scheduleSlotSchema,
  scheduleVersionListSchema,
  scheduleVersionSchema,
  type ArtistAssignment,
  type PublishChecklist,
  type ScheduleSlot,
  type ScheduleVersion,
} from '../schemas/schedule.schema';

const scheduleDomainErrorCodes = new Set([
  'PROGRAM_NOT_FOUND',
  'SCHEDULE_VERSION_NOT_FOUND',
  'SCHEDULE_REASON_REQUIRED',
  'SCHEDULE_VERSION_LOCKED',
  'SLOT_STAGE_CONFLICT',
  'SLOT_MUSIC_CUTOFF_EXCEEDED',
  'ARTIST_TIME_CONFLICT',
  'ASSIGNMENT_MANUAL_CONFIRM_FORBIDDEN',
  'SCHEDULE_NOT_LATEST',
  'SCHEDULE_HAS_GAPS',
  'ARTIST_NOT_CONFIRMED',
  'SCHEDULE_NOT_FINALIZED',
  'PUBLISH_CHECKLIST_FAILED',
  'PROGRAM_ALREADY_CANCELLED',
]);

export function scheduleErrorKey(error: unknown): string {
  if (error instanceof ApiError && error.code && scheduleDomainErrorCodes.has(error.code)) {
    return 'events.schedules.errors.' + error.code;
  }
  return errorKey(error);
}

export async function listProgramSchedules(
  programId: number,
  signal: AbortSignal,
): Promise<ScheduleVersion[]> {
  return scheduleVersionListSchema.parse(
    await staffRequest(`/programs/${programId}/schedules`, 'GET', undefined, signal),
  );
}

export async function createScheduleVersion(
  programId: number,
  body: { reason?: string; cloneFromVersionId?: number },
): Promise<ScheduleVersion> {
  return scheduleVersionSchema.parse(
    await staffRequest(`/programs/${programId}/schedules`, 'POST', body),
  );
}

export async function createScheduleSlot(
  versionId: number,
  body: unknown,
): Promise<ScheduleSlot> {
  return scheduleSlotSchema.parse(await staffRequest(`/schedules/${versionId}/slots`, 'POST', body));
}

export async function updateScheduleSlot(
  versionId: number,
  slotId: number,
  body: unknown,
): Promise<ScheduleSlot> {
  return scheduleSlotSchema.parse(
    await staffRequest(`/schedules/${versionId}/slots/${slotId}`, 'PATCH', body),
  );
}

export async function deleteScheduleSlot(versionId: number, slotId: number): Promise<void> {
  await staffRequest(`/schedules/${versionId}/slots/${slotId}`, 'DELETE');
}

export async function attachSlotAssignment(
  versionId: number,
  slotId: number,
  body: { artistId: number; invitationId?: number | null },
): Promise<ArtistAssignment> {
  return artistAssignmentSchema.parse(
    await staffRequest(`/schedules/${versionId}/slots/${slotId}/assignments`, 'POST', body),
  );
}

export async function removeSlotAssignment(
  versionId: number,
  slotId: number,
  artistId: number,
): Promise<void> {
  await staffRequest(`/schedules/${versionId}/slots/${slotId}/assignments`, 'DELETE', {
    artistId,
  });
}

export async function finalizeScheduleVersion(versionId: number): Promise<ScheduleVersion> {
  return scheduleVersionSchema.parse(
    await staffRequest(`/schedules/${versionId}/finalize`, 'POST'),
  );
}

export async function getPublishChecklist(
  versionId: number,
  signal: AbortSignal,
): Promise<PublishChecklist> {
  return publishChecklistSchema.parse(
    await staffRequest(`/schedules/${versionId}/publish-checklist`, 'GET', undefined, signal),
  );
}

export async function publishProgram(
  programId: number,
  scheduleVersionId: number,
): Promise<Program> {
  return programSchema.parse(
    await staffRequest(`/programs/${programId}/publish`, 'POST', { scheduleVersionId }),
  );
}

export async function cancelProgram(programId: number, reason: string): Promise<Program> {
  return programSchema.parse(
    await staffRequest(`/programs/${programId}/cancel`, 'POST', { reason }),
  );
}
