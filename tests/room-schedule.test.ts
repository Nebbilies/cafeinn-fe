import assert from 'node:assert/strict';
import test from 'node:test';

// Run the scheduling math on a machine clock far from Vietnam to catch accidental local-time use.
process.env.TZ = 'America/Los_Angeles';

const {
  addDays,
  bookingWindow,
  daySlots,
  emptySelection,
  estimatePrice,
  estimateSelection,
  formatTime,
  intervalsOverlap,
  isDateInWindow,
  maxGuestCount,
  parseTime,
  roomsForGuests,
  selectCell,
  selectionRange,
  toInstant,
  validateRequestedSlot,
  vietnamDate,
  vietnamMinutes,
} = await import('../src/features/room-bookings/room-schedule.ts');

const hours = { opensAt: '07:00', closesAt: '23:00', slotMinutes: 30 };
const slots = daySlots(hours);
const { cellStatesOf } = await import('../src/features/room-bookings/room-availability-view.ts');

type Busy = { start: string; end: string };
/** The cells a server would return: unavailable when a stay overlaps, and for guests when the cell has started. */
function serverCells(busy: Busy[], date: string, now: Date, audience: 'guest' | 'staff' = 'guest') {
  return slots.map((slot) => {
    const startsAt = toInstant(date, slot.startMinutes);
    const endsAt = toInstant(date, slot.endMinutes);
    const occupied = busy.some((interval) => intervalsOverlap({ start: startsAt, end: endsAt }, interval));
    return { startTime: slot.label, endTime: formatTime(slot.endMinutes), startsAt, endsAt, available: !occupied && (audience === 'staff' || Date.parse(startsAt) >= now.getTime()) };
  });
}

test('builds 32 half-hour slots from 07:00 to 23:00', () => {
  assert.equal(slots.length, 32);
  assert.deepEqual(slots[0], { index: 0, startMinutes: 420, endMinutes: 450, label: '07:00' });
  assert.equal(slots.at(-1)?.label, '22:30');
  assert.equal(slots.at(-1)?.endMinutes, parseTime('23:00'));
  assert.equal(formatTime(parseTime('08:30')), '08:30');
});

test('converts between instants and Vietnam calendar time regardless of the machine time zone', () => {
  // 2026-12-04 23:30 UTC is already 2026-12-05 06:30 in Vietnam.
  const instant = new Date('2026-12-04T23:30:00.000Z');
  assert.equal(vietnamDate(instant), '2026-12-05');
  assert.equal(vietnamMinutes(instant), 6 * 60 + 30);
  assert.equal(toInstant('2026-12-05', parseTime('07:00')), '2026-12-05T00:00:00.000Z');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('treats intervals as half-open so adjacent bookings do not overlap', () => {
  const a = { start: '2026-12-05T01:00:00.000Z', end: '2026-12-05T03:00:00.000Z' };
  assert.equal(intervalsOverlap(a, { start: '2026-12-05T03:00:00.000Z', end: '2026-12-05T04:00:00.000Z' }), false);
  assert.equal(intervalsOverlap(a, { start: '2026-12-05T00:00:00.000Z', end: '2026-12-05T01:00:00.000Z' }), false);
  assert.equal(intervalsOverlap(a, { start: '2026-12-05T02:59:00.000Z', end: '2026-12-05T04:00:00.000Z' }), true);
  assert.equal(intervalsOverlap(a, { start: '2026-12-05T01:30:00.000Z', end: '2026-12-05T02:00:00.000Z' }), true);
});

test('limits booking to today through today + 6', () => {
  const window = bookingWindow('2026-12-04', 7);
  assert.deepEqual(window, { firstDate: '2026-12-04', lastDate: '2026-12-10' });
  assert.equal(isDateInWindow('2026-12-10', window), true);
  assert.equal(isDateInWindow('2026-12-11', window), false);
  assert.equal(isDateInWindow('2026-12-03', window), false);
});

const room = { id: 1, capacity: 6, busy: [{ start: toInstant('2026-12-05', parseTime('10:00')), end: toInstant('2026-12-05', parseTime('11:00')) }] };

test('derives free, busy and past cells from the server cells', () => {
  const now = new Date(toInstant('2026-12-05', parseTime('08:10')));
  const cells = cellStatesOf(serverCells(room.busy, '2026-12-05', now), now);
  assert.deepEqual(cells.slice(0, 4), ['past', 'past', 'past', 'free']); // 08:00 cell has started
  assert.deepEqual(cells.slice(6, 9), ['busy', 'busy', 'free']); // 10:00, 10:30 busy; 11:00 free
  assert.ok(cellStatesOf(serverCells(room.busy, '2026-12-04', now), now).every((cell) => cell === 'past'));
});

test('selects a range with a start tap and an end tap in the same room', () => {
  const early = new Date(toInstant('2026-12-05', parseTime('07:00')));
  const cells = cellStatesOf(serverCells(room.busy, '2026-12-05', early), early);
  const context = { cells };
  const anchored = selectCell(emptySelection, { roomId: 1, index: 2 }, context);
  assert.deepEqual(anchored, { anchor: { roomId: 1, index: 2 }, selection: null, error: null });
  const done = selectCell(anchored, { roomId: 1, index: 5 }, context);
  assert.deepEqual(done.selection, { roomId: 1, startIndex: 2, endIndex: 5 });
  assert.deepEqual(selectionRange(done.selection!, '2026-12-05', slots), {
    start: toInstant('2026-12-05', parseTime('08:00')),
    end: toInstant('2026-12-05', parseTime('10:00')),
    startTime: '08:00',
    endTime: '10:00',
    minutes: 120,
  });
  // A reversed end tap still selects the same range.
  assert.deepEqual(selectCell(selectCell(emptySelection, { roomId: 1, index: 5 }, context), { roomId: 1, index: 2 }, context).selection, done.selection);
  // A third tap starts a new selection.
  assert.deepEqual(selectCell(done, { roomId: 1, index: 10 }, context), { anchor: { roomId: 1, index: 10 }, selection: null, error: null });
  // An end tap in another room restarts there.
  assert.deepEqual(selectCell(anchored, { roomId: 2, index: 3 }, { ...context }).anchor, { roomId: 2, index: 3 });
});

test('rejects selections over unavailable cells; a short range is allowed (B10)', () => {
  const lateNow = new Date(toInstant('2026-12-05', parseTime('08:10')));
  const cells = cellStatesOf(serverCells(room.busy, '2026-12-05', lateNow), lateNow);
  const context = { cells };
  assert.deepEqual(selectCell(emptySelection, { roomId: 1, index: 0 }, context), { anchor: null, selection: null, error: 'UNAVAILABLE_CELL' });
  assert.deepEqual(selectCell(emptySelection, { roomId: 1, index: 6 }, context).error, 'UNAVAILABLE_CELL');
  const anchored = selectCell(emptySelection, { roomId: 1, index: 4 }, context);
  assert.deepEqual(selectCell(anchored, { roomId: 1, index: 8 }, context), { anchor: null, selection: null, error: 'RANGE_UNAVAILABLE' });
  // B10: a booking shorter than the room minimum is allowed; the dialog warns that billing uses the minimum.
  assert.deepEqual(selectCell(anchored, { roomId: 1, index: 4 }, context).selection, { roomId: 1, startIndex: 4, endIndex: 4 });
  assert.deepEqual(selectCell(anchored, { roomId: 1, index: 5 }, context).selection, { roomId: 1, startIndex: 4, endIndex: 5 });
});

test('estimates the price from the hourly rate and selected minutes', () => {
  assert.equal(estimatePrice(80_000, 120), 160_000);
  assert.equal(estimatePrice(60_000, 90), 90_000);
  assert.equal(estimatePrice(100_000, 30), 50_000);
});

test('hides rooms below the guest count and caps guests at the largest room listed', () => {
  const rooms = [{ id: 1, capacity: 6 }, { id: 2, capacity: 4 }, { id: 3, capacity: 12 }];
  assert.deepEqual(roomsForGuests(rooms, 5).map((item) => item.id), [1, 3]);
  assert.deepEqual(roomsForGuests(rooms, 7).map((item) => item.id), [3]);
  assert.equal(maxGuestCount(rooms), 12);
  assert.equal(maxGuestCount([]), 1);
});

test('validates a requested slot from the URL against hours, horizon, duration and availability', () => {
  const now = new Date(toInstant('2026-12-05', parseTime('08:10')));
  const window = bookingWindow('2026-12-05', 7);
  const base = { room: { capacity: room.capacity, slots: serverCells(room.busy, '2026-12-05', now) }, date: '2026-12-05', startTime: '08:30', endTime: '09:30', guests: 4, hours, window, now };
  assert.deepEqual(validateRequestedSlot(base), { ok: true, start: toInstant('2026-12-05', parseTime('08:30')), end: toInstant('2026-12-05', parseTime('09:30')), minutes: 60 });
  assert.deepEqual(validateRequestedSlot({ ...base, startTime: '08:00' }), { ok: false, reason: 'PAST' });
  assert.deepEqual(validateRequestedSlot({ ...base, startTime: '09:30', endTime: '10:30' }), { ok: false, reason: 'UNAVAILABLE' });
  assert.deepEqual(validateRequestedSlot({ ...base, endTime: '09:00' }), { ok: true, start: toInstant('2026-12-05', parseTime('08:30')), end: toInstant('2026-12-05', parseTime('09:00')), minutes: 30 }); // B10
  assert.deepEqual(validateRequestedSlot({ ...base, endTime: '23:30' }), { ok: false, reason: 'INVALID_TIME_RANGE' });
  assert.deepEqual(validateRequestedSlot({ ...base, startTime: '08:45' }), { ok: false, reason: 'INVALID_TIME_RANGE' });
  assert.deepEqual(validateRequestedSlot({ ...base, date: '2026-12-12' }), { ok: false, reason: 'OUTSIDE_WINDOW' });
  assert.deepEqual(validateRequestedSlot({ ...base, guests: 7 }), { ok: false, reason: 'CAPACITY_EXCEEDED' });
});

test('formats dates and time ranges in Vietnam time', async () => {
  const { formatLocalDate, formatTimeRange, minutesIntoDay } = await import('../src/features/room-bookings/room-schedule.ts');
  assert.equal(formatLocalDate('2026-10-24'), '24/10/2026');
  assert.equal(formatTimeRange(toInstant('2026-10-24', parseTime('14:00')), toInstant('2026-10-24', parseTime('16:00'))), '14:00–16:00');
  assert.equal(minutesIntoDay('2026-10-24', toInstant('2026-10-24', parseTime('07:30'))), 450);
  assert.equal(minutesIntoDay('2026-10-24', toInstant('2026-10-25', 0)), 24 * 60);
});

// BL-057 D12: on the staff grid only, the started cell can begin a walk-in selection.

test('the current cell is selectable only with the walk-in option and only when free', () => {
  const now = new Date(toInstant('2026-12-05', parseTime('08:10')));
  assert.deepEqual(cellStatesOf(serverCells(room.busy, '2026-12-05', now), now).slice(1, 4), ['past', 'past', 'free']); // default unchanged
  const walkIn = cellStatesOf(serverCells(room.busy, '2026-12-05', now, 'staff'), now, { allowCurrentCell: true });
  assert.deepEqual(walkIn.slice(0, 4), ['free', 'free', 'current', 'free']); // 08:00 cell contains 08:10; the staff calendar leaves earlier free cells available
  const busyNow = { ...room, busy: [{ start: toInstant('2026-12-05', parseTime('07:30')), end: toInstant('2026-12-05', parseTime('08:10')) }] };
  assert.equal(cellStatesOf(serverCells(busyNow.busy, '2026-12-05', now, 'staff'), now, { allowCurrentCell: true })[2], 'past'); // an overstay until now: not selectable
  assert.ok(!cellStatesOf(serverCells(room.busy, '2026-12-04', now, 'staff'), now, { allowCurrentCell: true }).includes('current'));
});

test('a selection may start, never end or pass through, at the current cell; the walk-in is billed with the minimum', () => {
  const now = new Date(toInstant('2026-12-05', parseTime('08:10')));
  const cells = cellStatesOf(serverCells(room.busy, '2026-12-05', now, 'staff'), now, { allowCurrentCell: true });
  const context = { cells };
  const anchored = selectCell(emptySelection, { roomId: 1, index: 2 }, context);
  assert.deepEqual(anchored.anchor, { roomId: 1, index: 2 });
  assert.deepEqual(selectCell(anchored, { roomId: 1, index: 2 }, context).selection, { roomId: 1, startIndex: 2, endIndex: 2, walkInOnly: true }); // 30 min < 60
  assert.deepEqual(selectCell(anchored, { roomId: 1, index: 4 }, context).selection, { roomId: 1, startIndex: 2, endIndex: 4, walkInOnly: true });
  const reversed = selectCell(selectCell(emptySelection, { roomId: 1, index: 4 }, context), { roomId: 1, index: 2 }, context);
  assert.deepEqual(reversed.selection, { roomId: 1, startIndex: 2, endIndex: 4, walkInOnly: true });
  assert.equal(selectCell(anchored, { roomId: 1, index: 6 }, context).error, 'RANGE_UNAVAILABLE'); // 10:00 is busy
  const future = selectCell(selectCell(emptySelection, { roomId: 1, index: 3 }, context), { roomId: 1, index: 3 }, context);
  assert.deepEqual([future.selection, future.error], [{ roomId: 1, startIndex: 3, endIndex: 3 }, null]); // B10: a future start may be short too
  assert.deepEqual(selectCell(selectCell(emptySelection, { roomId: 1, index: 3 }, context), { roomId: 1, index: 4 }, context).selection, { roomId: 1, startIndex: 3, endIndex: 4 });
});

test('estimates a selection with the room minimum, or with the server estimate (B10, D45, V4)', () => {
  const base = { hourlyRate: 100_000, minimumDurationMinutes: 60 };
  // 30 minutes in a 60-minute room bills the minimum, not half.
  assert.deepEqual(estimateSelection(base, 30), { amount: 100_000, belowMinimum: true });
  assert.deepEqual(estimateSelection(base, 60), { amount: 100_000, belowMinimum: false });
  assert.deepEqual(estimateSelection(base, 90), { amount: 150_000, belowMinimum: false });
  // The server's price wins when the room carries one; the warning still follows the minutes.
  assert.deepEqual(estimateSelection({ ...base, estimate: { amount: 120_000 } }, 30), { amount: 120_000, belowMinimum: true });
  assert.deepEqual(estimateSelection({ ...base, estimate: null }, 30), { amount: 100_000, belowMinimum: true });
  // A room without a minimum (older fixture shapes) bills the selected minutes.
  assert.deepEqual(estimateSelection({ hourlyRate: 100_000 }, 30), { amount: 50_000, belowMinimum: false });
});
