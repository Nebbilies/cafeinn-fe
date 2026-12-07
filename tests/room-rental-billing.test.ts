import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { billRental, estimateRentalAmount, carryOverSnapshot } = await import('../src/features/room-bookings/fixtures/room-rental-billing.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');

const day = '2026-12-05';
const at = (time: string) => {
  const [hours, minutes, seconds = '0'] = time.split(':');
  return new Date(Date.parse(toInstant(day, parseTime(`${hours}:${minutes}`))) + Number(seconds) * 1000).toISOString();
};
const snapshot = { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 };
type Snapshot = typeof snapshot;
const checkout = (out: string, overrides: Partial<Snapshot> = {}, start = '14:00') => billRental({
  checkedInAt: at(start), checkedOutAt: at(out), snapshot: { ...snapshot, ...overrides }, endReason: 'CHECKED_OUT',
});

// Spec "Billing examples" E1–E8: [label, checkout time, snapshot overrides, actual, billable, amount].
const examples: Array<[string, string, Partial<Snapshot>, number, number, number]> = [
  ['E1 below the minimum', '14:40', {}, 40, 60, 80_000],
  ['E2 rounded up to the next block', '15:01', {}, 61, 75, 100_000],
  ['E3 exact block', '15:30', {}, 90, 90, 120_000],
  ['E4 booked two hours', '16:00', {}, 120, 120, 160_000],
  ['E5 seconds dropped', '15:00:40', {}, 60, 60, 80_000],
  ['E6 minimum not a block multiple', '14:30', { minimumDurationMinutes: 50 }, 30, 60, 80_000],
  ['E7 rate not divisible by four', '15:15', { hourlyRate: 33_333 }, 75, 75, 41_666],
  ['E8 rounded once on the total', '15:45', { hourlyRate: 33_333 }, 105, 105, 58_333],
];

for (const [label, out, overrides, actualMinutes, billableMinutes, amount] of examples) {
  test(`billing ${label}`, () => {
    assert.deepEqual(checkout(out, overrides), { actualMinutes, billableMinutes, amount });
  });
}

test('seconds never count: 0 and 59 seconds bill the same', () => {
  assert.deepEqual(checkout('15:01:00'), checkout('15:01:59'));
  assert.equal(checkout('15:00:59').billableMinutes, 60);
});

test('a 30-minute block rounds up to the next half hour', () => {
  assert.deepEqual(checkout('15:05', { roundingBlockMinutes: 30 }), { actualMinutes: 65, billableMinutes: 90, amount: 120_000 });
});

test('a moved rental has no minimum, a checked-out rental does', () => {
  const moved = billRental({ checkedInAt: at('14:00'), checkedOutAt: at('14:20'), snapshot, endReason: 'MOVED' });
  assert.deepEqual(moved, { actualMinutes: 20, billableMinutes: 30, amount: 40_000 });
  assert.deepEqual(checkout('14:20'), { actualMinutes: 20, billableMinutes: 60, amount: 80_000 });
});

test('checkout not later than check-in is rejected', () => {
  assert.throws(() => checkout('14:00'));
  assert.throws(() => checkout('13:59'));
});

test('the estimate is the charge at the expected checkout', () => {
  assert.equal(estimateRentalAmount(snapshot, at('14:00'), at('16:00')), 160_000);
  assert.equal(estimateRentalAmount(snapshot, at('14:00'), at('14:30')), 80_000);
});

/** Bills a transfer chain: every rental but the last ends by MOVED, the last by checkout. */
function billChain(times: string[]) {
  let current = snapshot;
  const charges = [];
  for (let index = 0; index < times.length - 1; index += 1) {
    const endReason = index === times.length - 2 ? 'CHECKED_OUT' : 'MOVED';
    const billing = billRental({ checkedInAt: at(times[index]), checkedOutAt: at(times[index + 1]), snapshot: current, endReason });
    charges.push({ minimum: current.minimumDurationMinutes, ...billing });
    if (endReason === 'MOVED') current = carryOverSnapshot(current, billing);
  }
  return { charges, total: charges.reduce((sum, charge) => sum + charge.amount, 0) };
}

test('E11 transfer after 20 minutes: B keeps 30 minutes of minimum, total 200,000', () => {
  const { charges, total } = billChain(['14:00', '14:20', '16:10']);
  assert.deepEqual(charges, [
    { minimum: 60, actualMinutes: 20, billableMinutes: 30, amount: 40_000 },
    { minimum: 30, actualMinutes: 110, billableMinutes: 120, amount: 160_000 },
  ]);
  assert.equal(total, 200_000);
  assert.equal(checkout('16:10').amount, 180_000); // one room, 130 → 135 minutes
});

test('E12 transfer shortly before leaving: B owes no minimum, total 180,000', () => {
  const { charges, total } = billChain(['14:00', '15:50', '16:00']);
  assert.deepEqual(charges, [
    { minimum: 60, actualMinutes: 110, billableMinutes: 120, amount: 160_000 },
    { minimum: 0, actualMinutes: 10, billableMinutes: 15, amount: 20_000 },
  ]);
  assert.equal(total, 180_000);
  assert.equal(checkout('16:00').amount, 160_000); // one room, 120 minutes
});

test('E13 two transfers: the remaining minimum falls 60 → 30 → 0', () => {
  const { charges, total } = billChain(['14:00', '14:20', '14:40', '15:30']);
  assert.deepEqual(charges, [
    { minimum: 60, actualMinutes: 20, billableMinutes: 30, amount: 40_000 },
    { minimum: 30, actualMinutes: 20, billableMinutes: 30, amount: 40_000 },
    { minimum: 0, actualMinutes: 50, billableMinutes: 60, amount: 80_000 },
  ]);
  assert.equal(total, 160_000);
  assert.equal(checkout('15:30').amount, 120_000); // one room, 90 minutes
});

test('carrying over keeps the rate and block and never goes below zero', () => {
  assert.deepEqual(carryOverSnapshot(snapshot, { actualMinutes: 20, billableMinutes: 30, amount: 40_000 }), { ...snapshot, minimumDurationMinutes: 30 });
  assert.deepEqual(carryOverSnapshot(snapshot, { actualMinutes: 110, billableMinutes: 120, amount: 160_000 }), { ...snapshot, minimumDurationMinutes: 0 });
});
