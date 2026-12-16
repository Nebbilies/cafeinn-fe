import { programDateAndTime, toVietnamIso, type Program } from './program.schema.ts';
import {
  attachAssignmentFormSchema, doesInvitationMatchSlotTime, scheduleVersionSchema, snapshotSchema,
  type ScheduleSlot, type ScheduleSnapshot, type ScheduleVersion,
} from './schedule.schema.ts';

export type DraftSlot = Omit<ScheduleSlot, 'id'> & { id?: number; rowKey: string };
export type ScheduleDraft = {
  base: ScheduleVersion;
  slots: DraftSlot[];
  snapshot: ScheduleSnapshot | null;
  image?: File | null;
};

export function startDraft(detail: ScheduleVersion): ScheduleDraft {
  const base = scheduleVersionSchema.parse(detail);
  if (base.status !== 'DRAFT') throw new Error('Read-only schedule');
  return { base, snapshot: base.snapshot, slots: draftSlots(base) };
}

export function draftSlots(detail: ScheduleVersion): DraftSlot[] {
  return detail.slots.map(slot => ({ ...slot, rowKey: String(slot.id) }));
}

// Explicit replacement keeps the staff's entire retained intent. Slot IDs only
// belong to their original version and must still exist in the fresh copy.
export function replaceFromRecovery(draft: ScheduleDraft, current: ScheduleVersion): ScheduleDraft {
  const ids = new Set(current.slots.map(slot => slot.id));
  return {
    ...draft, base: current,
    slots: draft.slots.map(slot => {
      if (current.id === draft.base.id && slot.id !== undefined && ids.has(slot.id)) return slot;
      return { ...slot, id: undefined };
    }),
  };
}

export function programForSnapshot(program: Program, snapshot: ScheduleSnapshot | null): Program {
  if (!snapshot) return program;
  const fields = snapshot.program;
  return {
    ...program, ...fields,
    coverImageUrl: fields.coverImageUrl ?? null,
    specialEvent: fields.specialEvent
      ? { ...fields.specialEvent, holdUntil: program.specialEvent?.holdUntil ?? fields.endsAt }
      : null,
  };
}

export function bookingTermsChange(program: Program, snapshot: ScheduleSnapshot | null) {
  if (!snapshot || program.status !== 'PUBLISHED' || program.kind !== 'SPECIAL') return false;
  const next = snapshot.program;
  const before = program.specialEvent;
  const after = next.specialEvent;
  return !before || !after || program.areaId !== next.areaId || !doesInvitationMatchSlotTime(program, next) ||
    before.capacityLimit !== after.capacityLimit || before.surchargePerPerson !== after.surchargePerPerson ||
    before.holdMinutes !== after.holdMinutes ||
    Date.parse(before.registrationDeadline) !== Date.parse(after.registrationDeadline) ||
    Date.parse(before.cancellationDeadline) !== Date.parse(after.cancellationDeadline);
}

export function allowsArtists(slot: Pick<ScheduleSlot, 'kind'>) {
  return slot.kind === 'PERFORMANCE' || slot.kind === 'SOUNDCHECK';
}

// Draft gaps, empty schedules and unconfirmed responses are BM14 concerns.
export function draftIssue({ snapshot, slots, base }: ScheduleDraft): string | null {
  if (!snapshot) return 'SCHEDULE_SNAPSHOT_MISSING';
  const program = snapshot.program;
  if (!program.description.trim()) return 'PROGRAM_DESCRIPTION_REQUIRED';
  if (slots.length > 100 || slots.reduce((sum, slot) => sum + slot.assignments.length, 0) > 100) return 'LIMIT';
  const ids = new Set(base.slots.map(slot => slot.id));
  const cutoff = snapshot.musicCutoff
    ? Date.parse(toVietnamIso(programDateAndTime(program.startsAt).date, snapshot.musicCutoff))
    : null;
  const stages = new Map<string, number>();
  const artists = new Map<number, number>();
  for (const slot of [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    if (slot.id !== undefined && !ids.delete(slot.id)) return 'INVALID_SCHEDULE_SLOT';
    const start = Date.parse(slot.startsAt);
    const end = Date.parse(slot.endsAt);
    if (!(start < end && start >= Date.parse(program.startsAt) && end <= Date.parse(program.endsAt))) {
      return 'SLOT_OUTSIDE_PROGRAM';
    }
    if (cutoff !== null && allowsArtists(slot) && end > cutoff) return 'MUSIC_CUTOFF_EXCEEDED';
    const stage = slot.stage.trim().toLowerCase();
    if ((stages.get(stage) ?? 0) > start) return 'STAGE_TIME_CONFLICT';
    stages.set(stage, end);
    if (slot.assignments.length > 20) return 'LIMIT';
    if (!allowsArtists(slot) && slot.assignments.length) return 'ASSIGNMENT_SLOT_KIND';
    for (const row of slot.assignments) {
      if (!row.invitationId) return 'INVITATION_MISMATCH';
      if ((artists.get(row.artistId) ?? 0) > start) return 'ARTIST_TIME_CONFLICT';
      artists.set(row.artistId, end);
    }
  }
  return null;
}

export function draftPayload(draft: ScheduleDraft) {
  const issue = draftIssue(draft);
  if (issue) throw new Error(issue);
  const snapshot = snapshotSchema.parse(draft.snapshot);
  if (draft.image) delete snapshot.program.coverImageUrl;
  return {
    programRevision: draft.base.programRevision,
    snapshot,
    slots: draft.slots.map(({ id, kind, stage, startsAt, endsAt, content, assignments }) => ({
      ...(id === undefined ? {} : { id }), kind, stage, startsAt, endsAt, content: content?.trim() || null,
      assignments: assignments.map(row => attachAssignmentFormSchema.parse(row)),
    })),
  };
}
