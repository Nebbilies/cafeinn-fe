import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { cellStatesOf, contactsOf, pageNavigation } = await import('../src/features/room-bookings/room-availability-view.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');

const date = '2026-12-05';
const at = (time: string) => toInstant(date, parseTime(time));
const cell = (time: string, available: boolean) => {
  const start = parseTime(time);
  const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return { startTime: time, endTime: clock(start + 30), startsAt: at(time), endsAt: at(clock(start + 30)), available };
};
const now = new Date(at('08:10'));
const slots = [cell('07:30', false), cell('08:00', true), cell('08:30', true), cell('09:00', false), cell('09:30', true)];

test('V3: a cell is free exactly when the server says it is available; the clock only names why it is not', () => {
  assert.deepEqual(cellStatesOf(slots, now), ['past', 'free', 'free', 'busy', 'free']);
  // Free cells already behind the clock stay selectable: the server decided, staff may record a past stay (B6).
  assert.deepEqual(cellStatesOf([cell('07:30', true)], now), ['free']);
});

test('V3: with the walk-in option the started, available cell is current', () => {
  assert.deepEqual(cellStatesOf(slots, now, { allowCurrentCell: true }), ['past', 'current', 'free', 'busy', 'free']);
  assert.equal(cellStatesOf([cell('08:00', false)], now, { allowCurrentCell: true })[0], 'past'); // an overstay until now is not selectable
});

const room = (code: string, busyIntervals: unknown[]) => ({ id: Number(code.slice(1)), code, name: `Phòng ${code}`, busyIntervals }) as never;
const interval = (start: string, end: string, extra: Record<string, unknown> = {}) => ({ kind: 'BOOKING', status: 'HELD', startsAt: at(start), endsAt: at(end), contactName: null, phone: null, ...extra });

test('V6: contacts come from the intervals that carry a name and a phone, ordered by start', () => {
  const contacts = contactsOf([
    room('P02', [interval('14:00', '16:00', { bookingId: 2, bookingCode: 'DP002', contactName: 'Lê Hoài Nam', phone: '093 345 6789' })]),
    room('P01', [
      interval('09:00', '10:00', { kind: 'RENTAL', status: 'IN_USE', rentalId: 7, contactName: 'Khách lẻ', phone: '0911111111' }),
      interval('12:00', '13:00'), // no contact: left out
      interval('14:00', '15:00', { bookingId: 1, bookingCode: 'DP001', contactName: 'Nguyễn Minh Anh', phone: '090 123 4567' }),
    ]),
  ]);
  assert.deepEqual(contacts.map((item) => [item.roomCode, item.bookingCode ?? null, item.contactName]), [
    ['P01', null, 'Khách lẻ'], ['P01', 'DP001', 'Nguyễn Minh Anh'], ['P02', 'DP002', 'Lê Hoài Nam'],
  ]);
  assert.deepEqual(contactsOf([]), []);
});

test('V2: page controls appear only when there is more than one page', () => {
  assert.equal(pageNavigation({ page: 1, pageSize: 50, totalItems: 24, totalPages: 1 }), null);
  assert.equal(pageNavigation({ page: 1, pageSize: 50, totalItems: 0, totalPages: 0 }), null);
  assert.deepEqual(pageNavigation({ page: 2, pageSize: 50, totalItems: 120, totalPages: 3 }), { page: 2, total: 3 });
});
