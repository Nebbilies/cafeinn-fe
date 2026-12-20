import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { createFixtureState } = await import('../src/features/room-bookings/api/room-fixture-state.ts');
const { createRoomBookingStore } = await import('../src/features/room-bookings/api/room-booking-store.ts');
const { fixtureRooms } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { createStudyRoomStore, StudyRoomError } = await import('../src/features/study-rooms/api/study-room-store.ts');
const { emptyStudyRoomCriteria } = await import('../src/features/study-rooms/study-room-list.ts');
const { enterMaintenanceResultSchema, maintenanceImpactSchema, studyRoomPageSchema, studyRoomSchema } = await import('../src/features/study-rooms/schemas/study-room.schema.ts');

type Seed = Parameters<typeof createFixtureState>[0]['seed'];

const today = '2026-12-05';
const at = (time: string, date = today) => toInstant(date, parseTime(time));
const snapshot = { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 };

function setup(seed: Partial<Seed> = {}) {
  const clock = { value: new Date(at('08:00')) };
  const state = createFixtureState({ now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [], orders: [], ...seed } });
  return { state, clock, store: createStudyRoomStore(state), bookings: createRoomBookingStore(state) };
}

const booking = (overrides: Partial<Seed['bookings'][number]> = {}): Seed['bookings'][number] => ({
  id: 1, roomId: 2, contactName: 'Nguyễn Minh Anh', phone: '090 123 4567', email: null, channel: 'STAFF_ASSISTED',
  guestCount: 2, start: at('14:00'), end: at('16:00'), status: 'HELD', ...overrides,
});
const rental = (overrides: Partial<Seed['rentals'][number]> = {}): Seed['rentals'][number] => ({
  id: 1, roomId: 2, bookingId: null, contactName: 'Trần Quốc Bảo', phone: '091 555 6666', guestCount: 2,
  checkedInAt: at('07:30'), expectedCheckoutAt: at('12:00'), checkedOutAt: null, snapshot, endReason: null, billing: null,
  movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null, ...overrides,
});

const newRoom = { code: 'p30', name: ' Phòng Tre ', capacity: 5, hourlyRate: 70_000, minimumDurationMinutes: 45, amenities: 'Wi-Fi' };

function rejects(action: () => unknown, code: string) {
  assert.throws(action, (error: unknown) => error instanceof StudyRoomError && error.code === code, code);
}

const list = (store: ReturnType<typeof setup>['store'], criteria: Partial<typeof emptyStudyRoomCriteria> = {}) => store.listStudyRooms({ ...emptyStudyRoomCriteria, ...criteria });
const codes = (page: { items: { code: string }[] }) => page.items.map((room) => room.code);
const dump = (state: ReturnType<typeof setup>['state']) => JSON.stringify([state.rooms, state.deletedRooms, state.bookings, state.rentals]);

test('L1: the list answers the backend page shape and parses', () => {
  const { store } = setup();
  const page = list(store);
  assert.doesNotThrow(() => studyRoomPageSchema.parse(page));
  assert.deepEqual(page.pagination, { page: 1, pageSize: 10, totalItems: 24, totalPages: 3 });
  assert.deepEqual(codes(page), ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08', 'P09', 'P10']);
  assert.doesNotThrow(() => studyRoomSchema.parse(page.items[0]));
  assert.equal(page.items[0].minimumDurationMinutes, 60);
});

test('L1: search matches code or name without case or Vietnamese accents, status filters', () => {
  const { store } = setup();
  assert.deepEqual(codes(list(store, { search: 'phong moc' })), ['P01', 'P07', 'P13', 'P19']);
  assert.deepEqual(codes(list(store, { search: ' p1' })).slice(0, 2), ['P10', 'P11']);
  assert.equal(list(store, { search: 'ZZZ-000' }).pagination.totalItems, 0);
  assert.equal(list(store, { search: 'ZZZ-000' }).pagination.totalPages, 0);
  assert.deepEqual(codes(list(store, { status: 'MAINTENANCE', pageSize: 50 })), ['P03', 'P10', 'P17', 'P24']);
  assert.equal(list(store, { status: 'ACTIVE' }).pagination.totalItems, 20);
});

test('L1: each backend sort orders by its field and breaks ties by id', () => {
  const { store } = setup();
  assert.deepEqual(codes(list(store, { sort: 'id.asc' })).slice(0, 2), ['P01', 'P02']);
  assert.deepEqual(codes(list(store, { sort: 'code.desc' })).slice(0, 2), ['P24', 'P23']);
  assert.deepEqual(codes(list(store, { sort: 'name.asc' })).slice(0, 2), ['P04', 'P10']); // Phòng Gió, Phòng Gió 10
  assert.deepEqual(codes(list(store, { sort: 'name.desc' })).slice(0, 1), ['P23']);
  assert.deepEqual(codes(list(store, { sort: 'hourlyRate.desc' })).slice(0, 2), ['P03', 'P06']);
  assert.deepEqual(codes(list(store, { sort: 'hourlyRate.asc' })).slice(0, 2), ['P02', 'P05']);
  assert.deepEqual(codes(list(store, { sort: 'code.asc' })), codes(list(store)));
});

test('L1: the fixture alone also filters and sorts by capacity (D44)', () => {
  const { store } = setup();
  const sixes = list(store, { capacity: 6, status: 'ACTIVE', pageSize: 50 });
  assert.ok(sixes.items.length > 0 && sixes.items.every((room) => room.capacity === 6 && room.status === 'ACTIVE'));
  assert.deepEqual(codes(list(store, { sort: 'capacity.desc' })).slice(0, 2), ['P03', 'P06']);
  assert.deepEqual(codes(list(store, { sort: 'capacity.asc' })).slice(0, 2), ['P02', 'P05']);
});

test('L1: pages and totals, a page past the end, invalid paging', () => {
  const { store } = setup();
  const last = list(store, { page: 3 });
  assert.deepEqual([last.items.length, last.pagination], [4, { page: 3, pageSize: 10, totalItems: 24, totalPages: 3 }]);
  const past = list(store, { page: 9 });
  assert.deepEqual([past.items, past.pagination], [[], { page: 9, pageSize: 10, totalItems: 24, totalPages: 3 }]);
  for (const bad of [{ page: 0 }, { page: 1.5 }, { pageSize: 0 }, { pageSize: 51 }]) rejects(() => list(store, bad), 'INVALID_INPUT');
});

test('L2: create stores the trimmed upper-case code, starts active and joins the list', () => {
  const { store } = setup();
  const room = store.createStudyRoom(newRoom);
  assert.doesNotThrow(() => studyRoomSchema.parse(room));
  assert.deepEqual([room.id, room.code, room.name, room.status, room.amenities, room.minimumDurationMinutes], [25, 'P30', 'Phòng Tre', 'ACTIVE', 'Wi-Fi', 45]);
  assert.equal(room.createdAt, room.updatedAt);
  assert.equal(list(store, { search: 'p30' }).pagination.totalItems, 1);
  assert.equal(store.createStudyRoom({ ...newRoom, code: 'P31', amenities: null }).amenities, null);
});

test('L2: a duplicate code, also of a deleted room, is ROOM_CODE_EXISTS and changes nothing', () => {
  const { store, state } = setup();
  const before = dump(state);
  rejects(() => store.createStudyRoom({ ...newRoom, code: ' p01 ' }), 'ROOM_CODE_EXISTS');
  assert.equal(dump(state), before);
  store.deleteStudyRoom(10);
  rejects(() => store.createStudyRoom({ ...newRoom, code: 'P10' }), 'ROOM_CODE_EXISTS');
});

test('L2: invalid fields are INVALID_INPUT, unchanged', () => {
  const { store, state } = setup();
  const before = dump(state);
  const bad: Array<Record<string, unknown>> = [
    { code: '' }, { code: 'P'.repeat(11) }, { name: ' ' }, { name: 'x'.repeat(51) }, { capacity: 0 }, { capacity: 256 }, { capacity: 1.5 },
    { hourlyRate: -1 }, { hourlyRate: 4_294_967_296 }, { minimumDurationMinutes: 0 }, { minimumDurationMinutes: 65_536 }, { amenities: 'x'.repeat(201) },
    { status: 'MAINTENANCE' },
  ];
  for (const change of bad) rejects(() => store.createStudyRoom({ ...newRoom, ...change } as never), 'INVALID_INPUT');
  assert.equal(dump(state), before);
});

test('L4: edit changes only the given fields and updatedAt; an empty or status patch is refused', () => {
  const { store, state, clock } = setup();
  const before = store.getStudyRoom(1);
  clock.value = new Date(at('09:00'));
  const after = store.updateStudyRoom(1, { name: 'Phòng Mộc Mới' });
  assert.deepEqual({ ...after, name: before.name, updatedAt: before.updatedAt }, before);
  assert.equal(after.name, 'Phòng Mộc Mới');
  assert.notEqual(after.updatedAt, before.updatedAt);
  assert.equal(store.updateStudyRoom(1, { amenities: null }).amenities, null);
  assert.equal(store.updateStudyRoom(1, { code: 'p01' }).code, 'P01');
  const unchanged = dump(state);
  rejects(() => store.updateStudyRoom(1, {}), 'INVALID_INPUT');
  rejects(() => store.updateStudyRoom(1, { status: 'MAINTENANCE' } as never), 'INVALID_INPUT');
  rejects(() => store.updateStudyRoom(1, { capacity: 0 }), 'INVALID_INPUT');
  rejects(() => store.updateStudyRoom(1, { code: 'P02' }), 'ROOM_CODE_EXISTS');
  rejects(() => store.updateStudyRoom(99, { name: 'X' }), 'ROOM_NOT_FOUND');
  assert.equal(dump(state), unchanged);
});

test('L5: delete is refused with the backend reason, in the backend order', () => {
  const { store, state } = setup({
    bookings: [booking({ id: 1, roomId: 3 })],
    rentals: [
      rental({ id: 1, roomId: 2 }),
      rental({ id: 2, roomId: 3, checkedOutAt: at('07:45'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 15, billableMinutes: 60, amount: 80_000 }, orderId: 1 }),
      rental({ id: 3, roomId: 4, checkedOutAt: at('07:45'), endReason: 'CHECKED_OUT', readyConfirmedAt: at('07:50'), billing: { actualMinutes: 15, billableMinutes: 60, amount: 80_000 } }),
      rental({ id: 4, roomId: 5, checkedOutAt: at('07:45'), endReason: 'CHECKED_OUT', readyConfirmedAt: at('07:50'), billing: { actualMinutes: 15, billableMinutes: 60, amount: 80_000 }, orderId: 2 }),
    ],
    orders: [
      { id: 1, rentalIds: [2], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0 },
      { id: 2, rentalIds: [4], status: 'PAID', itemsAmount: 0, pendingItems: 0, paidAmount: 80_000 },
    ],
  });
  const before = dump(state);
  rejects(() => store.deleteStudyRoom(2), 'ROOM_IN_USE');
  rejects(() => store.deleteStudyRoom(3), 'ROOM_HAS_FUTURE_BOOKING'); // also has an unpaid rental: the booking comes first
  rejects(() => store.deleteStudyRoom(4), 'ROOM_HAS_RENTAL_HISTORY');
  rejects(() => store.deleteStudyRoom(5), 'ROOM_HAS_RENTAL_HISTORY');
  rejects(() => store.deleteStudyRoom(99), 'ROOM_NOT_FOUND');
  assert.equal(dump(state), before);
});

test('L5: an unpaid rental charge blocks delete when nothing earlier does', () => {
  const { store } = setup({
    rentals: [rental({ id: 1, roomId: 3, checkedOutAt: at('07:45'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 15, billableMinutes: 60, amount: 80_000 }, orderId: 1 })],
    orders: [{ id: 1, rentalIds: [1], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0 }],
  });
  rejects(() => store.deleteStudyRoom(3), 'ROOM_HAS_OUTSTANDING_CHARGE');
});

test('L5: a deleted room leaves the list, the grid and new bookings but keeps its old bookings readable', () => {
  const { store, state, bookings } = setup({ bookings: [booking({ id: 1, roomId: 2, status: 'CANCELLED', start: at('09:00', '2026-12-03'), end: at('11:00', '2026-12-03') })] });
  store.deleteStudyRoom(2);
  assert.equal(list(store).pagination.totalItems, 23);
  assert.ok(!codes(list(store, { pageSize: 50 })).includes('P02'));
  rejects(() => store.getStudyRoom(2), 'ROOM_NOT_FOUND');
  rejects(() => store.deleteStudyRoom(2), 'ROOM_NOT_FOUND');
  assert.ok(!bookings.getAvailability({ date: today, guestCount: 1, pageSize: 50 }).items.some((room: { id: number }) => room.id === 2));
  assert.ok(JSON.stringify(bookings.getBooking(1)).includes('"P02"'));
  assert.equal(state.deletedRooms[0].status, 'MAINTENANCE');
});

// ── Maintenance (L6–L9) ──────────────────────────────────────────────────────────────────────────────

const held = (id: number, overrides: Partial<Seed['bookings'][number]> = {}) => booking({ id, roomId: 1, ...overrides });
const cancelFor = (bookingId: number, reason = 'Phòng sửa chữa') => ({ bookingId, action: 'CANCEL' as const, reason });
const transferTo = (bookingId: number, targetRoomId: number) => ({ bookingId, action: 'TRANSFER' as const, targetRoomId });

test('L6: the impact lists bookings that still hold the room and active rentals, with the phone only without an email', () => {
  const { store } = setup({
    bookings: [
      held(1, { email: 'khach@example.com' }),
      held(2, { start: at('09:00'), end: at('10:00'), email: null, phone: '091 000 1111' }),
      held(3, { status: 'CANCELLED' }),
      held(4, { start: at('06:00'), end: at('07:30') }), // checkout has passed
      held(5, { start: at('07:00'), end: at('12:00') }), // hold grace (45 min) ended at 07:45
      held(6, { roomId: 2 }), // another room
    ],
    rentals: [rental({ id: 1, roomId: 1 }), rental({ id: 2, roomId: 2 })],
  });
  const impact = store.getMaintenanceImpact(1);
  assert.doesNotThrow(() => maintenanceImpactSchema.parse(impact));
  assert.deepEqual(impact.room, { id: 1, code: 'P01', name: 'Phòng Mộc', status: 'ACTIVE' });
  assert.deepEqual(impact.bookings.map((item) => [item.id, item.manualContactPhone]), [[2, '091 000 1111'], [1, null]]); // by start time
  assert.deepEqual(impact.bookings[1], { id: 1, contactName: 'Nguyễn Minh Anh', guestCount: 2, manualContactPhone: null, expectedCheckinAt: at('14:00'), expectedCheckoutAt: at('16:00') });
  assert.deepEqual(impact.rentals, [{ id: 1, contactName: 'Trần Quốc Bảo', guestCount: 2, checkedInAt: at('07:30'), expectedCheckoutAt: at('12:00') }]);
  rejects(() => store.getMaintenanceImpact(99), 'ROOM_NOT_FOUND');
});

test('L6: an active rental blocks entering maintenance and nothing changes', () => {
  const { store, state } = setup({ rentals: [rental({ id: 1, roomId: 1 })] });
  const before = dump(state);
  rejects(() => store.enterMaintenance(1, { resolutions: [] }), 'ROOM_IN_USE');
  assert.equal(dump(state), before);
});

test('L7: a room without held bookings enters maintenance with an empty plan', () => {
  const { store } = setup();
  assert.deepEqual(store.enterMaintenance(1, { resolutions: [] }), { manualContacts: [] });
  assert.equal(store.getStudyRoom(1).status, 'MAINTENANCE');
  rejects(() => store.enterMaintenance(1, { resolutions: [] }), 'ROOM_ALREADY_IN_MAINTENANCE');
  rejects(() => store.enterMaintenance(99, { resolutions: [] }), 'ROOM_NOT_FOUND');
});

test('L7: a missing or extra resolution is ROOM_MAINTENANCE_PLAN_CHANGED, a malformed plan INVALID_INPUT, both unchanged', () => {
  const { store, state } = setup({ bookings: [held(1), held(2, { start: at('17:00'), end: at('18:00') })] });
  const before = dump(state);
  rejects(() => store.enterMaintenance(1, { resolutions: [cancelFor(1)] }), 'ROOM_MAINTENANCE_PLAN_CHANGED');
  rejects(() => store.enterMaintenance(1, { resolutions: [cancelFor(1), cancelFor(2), cancelFor(3)] }), 'ROOM_MAINTENANCE_PLAN_CHANGED');
  rejects(() => store.enterMaintenance(1, { resolutions: [cancelFor(1), cancelFor(1)] }), 'INVALID_INPUT');
  rejects(() => store.enterMaintenance(1, { resolutions: [cancelFor(1, ' '), cancelFor(2)] }), 'INVALID_INPUT');
  rejects(() => store.enterMaintenance(1, { resolutions: [cancelFor(1, 'x'.repeat(256)), cancelFor(2)] }), 'INVALID_INPUT');
  rejects(() => store.enterMaintenance(1, { resolutions: [{ bookingId: 1, action: 'MOVE' }, cancelFor(2)] } as never), 'INVALID_INPUT');
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 0), cancelFor(2)] }), 'INVALID_INPUT');
  assert.equal(dump(state), before);
});

test('L7: a transfer to a busy, small, closed, deleted or missing room names its reason, unchanged', () => {
  const { store, state } = setup({
    bookings: [held(1, { guestCount: 5 }), held(2, { roomId: 4, guestCount: 2 })], // P04 is busy 14:00–16:00 too
  });
  store.deleteStudyRoom(7);
  const before = dump(state);
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 2)] }), 'ROOM_CAPACITY_EXCEEDED'); // P02 seats 4
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 4)] }), 'BOOKING_SLOT_TAKEN');
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 3)] }), 'ROOM_UNAVAILABLE'); // P03 is in maintenance
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 7)] }), 'ROOM_UNAVAILABLE'); // deleted
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 99)] }), 'ROOM_UNAVAILABLE');
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 1)] }), 'ROOM_UNAVAILABLE'); // the room itself
  assert.equal(dump(state), before);
});

test('L7: two transfers into one room cannot overlap each other', () => {
  const { store, state } = setup({ bookings: [held(1), held(2, { start: at('15:00'), end: at('17:00') })] });
  const before = dump(state);
  rejects(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 5), transferTo(2, 5)] }), 'BOOKING_SLOT_TAKEN');
  assert.equal(dump(state), before);
  assert.doesNotThrow(() => store.enterMaintenance(1, { resolutions: [transferTo(1, 5), transferTo(2, 6)] }));
});

test('L7: success transfers and cancels the held bookings in the same step as the status change', () => {
  const { store, state } = setup({ bookings: [held(1), held(2, { start: at('17:00'), end: at('18:00') })] });
  store.enterMaintenance(1, { resolutions: [transferTo(1, 5), cancelFor(2, '  Hỏng điều hòa ')] });
  assert.equal(store.getStudyRoom(1).status, 'MAINTENANCE');
  assert.equal(state.bookings.find((item) => item.id === 1)?.roomId, 5);
  assert.equal(state.bookings.find((item) => item.id === 1)?.status, 'HELD');
  assert.equal(state.bookings.find((item) => item.id === 2)?.status, 'CANCELLED');
  assert.equal(state.bookings.find((item) => item.id === 2)?.cancelReason, 'Hỏng điều hòa');
  assert.deepEqual(store.getMaintenanceImpact(1).bookings, []);
});

test('L8: only bookings without an email are listed for a call, with what happened to them', () => {
  const { store } = setup({
    bookings: [held(1, { email: null, phone: '090 000 0001', contactName: 'An' }), held(2, { email: 'b@example.com', start: at('17:00'), end: at('18:00') }), held(3, { email: null, phone: '090 000 0003', contactName: 'Cường', start: at('19:00'), end: at('20:00') })],
  });
  const result = store.enterMaintenance(1, { resolutions: [transferTo(1, 5), cancelFor(2), cancelFor(3)] });
  assert.doesNotThrow(() => enterMaintenanceResultSchema.parse(result));
  assert.deepEqual(result.manualContacts, [
    { bookingId: 1, contactName: 'An', phone: '090 000 0001', action: 'TRANSFER', targetRoomId: 5 },
    { bookingId: 3, contactName: 'Cường', phone: '090 000 0003', action: 'CANCEL' },
  ]);
});

test('L9: exit returns a room in maintenance to active and refuses an active room', () => {
  const { store, clock } = setup();
  rejects(() => store.exitMaintenance(1), 'ROOM_NOT_IN_MAINTENANCE');
  rejects(() => store.exitMaintenance(99), 'ROOM_NOT_FOUND');
  const before = store.getStudyRoom(3);
  assert.equal(before.status, 'MAINTENANCE');
  clock.value = new Date(at('09:00'));
  const after = store.exitMaintenance(3);
  assert.equal(after.status, 'ACTIVE');
  assert.notEqual(after.updatedAt, before.updatedAt);
  rejects(() => store.exitMaintenance(3), 'ROOM_NOT_IN_MAINTENANCE');
});
