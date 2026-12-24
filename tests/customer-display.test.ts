import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { resetFixtureBackend } = await import('../src/features/room-bookings/api/fixture-backend.ts');
const { getServiceContexts } = await import('../src/features/orders/api/orders.api.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const api = await import('../src/features/payments/api/payments.api.ts');
const display = await import('../src/features/payments/customer-display.ts');
const { customerDisplaySnapshotSchema } = await import('../src/features/payments/schemas/customer-display.schema.ts');
type LivePaymentSources = import('../src/features/payments/schemas/payment-live.schema.ts').LivePaymentSources;
type LiveOrder = import('../src/features/orders/schemas/order-live.schema.ts').LiveOrder;

const today = '2026-12-05';
const at = (time: string) => toInstant(today, parseTime(time));
// A translator that echoes the key and its values, so the tests see what was asked for.
const t = (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key);

/** Every key and string value at any depth of a snapshot. */
function walk(value: unknown, out: { keys: string[]; strings: string[] } = { keys: [], strings: [] }) {
  if (Array.isArray(value)) value.forEach((item) => walk(item, out));
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) { out.keys.push(key); walk(child, out); }
  } else if (typeof value === 'string') out.strings.push(value);
  return out;
}

const staffOnlyKeys = ['shift', 'staff', 'paymentCode', 'bankReference', 'reconciliationReason', 'reason', 'cashReceived', 'change', 'reportedAmount', 'activePayment', 'lastPayment', 'allowedActions', 'blockers', 'paid', 'due', 'actions', 'action'];

function assertCustomerSafe(snapshot: unknown) {
  const { keys } = walk(snapshot);
  for (const key of staffOnlyKeys) assert.ok(!keys.includes(key), `snapshot has staff-only field ${key}`);
  // Codes of collections, shifts and bank transactions may only appear inside the transfer content.
  const outsideQr = walk({ ...(snapshot as object), qr: null }).strings;
  assert.ok(!outsideQr.some((text) => /\bGD\d{3}\b|\bFT\d{6}\b|Ca \d{2}/.test(text)), outsideQr.join(' | '));
  assert.deepEqual(customerDisplaySnapshotSchema.parse(snapshot), snapshot);
}

async function seeded() {
  resetFixtureBackend(() => new Date(at('10:10')));
  const contexts = await getServiceContexts();
  const open = (code: string) => contexts.tables.find((table) => table.code === code)!.openOrder!.id;
  return { b01: open('B01'), b08: open('B08') };
}

test('CD2: idle without an order, then the order by state and method', async () => {
  const { b01 } = await seeded();
  assert.deepEqual(display.buildSnapshot({ summary: undefined, method: 'CASH', qr: null, t }), display.idleSnapshot);
  const summary = await api.getPaymentSummary(b01);

  const cash = display.buildSnapshot({ summary, method: 'CASH', qr: null, t });
  assert.equal(cash.state, 'UNPAID');
  assert.equal(cash.method, 'CASH');
  assert.equal(cash.qr, null);
  assert.equal(cash.order?.location, 'display.table {"code":"B01"}');
  assert.equal(cash.total, summary.amounts.total);
  assert.equal(cash.lines.length, summary.items.length);
  assert.equal(cash.lines[0].notes, summary.items[0].notes);
  assert.deepEqual(cash.extras.map((extra) => extra.amount), summary.surcharges.map((surcharge) => surcharge.amount));
  assertCustomerSafe(cash);

  const beforeQr = display.buildSnapshot({ summary, method: 'BANK_TRANSFER', qr: null, t });
  assert.deepEqual([beforeQr.state, beforeQr.method, beforeQr.qr], ['UNPAID', 'BANK_TRANSFER', null]);

  const { qr, summary: waiting } = await api.requestQr(b01, { expectedAmount: summary.amounts.due, requestId: 'display-qr' });
  const pending = display.buildSnapshot({ summary: waiting, method: 'CASH', qr, t });
  assert.equal(pending.state, 'AWAITING_BANK');
  assert.equal(pending.method, 'BANK_TRANSFER');
  assert.deepEqual(pending.qr, { imageDataUrl: qr.imageDataUrl, transferContent: qr.transferContent, amount: qr.amount });
  assertCustomerSafe(pending);

  await api.simulateBankEvent(b01, 'EXACT');
  const paid = display.buildSnapshot({ summary: await api.getPaymentSummary(b01), method: 'BANK_TRANSFER', qr, t });
  assert.deepEqual([paid.state, paid.qr], ['PAID', null]);
  assertCustomerSafe(paid);
});

test('CD3: reconciliation shows the order without its reason, collection or cash fields', async () => {
  const { b08 } = await seeded();
  const summary = await api.getPaymentSummary(b08);
  assert.equal(summary.paymentState, 'NEEDS_RECONCILIATION');
  const snapshot = display.buildSnapshot({ summary, method: 'CASH', qr: null, t });
  assert.equal(snapshot.state, 'NEEDS_RECONCILIATION');
  assert.equal(display.displayStateKey(snapshot.state), 'display.state.NEEDS_RECONCILIATION');
  assertCustomerSafe(snapshot);
});

test('room rows become extras with the room and its time; takeaway has its own location', async () => {
  await seeded();
  // The seeded checked-out rental of BL-057 (P04) carries its room charge; a takeaway is seeded too.
  const seen = { room: 0, takeaway: 0 };
  for (let id = 1; id <= 12; id++) {
    const summary = await api.getPaymentSummary(id).catch(() => null);
    if (!summary) continue;
    const snapshot = display.buildSnapshot({ summary, method: 'CASH', qr: null, t });
    if (summary.roomCharges.length) {
      seen.room += 1;
      const room = summary.roomCharges[0];
      assert.equal(snapshot.extras.at(-1)?.label, 'display.roomService');
      assert.match(snapshot.extras.at(-1)?.detail ?? '', new RegExp(`^${room.room.name}\n\\d{2}:\\d{2}–\\d{2}:\\d{2}$`));
      assert.equal(snapshot.order?.location, room.room.name);
    }
    if (summary.order.serviceType === 'TAKEAWAY') seen.takeaway += 1;
    if (summary.order.serviceType === 'TAKEAWAY') assert.equal(snapshot.order?.location, 'display.takeaway');
    if (summary.paymentState === 'CANCELLED') assert.deepEqual(snapshot, display.idleSnapshot);
    assertCustomerSafe(snapshot);
  }
  assert.ok(seen.room > 0 && seen.takeaway > 0, JSON.stringify(seen));
});

test('CD1: window messages are parsed and contain data only', () => {
  assert.equal(display.parseDisplayMessage({ type: 'request' })?.type, 'request');
  assert.equal(display.parseDisplayMessage({ type: 'snapshot', snapshot: display.idleSnapshot })?.type, 'snapshot');
  assert.equal(display.parseDisplayMessage({ type: 'collect' }), null);
  assert.equal(display.parseDisplayMessage({ type: 'snapshot', snapshot: { ...display.idleSnapshot, version: 2 } }), null);
  assert.equal(display.parseDisplayMessage({ type: 'snapshot', snapshot: { ...display.idleSnapshot, action: 'PAY' } }), null);
  assert.equal(display.parseDisplayMessage({ type: 'snapshot', snapshot: { ...display.idleSnapshot, shift: { code: 'Ca 01' } } }), null);
  assert.equal(display.parseDisplayMessage('snapshot'), null);
  assert.equal(display.parseDisplayMessage(null), null);
  assert.equal(display.parseDisplayMessage({ type: 'snapshot', snapshot: { ...display.idleSnapshot, qr: { imageDataUrl: 'javascript:alert(1)', transferContent: 'x', amount: 1 } } }), null);

});

test('live displays publish matching order lines without staff notes and fall back to source totals', () => {
  const totals = { amount: 30_000, collectedAmount: 0, refundedAmount: 0, dueAmount: 30_000 };
  const data: LivePaymentSources = {
    orderId: 21, orderCode: 'DH021', serviceType: 'TAKEAWAY', status: 'OPEN', currency: 'VND',
    totalAmount: 30_000, collectedAmount: 0, refundedAmount: 0, dueAmount: 30_000,
    sources: { items: { source: 'ORDER_ITEMS', orderId: 21, ...totals }, roomRentals: [], eventSurcharges: [] },
    qrIntent: null, reconciliationTransactions: [],
  };
  const line = {
    id: 1, menuItemId: 1, menuItemName: 'Espresso', quantity: 2, preparedQuantity: 0, cancelledQuantity: 1,
    remainingQuantity: 1, status: 'PENDING', unitPrice: 30_000, lineTotal: 30_000,
    notes: 'Internal preparation note', createdAt: at('10:00'),
  } as const;
  const detail: LiveOrder = {
    id: 21, code: 'DH021', serviceType: 'TAKEAWAY', status: 'OPEN', diningTableId: null,
    roomRentalId: null, createdInShiftId: 1, createdAt: at('10:00'), updatedAt: at('10:00'),
    itemsAmount: 30_000, surchargeAmount: 0, roomCharge: 0, totalAmount: 30_000, paidAmount: 0,
    refundedAmount: 0, dueAmount: 30_000, surcharges: [], roomCharges: [],
    items: [line, { ...line, id: 2, cancelledQuantity: 2, remainingQuantity: 0, status: 'CANCELLED', lineTotal: 0 }],
  };
  const snapshot = display.buildLiveSnapshot({ data, detail, state: 'UNPAID', qr: null, t });
  assert.deepEqual(snapshot.lines, [{ name: 'Espresso', notes: null, quantity: 1, unitPrice: 30_000, amount: 30_000 }]);
  assert.deepEqual(snapshot.extras, []);
  assertCustomerSafe(snapshot);

  const stale = display.buildLiveSnapshot({ data, detail: { ...detail, itemsAmount: 60_000 }, state: 'UNPAID', qr: null, t });
  assert.deepEqual(stale.lines, []);
  assert.deepEqual(stale.extras, [{ label: 'live.items', detail: null, amount: 30_000 }]);
  assert.equal(stale.total, data.totalAmount);
});

test('CD2: the display follows its own BH05 across reload and ignores a second tab', () => {
  const latest = { ...display.idleSnapshot, state: 'UNPAID' as const, order: { code: 'DH001', location: 'Bàn B01' }, total: 175_000, method: 'CASH' as const };
  const origin = 'https://cafeinn.example';
  const page = Object.assign(new EventTarget(), { location: { origin } });
  const duplicate = Object.assign(new EventTarget(), { location: { origin } });
  const received: unknown[] = [];
  const screen = {
    opener: page, closed: false, focus() {},
    postMessage(data: unknown, targetOrigin: string) { assert.equal(targetOrigin, origin); received.push(data); },
  };
  const request = (target: EventTarget) => target.dispatchEvent(
    Object.assign(new Event('message'), { origin, source: screen, data: { type: 'request' } }),
  );
  const publisher = display.createDisplayPublisher(page as unknown as Window);
  const other = display.createDisplayPublisher(duplicate as unknown as Window);
  publisher.publish(latest);
  request(page);
  assert.deepEqual(received.at(-1), { type: 'snapshot', snapshot: latest });
  page.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(received.at(-1), { type: 'snapshot', snapshot: display.idleSnapshot });
  page.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(received.at(-1), { type: 'snapshot', snapshot: latest });
  publisher.dispose();
  const count = received.length;
  request(duplicate);
  other.publish({ ...latest, order: { code: 'DH002', location: 'Bàn B04' } });
  assert.equal(received.length, count);
  const reloaded = display.createDisplayPublisher(page as unknown as Window);
  reloaded.publish(latest);
  request(page);
  assert.deepEqual(received.at(-1), { type: 'snapshot', snapshot: latest });
  reloaded.dispose();
  other.dispose();
});

test('a customer display URL carries only the selected BH05 source', () => {
  const source = crypto.randomUUID();
  const route = new URL(display.customerDisplayPath(source), 'https://cafeinn.example');
  assert.equal(route.pathname, '/customer-display');
  assert.equal(route.search, '');
  assert.equal(display.customerDisplaySource(route.hash), source);
  assert.equal(display.customerDisplaySource(''), null);
  assert.equal(display.customerDisplaySource('#DH001'), null);
});

test('display rows get content keys: unique when content repeats, kept when another row goes away', () => {
  const rows = [{ name: 'Cà phê sữa' }, { name: 'Trà đào' }, { name: 'Cà phê sữa' }];
  const keys = display.contentKeys(rows, (row) => row.name);
  assert.deepEqual(keys, ['Cà phê sữa#1', 'Trà đào#1', 'Cà phê sữa#2']);
  assert.deepEqual(display.contentKeys(rows.slice(1), (row) => row.name), ['Trà đào#1', 'Cà phê sữa#1']);
  assert.equal(new Set(keys).size, keys.length);
});
