import assert from 'node:assert/strict';
import test from 'node:test';
import { draftIssue, replaceFromRecovery, startDraft, type DraftSlot, type ScheduleDraft } from '../src/features/events/schemas/schedule-draft.ts';
import type { ScheduleVersion } from '../src/features/events/schemas/schedule.schema.ts';
import {
  cancelProgramFormSchema,
  canPublishChecklist,
  createVersionReasonSchema,
  defaultSlotFormValues,
  detectScheduleGaps,
  doesInvitationMatchSlotTime,
  isLatestDraft,
  isVersionEditable,
  publishChecklistSchema,
  scheduleSlotFormSchema,
  scheduleVersionListSchema,
  scheduleVersionSchema,
  toSlotPayload,
  validateSlotAgainstProgram,
} from '../src/features/events/schemas/schedule.schema.ts';

const sampleProgram = {
  startsAt: '2027-07-10T11:30:00.000Z', // 18:30 +07:00
  endsAt: '2027-07-10T15:00:00.000Z', // 22:00 +07:00
};

test('recovery retains edits and cover while using only slot IDs from the current version', () => {
  const image = new File(['cover'], 'cover.png', { type: 'image/png' });
  const draft = {
    base: { id: 1 }, image, snapshot: { program: { name: 'Retained' } },
    slots: [{ id: 10, rowKey: '10' }, { id: 11, rowKey: '11' }, { rowKey: 'new' }],
  } as unknown as ScheduleDraft;
  const current = { id: 1, programRevision: 8, slots: [{ id: 10 }, { id: 12 }] } as ScheduleVersion;
  const replacement = replaceFromRecovery(draft, current);
  assert.equal(replacement.base, current);
  assert.equal(replacement.image, image);
  assert.equal(replacement.snapshot, draft.snapshot);
  assert.deepEqual(replacement.slots.map(slot => slot.id), [10, undefined, undefined]);
  const otherVersion = replaceFromRecovery(draft, { ...current, id: 2 });
  assert.deepEqual(otherVersion.slots.map(slot => slot.id), [undefined, undefined, undefined]);
  assert.deepEqual(draft.slots.map(slot => slot.id), [10, 11, undefined]);
});

test('isVersionEditable and isLatestDraft enforce QD17 latest-draft and cancelled-program guards', () => {
  const versions = [
    { version: 1, status: 'DRAFT' as const },
    { version: 2, status: 'DRAFT' as const },
  ];
  assert.equal(isVersionEditable(versions[0], versions, 'DRAFT'), false);
  assert.equal(isVersionEditable(versions[1], versions, 'DRAFT'), true);
  assert.equal(isVersionEditable(versions[1], versions, 'CANCELLED'), false);
  assert.equal(isVersionEditable({ version: 2, status: 'FINALIZED' }, versions, 'DRAFT'), false);
  assert.equal(isLatestDraft(versions[0], versions), false);
  assert.equal(isLatestDraft(versions[1], versions), true);
});

test('doesInvitationMatchSlotTime requires exact slot time-window match across timezone formats', () => {
  const slot1900 = {
    startsAt: '2027-07-10T12:00:00.000Z', // 19:00 +07:00
    endsAt: '2027-07-10T13:00:00.000Z', // 20:00 +07:00
  };
  const slot2015 = {
    startsAt: '2027-07-10T13:15:00.000Z', // 20:15 +07:00
    endsAt: '2027-07-10T14:00:00.000Z', // 21:00 +07:00
  };
  const invite1900 = {
    startsAt: '2027-07-10T19:00:00+07:00',
    endsAt: '2027-07-10T20:00:00+07:00',
  };

  assert.equal(doesInvitationMatchSlotTime(invite1900, slot1900), true);
  assert.equal(doesInvitationMatchSlotTime(invite1900, slot2015), false);
  assert.equal(
    doesInvitationMatchSlotTime({ startsAt: 'invalid', endsAt: slot1900.endsAt }, slot1900),
    false,
  );
});

test('detectScheduleGaps flags unhandled gaps and accepts adjacent or overlapping slots', () => {
  const adjacent = [
    { startsAt: '2027-07-10T11:30:00.000Z', endsAt: '2027-07-10T12:30:00.000Z' },
    { startsAt: '2027-07-10T12:30:00.000Z', endsAt: '2027-07-10T14:30:00.000Z' },
  ];
  assert.deepEqual(detectScheduleGaps(adjacent), []);

  const withGap = [
    { startsAt: '2027-07-10T13:00:00.000Z', endsAt: '2027-07-10T14:30:00.000Z' },
    { startsAt: '2027-07-10T11:30:00.000Z', endsAt: '2027-07-10T12:15:00.000Z' },
  ];
  assert.deepEqual(detectScheduleGaps(withGap), [
    { startsAt: '2027-07-10T12:15:00.000Z', endsAt: '2027-07-10T13:00:00.000Z' },
  ]);
  const bounds = { startsAt: '2027-07-10T19:00:00Z', endsAt: '2027-07-10T20:00:00Z' };
  assert.deepEqual(detectScheduleGaps([
    { startsAt: '2027-07-10T19:10:00Z', endsAt: '2027-07-10T19:20:00Z' },
    { startsAt: '2027-07-10T21:00:00Z', endsAt: '2027-07-10T22:00:00Z' },
  ], bounds), [
    { startsAt: bounds.startsAt, endsAt: '2027-07-10T19:10:00Z' },
    { stage: '', startsAt: '2027-07-10T19:20:00Z', endsAt: bounds.endsAt },
  ]);
});

test('scheduleSlotFormSchema and validateSlotAgainstProgram validate boundaries independently', () => {
  const defaults = defaultSlotFormValues(sampleProgram);
  assert.equal(defaults.eventDate, '2027-07-10');
  assert.equal(defaults.startTime, '18:30');
  assert.equal(defaults.endTime, '22:00');

  const valid = scheduleSlotFormSchema.safeParse({
    eventDate: '2027-07-10',
    startTime: '19:00',
    endTime: '21:00',
    kind: 'PERFORMANCE',
    stage: '  Sân khấu chính  ',
  });
  assert.equal(valid.success, true);

  if (valid.success) {
    assert.deepEqual(toSlotPayload(valid.data), {
      startsAt: '2027-07-10T19:00:00+07:00',
      endsAt: '2027-07-10T21:00:00+07:00',
      kind: 'PERFORMANCE',
      stage: 'Sân khấu chính',
    });
    assert.deepEqual(validateSlotAgainstProgram(valid.data, sampleProgram), {});

    const startOut = validateSlotAgainstProgram(
      { ...valid.data, startTime: '18:00' },
      sampleProgram,
    );
    assert.equal(startOut.startTime, 'events.schedules.errors.slotOutOfRange');
    assert.equal(startOut.endTime, undefined);

    const endOut = validateSlotAgainstProgram(
      { ...valid.data, endTime: '22:30' },
      sampleProgram,
    );
    assert.equal(endOut.startTime, undefined);
    assert.equal(endOut.endTime, 'events.schedules.errors.slotOutOfRange');

    const bothOut = validateSlotAgainstProgram(
      { ...valid.data, startTime: '18:00', endTime: '22:30' },
      sampleProgram,
    );
    assert.equal(bothOut.startTime, 'events.schedules.errors.slotOutOfRange');
    assert.equal(bothOut.endTime, 'events.schedules.errors.slotOutOfRange');
  }

  assert.equal(
    scheduleSlotFormSchema.safeParse({
      eventDate: '2027-02-30',
      startTime: '19:00',
      endTime: '21:00',
      kind: 'SOUNDCHECK',
      stage: 'Main',
    }).success,
    false,
  );
});

test('canPublishChecklist allows NOT_APPLICABLE items and blocks on FAIL or empty items', () => {
  const artistFreeChecklist = publishChecklistSchema.parse({
    scheduleVersionId: 2,
    canPublish: true,
    items: [
      { key: 'artistsConfirmed', status: 'NOT_APPLICABLE' },
      { key: 'noCrossProgramConflicts', status: 'NOT_APPLICABLE' },
      { key: 'soundcheckValid', status: 'NOT_APPLICABLE' },
      { key: 'noGaps', status: 'PASS' },
      { key: 'publicInfoComplete', status: 'PASS' },
    ],
  });
  assert.equal(canPublishChecklist(artistFreeChecklist), true);

  const failedChecklist = publishChecklistSchema.parse({
    scheduleVersionId: 2,
    items: [
      { key: 'artistsConfirmed', status: 'FAIL', message: '1 nghệ sĩ chưa xác nhận' },
      { key: 'noGaps', status: 'PASS' },
    ],
  });
  assert.equal(canPublishChecklist(failedChecklist), false);

  assert.equal(canPublishChecklist(publishChecklistSchema.parse({ items: [] })), false);
  assert.equal(
    canPublishChecklist(publishChecklistSchema.parse({ canPublish: true, items: [] })),
    false,
  );
});

test('reason schemas and scheduleVersionListSchema match BL-049 contract', () => {
  assert.equal(createVersionReasonSchema.safeParse({ reason: '   ' }).success, false);
  assert.equal(createVersionReasonSchema.safeParse({ reason: 'Đổi giờ soundcheck' }).success, true);
  assert.equal(cancelProgramFormSchema.safeParse({ reason: '' }).success, false);
  assert.equal(cancelProgramFormSchema.safeParse({ reason: 'Sự cố âm thanh' }).success, true);

  const sampleVersion = {
    id: 10,
    programId: 1,
    version: 1,
    reason: null,
    status: 'DRAFT',
    scheduleSlots: [
      {
        id: 100,
        scheduleVersionId: 10,
        startsAt: '2027-07-10T11:30:00.000Z',
        endsAt: '2027-07-10T12:30:00.000Z',
        kind: 'SOUNDCHECK',
        stage: 'Main',
        artistAssignments: [
          {
            scheduleSlotId: 100,
            artistId: 2,
            invitationId: 5,
            status: 'PARTICIPATING',
            artist: { id: 2, stageName: 'Ban nhạc Mộc' },
          },
        ],
      },
    ],
  };

  assert.equal(scheduleVersionListSchema.parse([sampleVersion]).length, 1);
  assert.equal(scheduleVersionListSchema.parse({ items: [sampleVersion] }).length, 1);
});

test('draft validation identifies both overlapping slots on the same stage', () => {
  const draft = startDraft(scheduleVersionSchema.parse({
    id: 1, version: 1, programRevision: 1, reason: null, status: 'DRAFT',
    createdAt: sampleProgram.startsAt, updatedAt: sampleProgram.startsAt,
    snapshot: { program: { ...sampleProgram, name: 'Acoustic', description: 'Music', areaId: 1, kind: 'RECURRING' }, musicCutoff: null },
    slots: [], finalized: null, published: null,
  }));
  const first: DraftSlot = {
    ...sampleProgram, kind: 'BREAK', stage: 'Main Stage', content: 'First', assignments: [],
    rowKey: 'first', endsAt: '2027-07-10T13:00:00.000Z',
  };
  const second: DraftSlot = {
    ...first, stage: ' main stage ', content: 'Second', rowKey: 'second',
    startsAt: '2027-07-10T12:45:00.000Z', endsAt: '2027-07-10T14:00:00.000Z',
  };

  assert.deepEqual(draftIssue({ ...draft, slots: [second, first] }), {
    code: 'STAGE_TIME_CONFLICT', conflictingSlots: [first, second],
  });
  assert.equal(draftIssue({ ...draft, slots: [first, { ...second, startsAt: first.endsAt }] }), null);
});
