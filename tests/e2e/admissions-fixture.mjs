import assert from 'node:assert/strict';

const ok = json => ({ status: 200, json });
const reject = (status, code) => ({ status, json: { error: { code } } });
const pageOf = (rows, page, pageSize) => ({
  items: rows.slice((page - 1) * pageSize, page * pageSize),
  pagination: { page, pageSize, totalItems: rows.length, totalPages: Math.ceil(rows.length / pageSize) },
});
const sortedKeys = object => Object.keys(object).sort();
const iso = time => new Date(time).toISOString();

export function admissionFixture() {
  const start = Date.now();
  const opensAt = iso(start + 300_000);
  const startsAt = iso(Date.parse(opensAt) + 900_000);
  const endsAt = iso(Date.parse(startsAt) + 3_600_000);
  const program = { id: 7, areaId: 2, revision: 1, name: 'Acoustic Friday', kind: 'SPECIAL', status: 'PUBLISHED',
    description: 'Acoustic session', startsAt, endsAt, publicationState: 'PUBLISHED', bookingAllowed: false,
    coverImageUrl: null, recurringBatchId: null, publishedScheduleVersionId: 31, createdAt: iso(start), updatedAt: iso(start),
    specialEvent: { capacityLimit: 12, surchargePerPerson: 50000, registrationDeadline: opensAt,
      cancellationDeadline: opensAt, holdMinutes: 30, holdUntil: iso(Date.parse(endsAt) - 300_000) } };
  const booking = { bookingId: 42, bookingCode: 'SK-000042', channel: 'STAFF_ASSISTED', contactName: 'Linh Nguyen',
    phone: '0901111222', email: 'linh@example.test', notes: null, program, status: 'HELD', guestCount: 5,
    arrivedGuestCount: 0, heldGuestCount: 5, surchargePerPerson: 50000, holdUntil: program.specialEvent.holdUntil,
    cancellationDeadline: opensAt, createdAt: iso(start), canCancel: false, cancellationReason: null, deliveryStatus: 'SENT' };
  const state = { start, opensAt, endsAt, booking, program, staffId: 4, sessionId: crypto.randomUUID(), permissions: ['events.manage'], reason: 'EVENT_ADMISSION_CLOSED',
    price: 50000, capacity: 12, extraBooking: null, loseReceipt: false, failContext: false, deny: false,
    rejectNext: null, denyTable: false, tableReads: 0, writes: [], rows: [] };
  const ledger = new Map();
  let serial = 0;
  function counts() {
    const arrived = state.rows.reduce((total, row) => total + row.arrivedGuestCount, 0);
    const held = booking.heldGuestCount + (state.extraBooking?.heldGuestCount ?? 0);
    return { arrived, held, remaining: Math.max(0, state.capacity - arrived - held) };
  }
  function record(suffix, body) {
    state.writes.push(structuredClone(body));
    assert.match(body.operationId, /^[0-9a-f-]{36}$/);
    assert.equal(body.guestConfirmed, true);
    assert.ok(Number.isInteger(body.guestCount) && body.guestCount > 0);
    const common = ['expectedSessionId', 'operationId', 'guestConfirmed', 'guestCount', 'expectedSurchargePerPerson'];
    assert.equal(body.expectedSessionId, state.sessionId);
    if ('diningTableId' in body) common.push('diningTableId');
    const booked = suffix === '/bookings', direct = suffix === '/walk-ins';
    let fields = ['source', 'expectedArrivedGuestCount'];
    if (direct) fields = ['source','phone','contactName','newGuestsConfirmed'];
    if (booked) fields = ['bookingCode','bookingContact','expectedArrivedGuestCount', ...('representativeName' in body ? ['representativeName'] : [])];
    assert.deepEqual(sortedKeys(body), [...common, ...fields].sort());
    const prior = ledger.get(body.operationId);
    if (state.rejectNext) {
      const code = state.rejectNext;
      state.rejectNext = null;
      return reject(code === 'EVENT_ADMISSION_TABLE_OUTSIDE_AREA' ? 422 : 409, code);
    }
    if (prior) {
      assert.deepEqual({ body, suffix, actor: state.staffId }, prior.intent);
      return ok({ ...prior.receipt, replayed: true });
    }
    if (state.reason) return reject(409, state.reason);
    if (body.expectedSurchargePerPerson !== state.price) return reject(409, 'EVENT_SURCHARGE_CHANGED');
    if (booked) {
      assert.equal(body.bookingCode, booking.bookingCode);
      assert.deepEqual(sortedKeys(body.bookingContact), ['type','value']);
      const expected = body.bookingContact.type === 'EMAIL' ? booking.email : booking.phone;
      if (body.bookingContact.value !== expected) return reject(422, 'BOOKING_CONTACT_MISMATCH');
      assert.equal(body.expectedArrivedGuestCount, booking.arrivedGuestCount);
      assert.ok(body.guestCount <= booking.heldGuestCount);
    } else {
      assert.ok(['WALK_IN','ALREADY_SEATED'].includes(body.source));
      if (direct && body.phone === booking.phone && booking.heldGuestCount > 0) return reject(409, 'DIRECT_ADMISSION_ACTIVE_BOOKING');
      if (direct && body.phone === booking.phone && !body.newGuestsConfirmed) return reject(409, 'DIRECT_ADMISSION_CONFIRM_NEW_GUESTS');
      if (body.guestCount > counts().remaining) return reject(409, 'EVENT_CAPACITY_EXCEEDED');
    }
    const attendanceId = booked ? 41 : direct ? 50 + serial : Number(suffix.split('/')[1]);
    let row = state.rows.find(item => item.attendanceId === attendanceId);
    if (!booked && !direct) { assert.ok(row); assert.equal(body.expectedArrivedGuestCount, row.arrivedGuestCount); }
    if (!row) {
      row = { attendanceId, bookingCode: booked ? booking.bookingCode : null, contactName: booked ? booking.contactName : body.contactName,
        phone: booked ? booking.phone : body.phone, createdAt: startsAt, arrivedGuestCount: 0, checkIns: [] };
      state.rows.unshift(row);
    }
    const n = ++serial, amount = body.guestCount * state.price;
    if (booked) {
      booking.arrivedGuestCount += body.guestCount; booking.heldGuestCount -= body.guestCount;
      booking.status = booking.heldGuestCount ? 'PARTIALLY_ARRIVED' : 'ARRIVED';
    }
    row.arrivedGuestCount += body.guestCount;
    row.checkIns.push({ id: n, guestCount: body.guestCount, createdAt: startsAt,
      metadata: { source: booked ? 'BOOKING' : body.source, employeeId: state.staffId,
        representativeName: body.representativeName ?? null, diningTableId: body.diningTableId ?? null },
      surcharge: { id: n + 100, unitPrice: state.price, amount, orderId: null, collectedAmount: 0, remainingAmount: amount } });
    const receipt = { attendanceId, checkInId: n, surchargeId: n + 100, guestCount: body.guestCount,
      unitPrice: state.price, amount, bookingCode: row.bookingCode, bookingStatus: booked ? booking.status : null,
      bookingArrivedGuestCount: booked ? booking.arrivedGuestCount : null, bookingHeldGuestCount: booked ? booking.heldGuestCount : null,
      createdAt: startsAt, replayed: false, ...counts() };
    ledger.set(body.operationId, { intent: { body, suffix, actor: state.staffId }, receipt });
    if (state.loseReceipt) { state.loseReceipt = false; state.failContext = true; return reject(504, 'TIMEOUT'); }
    return { status: 201, json: receipt };
  }
  const archived = { ...program, id: 8, name: 'Winter archive', status: 'CANCELLED', publicationState: 'CANCELLED' };
  const archiveRows = Array.from({ length: 11 }, (_, i) => ({ attendanceId: 100 + i, contactName: 'Archive guest ' + i, phone: null,
    bookingCode: null, createdAt: opensAt, arrivedGuestCount: 1, checkIns: [{ id: 200 + i, guestCount: 1, createdAt: opensAt, metadata: null, surcharge: null }] }));
  function handle(url, method, body) {
    const path = url.pathname.slice('/api/v1'.length);
    const params = url.searchParams;
    const page = Number(params.get('page') ?? 1), size = Number(params.get('pageSize') ?? 10);
    if (method === 'GET' && path === '/auth/session') return ok({ id: state.staffId, sessionId: state.sessionId,
      fullName: 'Reception ' + state.staffId, roles: ['EVENT_STAFF'], permissions: state.permissions });
    if (method === 'GET' && path === '/programs') {
      assert.equal(params.get('kind'), 'SPECIAL');
      return ok(pageOf([program, archived].filter(p => p.name.includes(params.get('search') ?? '')), page, size));
    }
    if (method === 'GET' && path === '/programs/7') return ok(program);
    if (method === 'GET' && path === '/programs/8') return ok(archived);
    if (method === 'GET' && path === '/tables') {
      if (state.denyTable) return reject(403, 'FORBIDDEN');
      assert.ok(state.permissions.includes('tables.manage')); state.tableReads++;
      assert.equal(params.get('areaId'), '2'); assert.equal(params.get('status'), 'ACTIVE');
      return ok(pageOf([{ id: 15, code: 'A15', areaId: 2, areaName: 'Acoustic', areaStatus: 'ACTIVE', seats: 4,
        status: 'ACTIVE', occupancy: 'VACANT', createdAt: opensAt, updatedAt: opensAt }], page, size));
    }
    if (path === '/programs/7/bookings/lookup' && method === 'POST') {
      assert.equal(body.expectedSessionId, state.sessionId);
      assert.equal(body.search.by, 'CODE');
      return ok(pageOf([booking, state.extraBooking].filter(row => row?.bookingCode === body.search.value), body.page, body.pageSize));
    }
    const admissions = /^\/programs\/(7|8)\/admissions(.*)$/.exec(path);
    assert.ok(admissions, 'Unexpected request ' + method + ' ' + path);
    if (state.deny) return reject(403, 'FORBIDDEN');
    const historical = admissions[1] === '8', suffix = admissions[2];
    if (method === 'POST') { assert.ok(!historical); return record(suffix, body); }
    assert.equal(method, 'GET');
    if (suffix === '/context') {
      if (!historical && state.readDenial) return reject(state.readDenial, state.readDenial === 401 ? 'SESSION_REQUIRED' : 'FORBIDDEN');
      if (state.failContext) return reject(503, 'READ_FAILED');
      const reason = historical ? 'EVENT_ADMISSION_CLOSED' : state.reason;
      return ok({ programId: Number(admissions[1]), opensAt, closesAt: endsAt, canAdmit: !reason, reason,
        capacity: state.capacity, surchargePerPerson: state.price, ...counts() });
    }
    const rows = historical ? archiveRows : state.rows;
    if (suffix === '') {
      const search = params.get('search') ?? '';
      return ok(pageOf(rows.filter(row => [row.contactName, row.bookingCode, row.phone].some(value => value?.includes(search))), page, size));
    }
    const row = rows.find(item => suffix === '/' + item.attendanceId);
    assert.ok(row, 'Unexpected attendance detail ' + path);
    return ok(row);
  }
  return { state, handle };
}
