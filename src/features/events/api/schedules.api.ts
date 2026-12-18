import { ApiError } from '@/shared/api/api-error';
import { imageErrorKey } from '@/shared/api/image-errors';
import { requestJson } from '@/shared/api/http-client';
import { publicEnvironment } from '@/shared/config/env';
import { staffRequest } from '@/features/auth/api/auth.api';
import { programCoverPayload } from './programs.api';
import {
  checklistSchema, lifecycleSchema, notificationPageSchema, notificationSchema, publicScheduleSchema,
  releaseSchema, schedulePageSchema, scheduleVersionSchema, transitionSchema,
  type ScheduleNotification, type ScheduleVersion,
} from '../schemas/schedule.schema';
import { draftPayload, type ScheduleDraft } from '../schemas/schedule-draft';

export function scheduleErrorKey(error: unknown) {
  if (!(error instanceof ApiError)) return 'auth.errors.generic';
  if (error.code === 'ORIGIN_REJECTED') return 'events.programs.errors.ORIGIN_REJECTED';
  if (error.status === 401 || error.status === 403) return 'auth.errors.' + error.code;
  return imageErrorKey(error) ?? 'events.schedules.errors.' + error.code;
}

const program = (id: number) => '/programs/' + id;
const versions = (id: number) => program(id) + '/schedule-versions';
const version = (id: number, versionId: number) => versions(id) + '/' + versionId;
const paging = (page: number) => '?page=' + page + '&pageSize=10';

function verify(matches: boolean) {
  if (!matches) throw new Error('Unexpected schedule response');
}

export async function listProgramSchedules(id: number, page: number, signal: AbortSignal) {
  const result = schedulePageSchema.parse(await staffRequest(versions(id) + paging(page), 'GET', undefined, signal));
  verify(result.pagination.page === page);
  return result;
}

export async function getSchedule(id: number, versionId: number, signal: AbortSignal) {
  const detail = scheduleVersionSchema.parse(await staffRequest(version(id, versionId), 'GET', undefined, signal));
  verify(detail.id === versionId);
  return detail;
}

export async function getChecklist(id: number, versionId: number, signal: AbortSignal) {
  const result = checklistSchema.parse(await staffRequest(version(id, versionId) + '/checklist', 'GET', undefined, signal));
  verify(result.versionId === versionId);
  return result;
}

export async function getPublicSchedule(id: number, signal: AbortSignal) {
  const path = publicEnvironment.apiBaseUrl + '/public' + program(id) + '/schedule';
  try {
    const result = publicScheduleSchema.parse(await requestJson(path, { credentials: 'omit', cache: 'no-store', signal }));
    verify(result.programId === id);
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'PUBLIC_PROGRAM_NOT_FOUND') return null;
    throw error;
  }
}

export async function listNotices(id: number, page: number, signal: AbortSignal) {
  const result = notificationPageSchema.parse(
    await staffRequest(program(id) + '/notifications' + paging(page), 'GET', undefined, signal),
  );
  verify(result.pagination.page === page);
  return result;
}

export async function retryNotice(id: number, notice: ScheduleNotification) {
  const body = notice.status === 'UNCERTAIN' ? { confirmUncertainAttempt: notice.attempts } : {};
  const result = notificationSchema.parse(
    await staffRequest(program(id) + '/notifications/' + notice.id + '/retry', 'POST', body),
  );
  verify(result.id === notice.id);
  return result;
}

export type ScheduleAction =
  | { action: 'create'; programRevision: number; base?: { baseVersionId: number; reason: string } }
  | { action: 'save'; draft: ScheduleDraft }
  | { action: 'finalize' | 'publish'; programRevision: number; versionId: number }
  | { action: 'cancel' | 'disrupt'; programRevision: number; reason: string }
  | { action: 'release'; programRevision: number; invitationId: number; reason: string };

export type ScheduleResult = { detail?: ScheduleVersion; revision: number; queued?: number };

export async function changeSchedule(id: number, input: ScheduleAction, ownerAccountId: number): Promise<ScheduleResult> {
  if (input.action === 'save') {
    const { draft } = input;
    const path = version(id, draft.base.id) + '/draft';
    const body = programCoverPayload({ ...draftPayload(draft), ownerAccountId }, draft.image);
    const detail = scheduleVersionSchema.parse(await staffRequest(path, 'PUT', body));
    verify(detail.id === draft.base.id && detail.status === 'DRAFT' && detail.programRevision > draft.base.programRevision);
    return { detail, revision: detail.programRevision };
  }
  const { programRevision } = input;
  switch (input.action) {
    case 'create': {
      const detail = scheduleVersionSchema.parse(
        await staffRequest(versions(id), 'POST', { programRevision, ...input.base }),
      );
      verify(detail.status === 'DRAFT' && detail.programRevision > programRevision);
      return { detail, revision: detail.programRevision };
    }
    case 'finalize':
    case 'publish': {
      const path = version(id, input.versionId) + '/' + input.action;
      const result = transitionSchema.parse(await staffRequest(path, 'POST', { programRevision }));
      const detail = result.version;
      verify(detail.id === input.versionId && detail.programRevision > programRevision &&
        detail.status === (input.action === 'publish' ? 'PUBLISHED' : 'FINALIZED'));
      return { detail, revision: detail.programRevision, queued: result.delivery.queued };
    }
    case 'release': {
      const { reason, invitationId } = input;
      const result = releaseSchema.parse(await staffRequest(program(id) + '/schedule-commitment-releases',
        'POST', { programRevision, reason, invitationId }));
      verify(result.invitationId === invitationId && result.programRevision > programRevision);
      return { revision: result.programRevision, queued: result.delivery.queued };
    }
    case 'disrupt':
    case 'cancel': {
      const path = program(id) + (input.action === 'cancel' ? '/cancel' : '/schedule-disruptions');
      const result = lifecycleSchema.parse(await staffRequest(path, 'POST', { programRevision, reason: input.reason }));
      verify(result.programRevision > programRevision &&
        result.publicationState === (input.action === 'cancel' ? 'CANCELLED' : 'UPDATING'));
      return { revision: result.programRevision, queued: result.delivery.queued };
    }
  }
}
