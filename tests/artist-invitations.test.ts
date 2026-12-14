import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canResendOrSupersede,
  defaultInviteFormValues,
  formatInvitationCode,
  invitationListSchema,
  invitationPageSchema,
  invitationSchema,
  inviteComposeFormSchema,
  isValidInvitationToken,
  publicInvitationResponseSchema,
  supersedeInvitationSchema,
  toCreateInvitationPayload,
  validateInviteAgainstProgram,
} from '../src/features/events/schemas/invitation.schema.ts';

const sampleProgram = {
  startsAt: '2027-06-15T12:00:00.000Z', // 19:00 +07:00
  endsAt: '2027-06-15T15:00:00.000Z', // 22:00 +07:00
};

test('formatInvitationCode, isValidInvitationToken, and canResendOrSupersede behave as specified', () => {
  assert.equal(formatInvitationCode(1), 'LM001');
  assert.equal(formatInvitationCode(42), 'LM042');
  assert.equal(formatInvitationCode(1234), 'LM1234');

  assert.equal(isValidInvitationToken('a'.repeat(64)), true);
  assert.equal(isValidInvitationToken('0123456789abcdef'.repeat(4)), true);
  assert.equal(isValidInvitationToken('short'), false);
  assert.equal(isValidInvitationToken('g'.repeat(64)), false);

  assert.equal(canResendOrSupersede({ status: 'PENDING' }), true);
  assert.equal(canResendOrSupersede({ status: 'ACCEPTED' }), false);
  assert.equal(canResendOrSupersede({ status: 'DECLINED' }), false);
  assert.equal(canResendOrSupersede({ status: 'EXPIRED' }), false);
  assert.equal(canResendOrSupersede({ status: 'SUPERSEDED' }), false);
});

test('inviteComposeFormSchema and validateInviteAgainstProgram enforce timeframe, deadline, and fee rules', () => {
  const defaults = defaultInviteFormValues(sampleProgram);
  assert.equal(defaults.eventDate, '2027-06-15');
  assert.equal(defaults.startTime, '19:00');
  assert.equal(defaults.endTime, '22:00');

  const valid = inviteComposeFormSchema.safeParse({
    artistId: 3,
    eventDate: '2027-06-15',
    startTime: '19:30',
    endTime: '21:30',
    content: '  Acoustic 2 sets + soundcheck 18:30  ',
    fee: 1_200_000,
    responseDeadlineDate: '2027-06-14',
    responseDeadlineTime: '18:00',
  });
  assert.equal(valid.success, true);

  if (valid.success) {
    assert.deepEqual(
      validateInviteAgainstProgram(valid.data, sampleProgram, new Date('2027-06-01T00:00:00Z')),
      {},
    );
    assert.deepEqual(toCreateInvitationPayload(valid.data), {
      artistId: 3,
      startsAt: '2027-06-15T19:30:00+07:00',
      endsAt: '2027-06-15T21:30:00+07:00',
      content: 'Acoustic 2 sets + soundcheck 18:30',
      fee: 1_200_000,
      responseDeadline: '2027-06-14T18:00:00+07:00',
    });

    // Out-of-range time checks against parent program boundaries
    const endOutOfRange = validateInviteAgainstProgram(
      { ...valid.data, endTime: '22:30' },
      sampleProgram,
      new Date('2027-06-01T00:00:00Z'),
    );
    assert.equal(endOutOfRange.startTime, undefined);
    assert.equal(endOutOfRange.endTime, 'events.invitations.errors.INVITATION_TIME_OUT_OF_RANGE');

    const startOutOfRange = validateInviteAgainstProgram(
      { ...valid.data, startTime: '18:30' },
      sampleProgram,
      new Date('2027-06-01T00:00:00Z'),
    );
    assert.equal(startOutOfRange.startTime, 'events.invitations.errors.INVITATION_TIME_OUT_OF_RANGE');
    assert.equal(startOutOfRange.endTime, undefined);

    const bothOutOfRange = validateInviteAgainstProgram(
      { ...valid.data, startTime: '18:30', endTime: '22:30' },
      sampleProgram,
      new Date('2027-06-01T00:00:00Z'),
    );
    assert.equal(bothOutOfRange.startTime, 'events.invitations.errors.INVITATION_TIME_OUT_OF_RANGE');
    assert.equal(bothOutOfRange.endTime, 'events.invitations.errors.INVITATION_TIME_OUT_OF_RANGE');

    // Past deadline check
    const pastDeadline = validateInviteAgainstProgram(
      valid.data,
      sampleProgram,
      new Date('2027-06-15T00:00:00Z'),
    );
    assert.equal(pastDeadline.responseDeadlineDate, 'events.invitations.errors.deadlineInPast');
  }

  // Deadline after performance start is rejected by schema
  const deadlineAfterStart = inviteComposeFormSchema.safeParse({
    artistId: 3,
    eventDate: '2027-06-15',
    startTime: '19:30',
    endTime: '21:30',
    content: 'Acoustic set',
    fee: 0,
    responseDeadlineDate: '2027-06-15',
    responseDeadlineTime: '20:00',
  });
  assert.equal(deadlineAfterStart.success, false);

  // Impossible calendar date is rejected
  const impossibleDate = inviteComposeFormSchema.safeParse({
    artistId: 3,
    eventDate: '2027-02-30',
    startTime: '19:30',
    endTime: '21:30',
    content: 'Acoustic set',
    fee: 0,
    responseDeadlineDate: '2027-02-28',
    responseDeadlineTime: '18:00',
  });
  assert.equal(impossibleDate.success, false);
});

test('supersedeInvitationSchema, invitationListSchema, and publicInvitationResponseSchema match BL-047 contract', () => {
  assert.equal(supersedeInvitationSchema.safeParse({ reason: '   ' }).success, false);
  assert.equal(supersedeInvitationSchema.safeParse({ reason: 'Đổi khung giờ biểu diễn' }).success, true);

  const sampleInvitation = {
    id: 5,
    programId: 12,
    artistId: 2,
    startsAt: '2027-06-15T12:30:00.000Z',
    endsAt: '2027-06-15T14:30:00.000Z',
    content: 'Acoustic 2 sets',
    fee: 800000,
    responseDeadline: '2027-06-14T11:00:00.000Z',
    status: 'PENDING',
    createdAt: '2027-06-01T10:00:00.000Z',
    updatedAt: '2027-06-01T10:00:00.000Z',
    emailDeliveryStatus: 'SENT',
    artist: {
      id: 2,
      stageName: 'Ban nhạc Mộc',
      kind: 'BAND',
      email: 'moc@example.com',
      phone: '0901234567',
    },
  };

  assert.equal(invitationListSchema.parse([sampleInvitation]).length, 1);
  assert.equal(invitationListSchema.parse({ items: [sampleInvitation] }).length, 1);

  const publicResult = publicInvitationResponseSchema.parse({
    outcome: 'ACCEPTED',
    alreadyResponded: true,
    invitation: {
      id: 5,
      code: 'LM005',
      programName: 'Đêm nhạc Acoustic',
      artistName: 'Ban nhạc Mộc',
      startsAt: '2027-06-15T12:30:00.000Z',
      endsAt: '2027-06-15T14:30:00.000Z',
      fee: 800000,
      content: 'Acoustic 2 sets',
    },
  });
  assert.equal(publicResult.outcome, 'ACCEPTED');
  assert.equal(publicResult.alreadyResponded, true);
});

test('staff invitation detail and paginated list match the current backend contract', () => {
  const invitation = {
    id: 5,
    programId: 12,
    title: 'Đêm nhạc Acoustic',
    artistId: 2,
    artistName: 'Ban nhạc Mộc',
    startsAt: '2027-06-15T12:30:00.000Z',
    endsAt: '2027-06-15T14:30:00.000Z',
    content: 'Acoustic 2 sets',
    fee: 800_000,
    responseDeadline: '2027-06-14T11:00:00.000Z',
    status: 'PENDING',
    respondedAt: null,
    createdAt: '2027-06-01T10:00:00.000Z',
    updatedAt: '2027-06-01T10:00:00.000Z',
    delivery: {
      status: 'SENT',
      attempts: 1,
      lastAttemptAt: '2027-06-01T10:00:01.000Z',
    },
  };
  assert.deepEqual(invitationSchema.parse(invitation), invitation);

  const releasedInvitation = {
    ...invitation,
    id: 6,
    status: 'ACCEPTED',
    respondedAt: '2027-06-02T10:00:00.000Z',
    commitmentReleasedAt: '2027-06-03T10:00:00.000Z',
    updatedAt: '2027-06-03T10:00:00.000Z',
  };
  const page = {
    items: [invitation, releasedInvitation],
    pagination: { page: 1, pageSize: 10, totalItems: 2, totalPages: 1 },
  };
  assert.deepEqual(invitationPageSchema.parse(page), page);
});
