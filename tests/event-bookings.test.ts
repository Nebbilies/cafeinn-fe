import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestPage, onlineIntent, staffIntent, staffPage, staffSearch } from '../src/features/event-bookings/schemas/booking.schema.ts';
import { createOnline, guestBookingActions, requestCode } from '../src/features/event-bookings/api/public-bookings.api.ts';
import { staffBookingActions } from '../src/features/event-bookings/api/staff-bookings.api.ts';
import { beginAttempt, creationKey, finishAttempt, isResending, readAttempt, withResendAttempt } from '../src/features/event-bookings/api/pending-attempt.ts';

test('a remounted form recovers the original attempt and a late response cannot clear its successor', () => {
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  };
  function mount() {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { sessionStorage: storage }) });
    return creationKey(7, 42);
  }
  try {
    beginAttempt(mount(), 'original');
    const key = mount();
    assert.equal(readAttempt(key), 'original');
    assert.equal(readAttempt(creationKey(7, 43)), null);
    assert.equal(readAttempt(creationKey(7)), null);
    assert.throws(() => beginAttempt(key, 'another'));
    finishAttempt(key, 'original');
    beginAttempt(key, 'next');
    finishAttempt(key, 'original');
    assert.equal(readAttempt(key), 'next');
    beginAttempt(key, 'separate', 'next');
    finishAttempt(key, 'separate', 'next');
    assert.equal(readAttempt(key), 'next');
    finishAttempt(key, 'separate', 'original');
    assert.equal(readAttempt(key), 'next');
  } finally { Reflect.deleteProperty(globalThis, 'window'); }
});

const at = '2030-12-04T12:15:00.000Z';
const sessionId = crypto.randomUUID();
const input = { contactName: 'Guest', phone: '0901234567', guestCount: 2, termsToken: 'b'.repeat(64) };
const row = {
  bookingCode: 'SK-000123', program: { id: 7, name: 'Garden', startsAt: at, endsAt: at },
  channel: 'ONLINE', status: 'HOLD_EXPIRED', guestCount: 2, arrivedGuestCount: 1, heldGuestCount: 0,
  surchargePerPerson: 0, holdUntil: at, cancellationDeadline: at, createdAt: at, canCancel: false,
  cancellationReason: 'BOOKING_ALREADY_CHECKED_IN', deliveryStatus: null,
};
const pagination = { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 };
test('online and assisted creation enforce different email and consent contracts', () => {
  assert.equal(onlineIntent.safeParse(input).success, false);
  assert.equal(onlineIntent.safeParse({ ...input, email: 'a@example.com', guestConfirmed: true }).success, false);
  assert.equal(onlineIntent.parse({ ...input, email: '  GUEST@example.COM ' }).email, 'guest@example.com');
  assert.equal(staffIntent.safeParse({ ...input, guestConfirmed: false }).success, false);
  assert.equal(staffIntent.safeParse({ ...input, guestConfirmed: true }).success, true);
  assert.equal(staffIntent.safeParse({ ...input, guestConfirmed: true, notes: 'x'.repeat(256) }).success, false);
  assert.equal(staffSearch.safeParse({ by: 'CODE', value: 'SK-0000123' }).success, false);
});
test('lookup preserves server decisions, previous arrivals and optional delivery evidence', () => {
  for (const status of ['HELD', 'PARTIALLY_ARRIVED', 'ARRIVED', 'CANCELLED', 'NO_SHOW', 'HOLD_EXPIRED']) {
    for (const deliveryStatus of ['SENT', 'FAILED', 'UNCERTAIN', 'NO_EMAIL', null]) {
      const [parsed] = guestPage.parse({ items: [{ ...row, status, deliveryStatus }], pagination }).items;
      assert.equal(parsed.arrivedGuestCount, 1);
      assert.equal(parsed.canCancel, false);
      assert.equal(parsed.deliveryStatus, deliveryStatus);
      assert.equal(parsed.status, status);
      assert.equal(parsed.cancelledByEvent, false);
    }
  }
  assert.equal(staffPage.safeParse({ items: [row], pagination }).success, false);
});

test('guest and staff lookups retain the cancellation cause without changing the booking status', () => {
  const cancelled = { ...row, status: 'CANCELLED', cancelledByEvent: true };
  const [guest] = guestPage.parse({ items: [cancelled], pagination }).items;
  const [staff] = staffPage.parse({
    items: [{ ...cancelled, bookingId: 123, contactName: 'Guest', email: null, phone: null, notes: null }],
    pagination,
  }).items;
  assert.equal(guest.status, 'CANCELLED');
  assert.equal(guest.cancelledByEvent, true);
  assert.equal(staff.cancelledByEvent, true);
  assert.equal(guestPage.safeParse({ items: [{ ...cancelled, cancelledByEvent: 'false' }], pagination }).success, false);
});
test('public create and verified lookup remain independent of staff cookies', async t => {
  const calls: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls.push(init);
    if (calls.length === 1) return Response.json({ booking: row, accessToken: 'grant', expiresAt: at, deliveryStatus: 'UNCERTAIN' });
    return Response.json({ items: [row], pagination });
  });
  const intent = { ...input, email: 'guest@example.com' };
  const receipt = await createOnline(7, intent, 'challenge', '012345');
  assert.equal(receipt.deliveryStatus, 'UNCERTAIN');
  await guestBookingActions(receipt.accessToken).list(1, 10, new AbortController().signal);
  assert.deepEqual(JSON.parse(String(calls[0].body)), { ...intent, challenge: 'challenge', code: '012345' });
  assert.deepEqual(calls.map(call => call.credentials), ['omit', 'omit']);
  assert.equal(new Headers(calls[0].headers).get('authorization'), null);
  assert.equal(new Headers(calls[1].headers).get('authorization'), 'Bearer grant');
});
test('staff cancellation sends the reason and accepts the common cancellation receipt', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.endsWith('/programs/7/bookings/cancel'));
    assert.equal(init.credentials, 'include');
    assert.deepEqual(JSON.parse(String(init.body)), { bookingCode: row.bookingCode, reason: 'Guest request', expectedSessionId: sessionId });
    return Response.json({ ...row, status: 'CANCELLED' });
  });
  assert.equal((await staffBookingActions(7, sessionId).cancel(row.bookingCode, 'Guest request')).status, 'CANCELLED');
});

test('only staff resends bind the reviewed session and both accept a delivery-only response', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.endsWith('/resend'));
    const expected = init.credentials === 'include' ? { expectedSessionId: sessionId } : {};
    assert.deepEqual(JSON.parse(String(init.body)), { bookingCode: row.bookingCode, ...expected });
    return Response.json({ deliveryStatus: 'SENT' });
  });
  for (const api of [guestBookingActions('grant'), staffBookingActions(7, sessionId)]) {
    assert.equal((await api.resend(row.bookingCode)).deliveryStatus, 'SENT');
  }
});

test('creation uses the original guest challenge and strict assisted booking payload', async t => {
  const online = { action: 'CREATE', programId: 7, booking: { ...input, email: 'guest@example.com' } } as const;
  const assisted = { ...input, guestConfirmed: true } as const;
  const challenge = { challenge: 'verification', expiresAt: at };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/verification/request')) {
      assert.deepEqual(JSON.parse(String(init.body)), online);
      return Response.json(challenge);
    }
    assert.ok(url.endsWith('/programs/7/bookings'));
    assert.deepEqual(JSON.parse(String(init.body)), { ...assisted, expectedSessionId: sessionId });
    return Response.json({ booking: { ...row, bookingId: 123, contactName: 'Guest', email: null, phone: input.phone, notes: null }, deliveryStatus: 'NO_EMAIL' });
  });
  assert.deepEqual(await requestCode(online), challenge);
  assert.equal((await staffBookingActions(7, sessionId).create(assisted)).deliveryStatus, 'NO_EMAIL');
});

test('staff lookup sends the reviewed session with its criteria and abort signal', async t => {
  const search = { by: 'CODE', value: row.bookingCode } as const;
  const { signal } = new AbortController();
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.endsWith('/programs/7/bookings/lookup'));
    assert.equal(init.signal, signal);
    assert.equal(init.credentials, 'include');
    assert.deepEqual(JSON.parse(String(init.body)), { search, page: 1, pageSize: 10, expectedSessionId: sessionId });
    return Response.json({ items: [], pagination });
  });
  await staffBookingActions(7, sessionId).list(search, 1, 10, signal);
});

test('staff booking requests require a reviewed server session before dispatch', async t => {
  const transport = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected request'); });
  const api = staffBookingActions(7, undefined);
  await assert.rejects(api.create({ ...input, guestConfirmed: true }), { code: 'STAFF_SESSION_CHECK' });
  await assert.rejects(api.list({ by: 'CODE', value: row.bookingCode }, 1, 10, new AbortController().signal),
    { code: 'STAFF_SESSION_CHECK' });
  await assert.rejects(api.cancel(row.bookingCode, 'Guest request'), { code: 'STAFF_SESSION_CHECK' });
  await assert.rejects(api.resend(row.bookingCode), { code: 'STAFF_SESSION_CHECK' });
  assert.equal(transport.mock.callCount(), 0);
});

test('a remounted resend cannot replace a live attempt and can retry an unresolved one after settlement', async t => {
  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  }) });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  const key = 'cafeinn.booking.resend.guest.SK-000123';
  const receipt = Promise.withResolvers<void>();
  const first = withResendAttempt(key, 'first', null, async () => {
    await receipt.promise;
    finishAttempt(key, 'first');
  });
  assert.equal(isResending(key), true);
  const secondSend = t.mock.fn(async () => {});
  await assert.rejects(withResendAttempt(key, 'second', readAttempt(key), secondSend), { code: 'BOOKING_ATTEMPT_PENDING' });
  assert.equal(secondSend.mock.callCount(), 0);
  receipt.resolve();
  await first;
  assert.equal(isResending(key), false);
  assert.equal(readAttempt(key), null);

  await assert.rejects(withResendAttempt(key, 'lost', null, async () => { throw new Error('Lost response'); }));
  assert.equal(isResending(key), false);
  assert.equal(readAttempt(key), 'lost');
  await withResendAttempt(key, 'retry', 'lost', async () => finishAttempt(key, 'retry'));
  assert.equal(readAttempt(key), null);
});
