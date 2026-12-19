import assert from 'node:assert/strict';
import test from 'node:test';

// The flag is read when the modules load, so it is set before any of them is imported.
process.env.NEXT_PUBLIC_LIVE_ROOMS = 'true';
const base = 'http://localhost:4000/api/v1';

const { liveRoomsEnabled } = await import('../src/shared/config/env.ts');
import type { FixtureBackend } from '../src/features/room-bookings/api/fixture-backend.ts';
const { resetFixtureBackend, simulateRequest } = await import('../src/features/room-bookings/api/fixture-backend.ts');
const studyRooms = await import('../src/features/study-rooms/api/study-rooms.api.ts');
const staff = await import('../src/features/room-bookings/api/staff-room-bookings.api.ts');
const guest = await import('../src/features/room-bookings/api/public-room-bookings.api.ts');
const { emptyStudyRoomCriteria } = await import('../src/features/study-rooms/study-room-list.ts');
const { emptyRoomBookingCriteria } = await import('../src/features/room-bookings/room-booking-list.ts');

type Call = { url: string; init: RequestInit };

/** Stubs fetch: every call is recorded and answered by `answer`, built from what the fixture backend would say. */
function stub(context: test.TestContext, answer: (call: Call) => { body?: unknown; status?: number }) {
  const calls: Call[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    const { body, status = 200 } = answer(call);
    return body === undefined ? new Response(null, { status }) : Response.json(body, { status });
  });
  return calls;
}
const fixture = <T>(read: (backend: FixtureBackend) => T) => simulateRequest(read, undefined, 0);
const sent = (call: Call) => JSON.parse(String(call.init.body));
const headerOf = (call: Call, name: string) => new Headers(call.init.headers).get(name);

test.beforeEach(() => resetFixtureBackend(() => new Date('2026-12-05T01:00:00.000Z')));

test('the flag is on for this file', () => {
  assert.equal(liveRoomsEnabled, true);
});

test('rooms: list sends page, pageSize, search, status and sort, never the fixture-only capacity; the session cookie goes with it', async (context) => {
  const page = await fixture((backend) => backend.listStudyRooms(emptyStudyRoomCriteria));
  const calls = stub(context, () => ({ body: page }));
  await studyRooms.listStudyRooms({ ...emptyStudyRoomCriteria, search: ' Mộc ', status: 'ACTIVE', capacity: 4, sort: 'hourlyRate.desc', page: 2, pageSize: 25 });
  const url = new URL(calls[0].url);
  assert.equal(`${url.origin}${url.pathname}`, `${base}/rooms`);
  assert.deepEqual(Object.fromEntries(url.searchParams), { page: '2', pageSize: '25', search: 'Mộc', status: 'ACTIVE', sort: 'hourlyRate.desc' });
  assert.deepEqual([calls[0].init.method, calls[0].init.credentials], ['GET', 'include']);
  await studyRooms.listStudyRooms(emptyStudyRoomCriteria);
  assert.deepEqual(Object.fromEntries(new URL(calls[1].url).searchParams), { page: '1', pageSize: '10', sort: 'code.asc' });
});

test('rooms: get, create, patch, delete and the maintenance calls use the backend paths and bodies', async (context) => {
  const room = (await fixture((backend) => backend.getStudyRoom(1))) as { id: number };
  const impact = await fixture((backend) => backend.getMaintenanceImpact(1));
  const calls = stub(context, ({ url, init }) => {
    if (url.endsWith('/maintenance-impact')) return { body: impact };
    if (url.endsWith('/enter-maintenance')) return { body: { manualContacts: [] } };
    if (init.method === 'DELETE' || url.endsWith('/exit-maintenance')) return { status: 204 };
    return { body: room, status: init.method === 'POST' ? 201 : 200 };
  });
  await studyRooms.getStudyRoom(1);
  await studyRooms.createStudyRoom({ code: 'P09', name: 'Phòng Tre', capacity: 4, hourlyRate: 50_000, minimumDurationMinutes: 60, amenities: '  ' });
  await studyRooms.updateStudyRoom(1, { name: 'Phòng Mới', amenities: '' });
  await studyRooms.deleteStudyRoom(1);
  await studyRooms.getMaintenanceImpact(1);
  await studyRooms.enterMaintenance(1, { resolutions: [{ bookingId: 5, action: 'CANCEL', reason: 'Máy hỏng' }] } as never);
  await studyRooms.exitMaintenance(1);
  assert.deepEqual(calls.map((call) => `${call.init.method} ${call.url.replace(base, '')}`), [
    'GET /rooms/1', 'POST /rooms', 'PATCH /rooms/1', 'DELETE /rooms/1',
    'GET /rooms/1/maintenance-impact', 'POST /rooms/1/enter-maintenance', 'POST /rooms/1/exit-maintenance',
  ]);
  assert.equal(sent(calls[1]).amenities, null); // empty amenities clears the field
  assert.deepEqual(sent(calls[2]), { name: 'Phòng Mới', amenities: null });
  assert.deepEqual(sent(calls[5]), { resolutions: [{ bookingId: 5, action: 'CANCEL', reason: 'Máy hỏng' }] });
  assert.ok(calls.every((call) => call.init.credentials === 'include'));
});

test('availability: the public calendar sends the query without credentials; staff use /rooms/availability with the session', async (context) => {
  const criteria = { date: '2026-12-05', guestCount: 4, page: 1, pageSize: 50, window: { startTime: '10:00', endTime: '12:00' } };
  const publicPage = await fixture((backend) => backend.getAvailability(criteria));
  const schedule = await fixture((backend) => backend.getSchedule(criteria));
  const calls = stub(context, ({ url }) => ({ body: url.includes('/public/') ? publicPage : schedule }));
  await guest.getRoomAvailability(criteria);
  await staff.getRoomSchedule({ date: '2026-12-05', guestCount: 2 });
  const first = new URL(calls[0].url);
  assert.equal(first.pathname, '/api/v1/public/rooms/availability');
  assert.deepEqual(Object.fromEntries(first.searchParams), { date: '2026-12-05', guestCount: '4', page: '1', pageSize: '50', startTime: '10:00', endTime: '12:00' });
  assert.equal(calls[0].init.credentials, 'omit');
  const second = new URL(calls[1].url);
  assert.equal(second.pathname, '/api/v1/rooms/availability');
  assert.deepEqual(Object.fromEntries(second.searchParams), { date: '2026-12-05', guestCount: '2' });
  assert.equal(calls[1].init.credentials, 'include');
});

test('bookings: list sends page, pageSize, search, status, roomId and sort; get, create, cancel and no-show use the backend shapes', async (context) => {
  const created = await fixture((backend) => backend.createStaffBooking({ roomId: 1, date: '2026-12-05', startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email: null }));
  resetFixtureBackend(() => new Date('2026-12-05T01:00:00.000Z'));
  const listed = await fixture((backend) => backend.listBookings(emptyRoomBookingCriteria));
  const calls = stub(context, ({ url }) => ({ body: url.includes('/cancel') || url.includes('/no-show') || /\/bookings\/\d+$/.test(url) ? { ...(created as object), estimate: undefined, estimateNote: undefined } : url.includes('?') ? listed : created, status: 200 }));
  await staff.listRoomBookings({ ...emptyRoomBookingCriteria, search: ' DP001 ', status: 'HELD', roomId: 3, sort: 'start-asc', page: 2, pageSize: 25 });
  await staff.listRoomBookings(emptyRoomBookingCriteria);
  const input = { roomId: 1, date: '2026-12-05', startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email: null };
  await staff.createStaffBooking(input);
  await staff.getRoomBooking(7);
  await staff.cancelRoomBooking(7, { reason: 'Khách báo hủy' });
  await staff.markRoomBookingNoShow(7);
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/api/v1/bookings');
  assert.deepEqual(Object.fromEntries(url.searchParams), { page: '2', pageSize: '25', search: 'DP001', status: 'HELD', roomId: '3', sort: 'start-asc' });
  assert.deepEqual(Object.fromEntries(new URL(calls[1].url).searchParams), { page: '1', pageSize: '10', sort: 'start-desc' });
  assert.deepEqual(calls.slice(2).map((call) => `${call.init.method} ${call.url.replace(base, '')}`), ['POST /bookings', 'GET /bookings/7', 'POST /bookings/7/cancel', 'POST /bookings/7/no-show']);
  assert.deepEqual(sent(calls[2]), input);
  assert.deepEqual(sent(calls[4]), { reason: 'Khách báo hủy' });
  assert.equal(calls[5].init.body, undefined);
  assert.ok(calls.every((call) => call.init.credentials === 'include'));
});

test('guest: verification, booking, management token, lookup and cancel send the backend bodies, with the Bearer token only where it belongs', async (context) => {
  const email = 'khach@example.com';
  const { challenge, ...challengeRest } = await fixture((backend) => backend.requestVerification(email));
  const receipt = await fixture((backend) => backend.createOnlineBooking({ roomId: 1, date: '2026-12-05', startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email, challenge, code: '123456' }));
  const other = 'second@example.com'; // one code per address per minute: the token comes from another address
  const access = await fixture((backend) => backend.exchangeManagementToken({ email: other, challenge: backend.requestVerification(other).challenge, code: '123456' }));
  const lookup = await fixture((backend) => backend.lookupBookings((access as { accessToken: string }).accessToken));
  const { booking } = receipt as { booking: Record<string, unknown> };
  const guestBooking = Object.fromEntries(Object.entries(booking).filter(([key]) => !['id', 'channel', 'estimate', 'estimateNote'].includes(key))); // the guest shape of the same booking
  assert.ok(lookup);
  const calls = stub(context, ({ url }) => {
    if (url.endsWith('/verification')) return { body: { challenge, ...challengeRest }, status: 202 };
    if (url.endsWith('/management')) return { body: { accessToken: 'token-1', expiresAt: (access as { expiresAt: string }).expiresAt } };
    if (url.endsWith('/lookup')) return { body: { email, bookings: [] } };
    if (url.endsWith('/cancel')) return { body: { ...guestBooking, status: 'CANCELLED' } };
    return { body: receipt, status: 201 };
  });
  await guest.requestBookingChallenge({ email });
  const body = { roomId: 1, date: '2026-12-05', startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email, challenge, code: '123456' };
  await guest.createOnlineBooking(body);
  await guest.exchangeManagementToken({ email, challenge, code: '123456' });
  await guest.lookupBookings({ accessToken: 'token-1' });
  await guest.cancelGuestBooking({ bookingCode: 'DP001', accessToken: 'token-1' });
  assert.deepEqual(calls.map((call) => `${call.init.method} ${call.url.replace(base, '')}`), [
    'POST /public/room-bookings/verification', 'POST /public/room-bookings', 'POST /public/room-bookings/management',
    'POST /public/room-bookings/lookup', 'POST /public/room-bookings/cancel',
  ]);
  assert.deepEqual(sent(calls[0]), { email });
  assert.deepEqual(sent(calls[1]), body);
  assert.deepEqual(sent(calls[2]), { email, challenge, code: '123456' });
  assert.deepEqual(calls.map((call) => headerOf(call, 'Authorization')), [null, null, null, 'Bearer token-1', 'Bearer token-1']);
  assert.deepEqual(sent(calls[4]), { bookingCode: 'DP001' });
  assert.ok(calls.every((call) => call.init.credentials === 'omit'), 'anonymous calls never carry the staff session');
  assert.ok(calls.every((call) => headerOf(call, 'Content-Type') === 'application/json'));
});

test('errors keep the backend code and status; the abort signal reaches fetch; a malformed answer is refused', async (context) => {
  stub(context, () => ({ body: { error: { code: 'BOOKING_SLOT_TAKEN' } }, status: 409 }));
  await assert.rejects(staff.createStaffBooking({ roomId: 1, date: '2026-12-05', startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'A', phone: '0933456789', email: null }), { status: 409, code: 'BOOKING_SLOT_TAKEN' });
  await assert.rejects(guest.lookupBookings({ accessToken: 'old' }), { status: 409 });
  context.mock.restoreAll();
  const calls = stub(context, () => ({ body: { items: [{ nonsense: true }] } }));
  const controller = new AbortController();
  await assert.rejects(staff.listRoomBookings(emptyRoomBookingCriteria, controller.signal));
  assert.equal(calls[0].init.signal, controller.signal);
  await assert.rejects(studyRooms.getStudyRoom(1));
});
