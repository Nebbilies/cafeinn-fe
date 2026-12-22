import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { resetFixtureBackend } = await import('../src/features/room-bookings/api/fixture-backend.ts');
const api = await import('../src/features/study-rooms/api/study-rooms.api.ts');
const { studyRoomKeys, studyRoomErrorKey } = await import('../src/features/study-rooms/api/study-rooms.queries.ts');
const { emptyStudyRoomCriteria } = await import('../src/features/study-rooms/study-room-list.ts');
const { studyRoomPageSchema, studyRoomSchema } = await import('../src/features/study-rooms/schemas/study-room.schema.ts');
const { ApiError } = await import('../src/shared/api/api-error.ts');

const sample = {
  id: 1, code: 'P01', name: 'Phòng Mộc', capacity: 6, hourlyRate: 80_000, minimumDurationMinutes: 60, amenities: null,
  status: 'ACTIVE', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
};

test.beforeEach(() => resetFixtureBackend(() => new Date('2026-12-05T01:00:00.000Z')));

test('the room schema accepts the backend sample and rejects drift', () => {
  assert.doesNotThrow(() => studyRoomSchema.parse(sample));
  assert.doesNotThrow(() => studyRoomSchema.parse({ ...sample, amenities: 'Wi-Fi' }));
  for (const drift of [{ minimumDurationMinutes: undefined }, { amenities: undefined }, { status: 'DELETED' }, { createdAt: 'yesterday' }, { code: 1 }]) {
    assert.equal(studyRoomSchema.safeParse({ ...sample, ...drift }).success, false, JSON.stringify(drift));
  }
  const pagination = { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 };
  assert.doesNotThrow(() => studyRoomPageSchema.parse({ items: [sample], pagination }));
  assert.equal(studyRoomPageSchema.safeParse({ items: [sample], pagination: { ...pagination, pageSize: 51 } }).success, false);
  assert.equal(studyRoomPageSchema.safeParse({ rooms: [sample], pagination }).success, false);
});

test('read functions parse their answer and honor an AbortSignal', async () => {
  const page = await api.listStudyRooms({ ...emptyStudyRoomCriteria, search: 'mộc' });
  assert.deepEqual(page.items.map((room) => room.code), ['P01', 'P07', 'P13', 'P19']);
  assert.equal((await api.getStudyRoom(1)).name, 'Phòng Mộc');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(api.listStudyRooms(emptyStudyRoomCriteria, controller.signal), { name: 'AbortError' });
  await assert.rejects(api.getStudyRoom(1, controller.signal), { name: 'AbortError' });
});

test('write functions send the backend body and refuse a request that is already aborted', async () => {
  const created = await api.createStudyRoom({ code: 'p30', name: 'Phòng Tre', capacity: 5, hourlyRate: 70_000, minimumDurationMinutes: 45, amenities: '' });
  assert.deepEqual([created.code, created.amenities], ['P30', null]); // empty text goes as null
  assert.equal((await api.updateStudyRoom(created.id, { name: 'Phòng Trúc Mới' })).name, 'Phòng Trúc Mới');
  await assert.rejects(api.updateStudyRoom(created.id, {}), (error: unknown) => error instanceof ApiError && error.code === 'INVALID_INPUT');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(api.deleteStudyRoom(created.id, controller.signal), { name: 'AbortError' });
  await api.deleteStudyRoom(created.id);
  await assert.rejects(api.getStudyRoom(created.id), (error: unknown) => error instanceof ApiError && error.code === 'ROOM_NOT_FOUND');
});

test('list keys are private and carry every criterion', () => {
  const criteria = { ...emptyStudyRoomCriteria, page: 2, pageSize: 25, search: 'mộc', status: 'ACTIVE' as const, capacity: 6, sort: 'hourlyRate.desc' as const };
  assert.deepEqual(studyRoomKeys.list(criteria), ['private', 'study-rooms', 'list', criteria]);
  assert.deepEqual(studyRoomKeys.all, ['private', 'study-rooms']);
  assert.notDeepEqual(studyRoomKeys.list(criteria), studyRoomKeys.list({ ...criteria, page: 3 }));
  assert.notDeepEqual(studyRoomKeys.list(criteria), studyRoomKeys.list({ ...criteria, sort: 'code.asc' }));
});

test('backend error codes map to study-room texts; anything else is generic', () => {
  for (const code of ['ROOM_CODE_EXISTS', 'ROOM_NOT_FOUND', 'ROOM_IN_USE', 'ROOM_HAS_FUTURE_BOOKING', 'ROOM_HAS_OUTSTANDING_CHARGE', 'ROOM_HAS_RENTAL_HISTORY', 'INVALID_INPUT', 'FORBIDDEN', 'RATE_LIMITED']) {
    assert.equal(studyRoomErrorKey(new ApiError(409, code)), `studyRooms.apiErrors.${code}`);
  }
  assert.equal(studyRoomErrorKey(new ApiError(500, 'SOMETHING_ELSE')), 'studyRooms.apiErrors.generic');
  assert.equal(studyRoomErrorKey(new Error('boom')), 'studyRooms.apiErrors.generic');
});

test('maintenance functions parse the backend shapes and honor an AbortSignal', async () => {
  const impact = await api.getMaintenanceImpact(1);
  assert.equal(impact.room.code, 'P01');
  assert.ok(Array.isArray(impact.bookings) && Array.isArray(impact.rentals));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(api.getMaintenanceImpact(1, controller.signal), { name: 'AbortError' });
  await assert.rejects(api.enterMaintenance(1, { resolutions: [] }, controller.signal), { name: 'AbortError' });
  await assert.rejects(api.exitMaintenance(3, controller.signal), { name: 'AbortError' });
  assert.deepEqual(await api.enterMaintenance(20, { resolutions: [] }), { manualContacts: [] }); // P20 has no held booking
  assert.equal((await api.getStudyRoom(20)).status, 'MAINTENANCE');
  assert.equal(await api.exitMaintenance(20), undefined); // 204 has no body
  assert.equal((await api.getStudyRoom(20)).status, 'ACTIVE');
});

test('maintenance schemas reject drift in the impact and the answer', async () => {
  const { maintenanceImpactSchema, enterMaintenanceResultSchema, enterMaintenanceBodySchema } = await import('../src/features/study-rooms/schemas/study-room.schema.ts');
  const room = { id: 1, code: 'P01', name: 'Phòng Mộc', status: 'ACTIVE' };
  const booking = { id: 4, contactName: 'An', guestCount: 2, manualContactPhone: null, expectedCheckinAt: '2026-12-05T07:00:00.000Z', expectedCheckoutAt: '2026-12-05T09:00:00.000Z' };
  assert.doesNotThrow(() => maintenanceImpactSchema.parse({ room, bookings: [booking], rentals: [] }));
  assert.equal(maintenanceImpactSchema.safeParse({ room, bookings: [{ ...booking, manualContactPhone: undefined }], rentals: [] }).success, false);
  assert.equal(maintenanceImpactSchema.safeParse({ room, bookings: [] }).success, false);
  assert.doesNotThrow(() => enterMaintenanceResultSchema.parse({ manualContacts: [{ bookingId: 4, contactName: 'An', phone: '090', action: 'TRANSFER', targetRoomId: 2 }] }));
  assert.equal(enterMaintenanceResultSchema.safeParse({ manualContacts: [{ bookingId: 4, contactName: 'An', phone: '090', action: 'TRANSFER' }] }).success, false);
  assert.equal(enterMaintenanceBodySchema.safeParse({ resolutions: [{ bookingId: 1, action: 'CANCEL', reason: 'x' }, { bookingId: 1, action: 'CANCEL', reason: 'y' }] }).success, false);
  assert.equal(enterMaintenanceBodySchema.safeParse({ resolutions: [{ bookingId: 1, action: 'CANCEL' }] }).success, false);
});

test('the impact key is private, per room, and any booking write can invalidate it', async () => {
  const { studyRoomKeys, isMaintenanceImpactKey } = await import('../src/features/study-rooms/api/study-room-keys.ts');
  assert.deepEqual(studyRoomKeys.impact(3), ['private', 'study-rooms', 3, 'maintenance-impact']);
  assert.equal(isMaintenanceImpactKey(studyRoomKeys.impact(3)), true);
  assert.equal(isMaintenanceImpactKey(studyRoomKeys.list({ page: 1, pageSize: 10, search: '', status: null, capacity: null, sort: 'code.asc' })), false);
  assert.equal(isMaintenanceImpactKey(['public', 'study-rooms', 3, 'maintenance-impact']), false);
  assert.deepEqual(studyRoomKeys.all, ['private', 'study-rooms']);
});

test('maintenance error codes map to study-room texts', () => {
  for (const code of ['ROOM_ALREADY_IN_MAINTENANCE', 'ROOM_NOT_IN_MAINTENANCE', 'ROOM_MAINTENANCE_PLAN_CHANGED', 'BOOKING_NOT_RESOLVABLE', 'ROOM_CAPACITY_EXCEEDED', 'BOOKING_SLOT_TAKEN', 'ROOM_UNAVAILABLE', 'BOOKING_POLICY_INVALID']) {
    assert.equal(studyRoomErrorKey(new ApiError(409, code)), `studyRooms.apiErrors.${code}`, code);
  }
});

test('a misconfigured room policy has its own text in both languages (M5)', async () => {
  const { readFileSync } = await import('node:fs');
  assert.equal(studyRoomErrorKey(new ApiError(500, 'ROOM_POLICY_INVALID')), 'studyRooms.apiErrors.ROOM_POLICY_INVALID');
  for (const name of ['vi', 'en']) {
    const tree = JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${name}/common.json`, import.meta.url), 'utf8'));
    assert.equal(typeof tree.studyRooms.apiErrors.ROOM_POLICY_INVALID, 'string', name);
  }
});
