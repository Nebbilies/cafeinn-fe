import assert from 'node:assert/strict';
import test from 'node:test';

const view = await import('../src/features/refunds/refund-view.ts');

// Pure view model of the refund screens (docs/refunds-and-shifts.md, Behavior "Requesting a
// refund", D15, D20). Amounts and permissions come from the server; the view only adds up the
// chosen units for the label and explains why a button is disabled.

const itemsSource = {
  allocationId: 1, paymentId: 1, kind: 'ITEMS' as const, label: 'Tiền món', collected: 115_000, refunded: 0, held: 35_000, refundable: 80_000,
  items: [
    { orderItemId: 1, name: 'Cà phê sữa', unitPrice: 35_000, preparedAvailable: 1, unpreparedAvailable: 0 },
    { orderItemId: 2, name: 'Trà đào', unitPrice: 45_000, preparedAvailable: 0, unpreparedAvailable: 1 },
  ],
};
const surcharge = { ...itemsSource, allocationId: 2, kind: 'SURCHARGE' as const, label: 'Acoustic', collected: 60_000, held: 0, refundable: 60_000, items: [] };
const form = (overrides: Partial<Parameters<typeof view.requestState>[0]> = {}) => ({
  source: itemsSource, mode: 'items' as const, choices: [], amount: null, reason: 'Khách phàn nàn', canRequest: true, ...overrides,
});

test('D15/D20 status labels: "Chờ xử lý" for a refund in progress and for FAILED, never for REJECTED', () => {
  const key = (status: Parameters<typeof view.refundStatusView>[0]['status'], processing: boolean) => view.refundStatusView({ status, processing });
  assert.equal(key('PENDING_APPROVAL', false).key, 'status.PENDING_APPROVAL');
  assert.equal(key('APPROVED', false).key, 'status.APPROVED');
  assert.deepEqual([key('APPROVED', true).key, key('APPROVED', true).noteKey], ['status.PROCESSING', 'status.notes.PENDING']);
  assert.deepEqual([key('FAILED', true).key, key('FAILED', true).noteKey], ['status.PROCESSING', 'status.notes.FAILED']);
  assert.deepEqual([key('REJECTED', false).key, key('REJECTED', false).noteKey], ['status.REJECTED', null]);
  assert.equal(key('COMPLETED', false).key, 'status.COMPLETED');
});

test('F5 the amount of chosen units comes from their unit prices; nothing chosen is 0', () => {
  assert.equal(view.amountFromItems(itemsSource.items, []), 0);
  assert.equal(view.amountFromItems(itemsSource.items, [{ orderItemId: 1, preparedQuantity: 1, unpreparedQuantity: 0 }, { orderItemId: 2, preparedQuantity: 0, unpreparedQuantity: 1 }]), 80_000);
  assert.deepEqual(view.chosenItems([{ orderItemId: 1, preparedQuantity: 0, unpreparedQuantity: 0 }, { orderItemId: 2, preparedQuantity: 0, unpreparedQuantity: 1 }]), [{ orderItemId: 2, preparedQuantity: 0, unpreparedQuantity: 1 }]);
});

test('the request button explains why it is disabled, in order, and repeats the amount', () => {
  const state = (overrides: Partial<Parameters<typeof view.requestState>[0]>) => view.requestState(form(overrides));
  assert.equal(state({ canRequest: false }).reasonKey, 'request.reasons.noPermission');
  assert.equal(state({ source: null }).reasonKey, 'request.reasons.chooseSource');
  assert.equal(state({ source: { ...surcharge, refundable: 0 } }).reasonKey, 'request.reasons.nothingLeft');
  assert.equal(state({}).reasonKey, 'request.reasons.chooseItems');
  assert.equal(state({ choices: [{ orderItemId: 1, preparedQuantity: 2, unpreparedQuantity: 0 }] }).reasonKey, 'request.reasons.itemsUnavailable');
  for (const amount of [null, 0, -1, 1.5]) assert.equal(state({ source: surcharge, mode: 'amount', amount }).reasonKey, 'request.reasons.enterAmount');
  assert.equal(state({ source: surcharge, mode: 'amount', amount: 60_001 }).reasonKey, 'request.reasons.amountTooHigh');
  assert.equal(state({ mode: 'amount', amount: 80_001 }).reasonKey, 'request.reasons.amountTooHigh'); // "Số tiền khác"
  assert.equal(state({ source: surcharge, mode: 'amount', amount: 1_000, reason: '  ' }).reasonKey, 'request.reasons.reasonRequired');
  assert.equal(state({ source: surcharge, mode: 'amount', amount: 1_000, reason: 'x'.repeat(256) }).reasonKey, 'request.reasons.reasonTooLong');
  assert.deepEqual(state({ choices: [{ orderItemId: 2, preparedQuantity: 0, unpreparedQuantity: 1 }] }), { amount: 45_000, disabled: false, reasonKey: null });
  assert.deepEqual(state({ source: surcharge, mode: 'amount', amount: 60_000 }), { amount: 60_000, disabled: false, reasonKey: null });
  // A source other than items has no unit choice: its form is always an amount.
  assert.equal(view.formMode(surcharge, 'items'), 'amount');
  assert.equal(view.formMode(itemsSource, 'amount'), 'amount');
  assert.equal(view.formMode(itemsSource, 'items'), 'items');
});

test('F20 a collection request has a fixed amount: only the permission and the reason can stop it', () => {
  assert.equal(view.collectionAmount({ amount: 115_000, reportedAmount: 100_000 }), 100_000);
  assert.equal(view.collectionAmount({ amount: 40_000, reportedAmount: null }), 40_000);
  assert.deepEqual(view.collectionRequestState({ amount: 100_000, reason: 'Sai số tiền', canRequest: true }), { amount: 100_000, disabled: false, reasonKey: null });
  assert.equal(view.collectionRequestState({ amount: 100_000, reason: '', canRequest: true }).reasonKey, 'request.reasons.reasonRequired');
  assert.equal(view.collectionRequestState({ amount: 100_000, reason: 'x', canRequest: false }).reasonKey, 'request.reasons.noPermission');
});

test('F1 the entry button needs refunds.request', () => {
  assert.deepEqual(view.refundEntryState(['refunds.request']), { disabled: false, reasonKey: null });
  assert.deepEqual(view.refundEntryState(['sales.manage']), { disabled: true, reasonKey: 'request.reasons.noPermission' });
  assert.deepEqual(view.refundEntryState(undefined), { disabled: true, reasonKey: 'request.reasons.noPermission' });
});

test('list filters read and write the URL; defaults are left out and invalid values fall back', () => {
  const params = (query: string) => new URLSearchParams(query);
  assert.deepEqual(view.refundFiltersFromUrl(params(''), 'PENDING_APPROVAL'), { status: 'PENDING_APPROVAL', search: '', page: 1, request: null });
  assert.deepEqual(view.refundFiltersFromUrl(params('status=PROCESSING&search=YC0&page=3&request=7'), 'ALL'), { status: 'PROCESSING', search: 'YC0', page: 3, request: 7 });
  assert.deepEqual(view.refundFiltersFromUrl(params('status=CANCELLED&page=-2&request=x'), 'ALL'), { status: 'ALL', search: '', page: 1, request: null });
  assert.equal(view.refundFiltersToUrl({ status: 'PENDING_APPROVAL', search: '', page: 1, request: null }, 'PENDING_APPROVAL'), '');
  assert.equal(view.refundFiltersToUrl({ status: 'ALL', search: ' YC01 ', page: 2, request: 4 }, 'PENDING_APPROVAL'), 'status=ALL&search=YC01&page=2&request=4');
});

test('execution offers both methods with the original one first; the net amount never goes below 0', () => {
  assert.deepEqual(view.executionChoices({ payment: { method: 'BANK_TRANSFER' } }), { methods: ['CASH', 'BANK_TRANSFER'], defaultMethod: 'BANK_TRANSFER' });
  assert.deepEqual(view.executionChoices({ payment: { method: 'CASH' } }).defaultMethod, 'CASH');
  assert.equal(view.netAmount(175_000, 20_000), 155_000);
  assert.equal(view.netAmount(10_000, 20_000), 0);
  assert.equal(view.sourceKindKey('ROOM_CHARGE'), 'sources.ROOM_CHARGE');
});

test('AD05 decisions follow the server\'s actions; the requester sees why both buttons are disabled', () => {
  const request = { status: 'PENDING_APPROVAL' as const, requestedBy: { id: 3, name: 'Đỗ Minh Khôi' }, allowedActions: [] as ('APPROVE' | 'REJECT' | 'WITHDRAW' | 'EXECUTE' | 'RECORD_RESULT')[] };
  assert.deepEqual(view.decisionState(request, 3), { approve: false, reject: false, withdraw: false, ownRequest: true });
  assert.deepEqual(view.decisionState({ ...request, allowedActions: ['APPROVE', 'REJECT'] }, 9), { approve: true, reject: true, withdraw: false, ownRequest: false });
  assert.deepEqual(view.decisionState({ ...request, status: 'APPROVED', allowedActions: ['WITHDRAW', 'EXECUTE'] }, 9), { approve: false, reject: false, withdraw: true, ownRequest: false });
  assert.equal(view.decisionState({ ...request, status: 'APPROVED' }, 3).ownRequest, false); // only a pending request is "own" for the label
  assert.equal(view.basisError(' '), 'decision.basisRequired');
  assert.equal(view.basisError('x'.repeat(256)), 'decision.basisTooLong');
  assert.equal(view.basisError('Đúng quy định'), null);
});

test('F12 a successful transfer needs a bank reference of 1–50 characters', () => {
  assert.equal(view.bankReferenceError(''), 'result.bankReferenceRequired');
  assert.equal(view.bankReferenceError('x'.repeat(51)), 'result.bankReferenceTooLong');
  assert.equal(view.bankReferenceError(' FT-1 '), null);
});

test('times show as Vietnam clock time with the date', () => {
  assert.equal(view.formatRefundTime('2026-12-16T03:05:00.000Z'), '10:05 16/12/2026');
});

test('source text comes from the kind; the server label only adds a name for a surcharge or a room charge', () => {
  assert.deepEqual(view.sourceView({ kind: 'ITEMS', label: 'Tiền món' }), { key: 'sources.ITEMS', detail: null });
  assert.deepEqual(view.sourceView({ kind: 'COLLECTION', label: 'GD008' }), { key: 'sources.COLLECTION', detail: null });
  assert.deepEqual(view.sourceView({ kind: 'SURCHARGE', label: 'Acoustic' }), { key: 'sources.SURCHARGE', detail: 'Acoustic' });
  assert.deepEqual(view.sourceView({ kind: 'ROOM_CHARGE', label: 'P01 · Phòng Mộc' }), { key: 'sources.ROOM_CHARGE', detail: 'P01 · Phòng Mộc' });
  assert.deepEqual(view.sourceView({ kind: 'ROOM_CHARGE', label: '  ' }), { key: 'sources.ROOM_CHARGE', detail: null });
  // A kind this build has no text for falls back to the server's label.
  assert.deepEqual(view.sourceView({ kind: 'GIFT' as never, label: 'Quà tặng' }), { key: null, detail: 'Quà tặng' });
});
