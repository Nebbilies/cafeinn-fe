import assert from 'node:assert/strict';
import test from 'node:test';

const {
  buildItemNote, confirmState, draftContextConflict, draftEstimate, draftReducer, draftSnapshot, draftToOrderLines, draftUnits, emptyDraft,
  followsCreatedOrder, orderContextOf, orderLocationView,
  parsePosContext, posContextSearch, searchText, sentLineActions, visibleMenuItems,
  cancelOrderState, cancelFormState, cancelQuickReasons, totalAfterCancel,
} = await import('../src/features/orders/pos-view.ts');

type Draft = typeof emptyDraft;
type Action = Parameters<typeof draftReducer>[1];

const coffee = { id: 1, name: 'Cà phê sữa', unitPrice: 35_000 };
const tea = { id: 2, name: 'Trà đào', unitPrice: 45_000 };
const run = (...actions: Action[]) => actions.reduce<Draft>((draft, action) => draftReducer(draft, action), emptyDraft);
const params = (query: string) => new URLSearchParams(query);

test('D5 a tap on an item without options merges; with options it starts a new line', () => {
  const draft = run({ type: 'add', item: coffee, context: null }, { type: 'add', item: coffee, context: null }, { type: 'add', item: tea, context: null });
  assert.deepEqual(draft.lines.map((line) => [line.name, line.quantity]), [['Cà phê sữa', 2], ['Trà đào', 1]]);
  const withNote = draftReducer(draft, { type: 'setOptions', key: draft.lines[0].key, ice: 'LESS_ICE', note: '' });
  const again = draftReducer(withNote, { type: 'add', item: coffee, context: null });
  assert.deepEqual(again.lines.map((line) => [line.name, line.quantity, line.ice]), [['Cà phê sữa', 2, 'LESS_ICE'], ['Trà đào', 1, 'NORMAL'], ['Cà phê sữa', 1, 'NORMAL']]);
  assert.equal(new Set(again.lines.map((line) => line.key)).size, 3);
});

test('draft −, +, remove and clear keep quantities between 1 and 99', () => {
  let draft = run({ type: 'add', item: coffee, context: null });
  const key = draft.lines[0].key;
  draft = draftReducer(draft, { type: 'decrement', key });
  assert.equal(draft.lines[0].quantity, 1);
  for (let index = 0; index < 120; index += 1) draft = draftReducer(draft, { type: 'increment', key });
  assert.equal(draft.lines[0].quantity, 99);
  assert.deepEqual(draftReducer(draft, { type: 'remove', key }).lines, []);
  const cleared = draftReducer(draft, { type: 'clear' });
  assert.deepEqual([cleared.lines, cleared.nextKey], [[], draft.nextKey]);
});

test('the draft is bound to the context of its first line and unbound when empty', () => {
  const b01 = { serviceType: 'DINE_IN', tableId: 1 } as const;
  const b04 = { serviceType: 'DINE_IN', tableId: 4 } as const;
  let draft = run({ type: 'add', item: coffee, context: b01 }, { type: 'add', item: tea, context: b04 });
  assert.deepEqual(draft.context, b01); // a later add never rebinds
  assert.equal(draftContextConflict(draft, b01), false);
  assert.equal(draftContextConflict(draft, b04), true);
  assert.equal(draftContextConflict(draft, { serviceType: 'TAKEAWAY', orderId: null }), true);
  assert.equal(draftContextConflict(draft, null), false); // nothing to confirm without a context
  draft = draftReducer(draft, { type: 'bind', context: b04 }); // "move the items to B04"
  assert.equal(draftContextConflict(draft, b04), false);
  assert.equal(draftReducer(draft, { type: 'clear' }).context, null);
  assert.equal(draftReducer(run({ type: 'add', item: coffee, context: b01 }), { type: 'remove', key: 1 }).context, null);
  // A draft started with no context takes the first context it is used in.
  assert.deepEqual(draftReducer(run({ type: 'add', item: coffee, context: null }), { type: 'add', item: coffee, context: b04 }).context, b04);
  assert.equal(draftContextConflict(run({ type: 'add', item: coffee, context: null }), b04), false);
});

test('a confirmation removes only the lines it sent; lines added meanwhile stay, bound to the given context', () => {
  const takeaway = { serviceType: 'TAKEAWAY', orderId: null } as const;
  const draft = run({ type: 'add', item: coffee, context: takeaway }, { type: 'add', item: coffee, context: takeaway });
  const snapshot = draftSnapshot(draft, () => null);
  assert.deepEqual(snapshot, { keys: [1], lines: [{ menuItemId: 1, quantity: 2, notes: null }], units: 2 });
  const later = draftReducer(draft, { type: 'add', item: tea, context: takeaway });
  const created = { serviceType: 'TAKEAWAY', orderId: 10 } as const;
  const after = draftReducer(later, { type: 'sent', keys: snapshot.keys, context: created });
  assert.deepEqual([after.lines.map((line) => line.name), after.context], [['Trà đào'], created]);
  const done = draftReducer(draft, { type: 'sent', keys: snapshot.keys, context: created });
  assert.deepEqual([done.lines, done.context, done.nextKey], [[], null, draft.nextKey]);
});

test('a created takeaway order moves the page only while it still shows the context it was sent from', () => {
  const takeaway = { serviceType: 'TAKEAWAY', orderId: null } as const;
  assert.equal(followsCreatedOrder(takeaway, { serviceType: 'TAKEAWAY', orderId: null }), true);
  assert.equal(followsCreatedOrder(takeaway, { serviceType: 'DINE_IN', tableId: 1 }), false);
  assert.equal(followsCreatedOrder(takeaway, { serviceType: 'TAKEAWAY', orderId: 9 }), false);
  assert.equal(followsCreatedOrder(takeaway, null), false);
  const table = { serviceType: 'DINE_IN', tableId: 4 } as const;
  const room = { serviceType: 'STUDY_ROOM', rentalId: 7 } as const;
  const existing = { serviceType: 'TAKEAWAY', orderId: 9 } as const;
  assert.equal(followsCreatedOrder(table, table), false);
  assert.equal(followsCreatedOrder(room, room), false);
  assert.equal(followsCreatedOrder(existing, existing), false);
});

test('D4 options rebuild the note: ice text and free note joined with " · "; "Bình thường" adds nothing', () => {
  assert.equal(buildItemNote('Ít đá', ' Không đường '), 'Ít đá · Không đường');
  assert.equal(buildItemNote(null, 'Không đường'), 'Không đường');
  assert.equal(buildItemNote(null, '  '), null);
  const draft = run({ type: 'add', item: coffee, context: null }, { type: 'add', item: tea, context: null });
  const edited = draftReducer(draft, { type: 'setOptions', key: draft.lines[0].key, ice: 'NO_ICE', note: 'Thêm sữa' });
  const iceText = (ice: string) => (ice === 'NORMAL' ? null : ice === 'NO_ICE' ? 'Không đá' : 'Ít đá');
  assert.deepEqual(draftToOrderLines(edited, iceText), [
    { menuItemId: 1, quantity: 1, notes: 'Không đá · Thêm sữa' },
    { menuItemId: 2, quantity: 1, notes: null },
  ]);
  const long = draftReducer(draft, { type: 'setOptions', key: draft.lines[0].key, ice: 'NORMAL', note: 'x'.repeat(400) });
  assert.equal(long.lines[0].note.length, 230);
});

test('D6 the draft estimate is quantity × price; units count every unit', () => {
  const draft = run({ type: 'add', item: coffee, context: null }, { type: 'add', item: coffee, context: null }, { type: 'add', item: tea, context: null });
  assert.deepEqual([draftEstimate(draft), draftUnits(draft)], [115_000, 3]);
  assert.equal(draftEstimate(emptyDraft), 0);
});

test('D7 the URL holds exactly one valid context', () => {
  assert.deepEqual(parsePosContext(params('table=4')), { serviceType: 'DINE_IN', tableId: 4 });
  assert.deepEqual(parsePosContext(params('rental=12')), { serviceType: 'STUDY_ROOM', rentalId: 12 });
  assert.deepEqual(parsePosContext(params('order=7')), { serviceType: 'TAKEAWAY', orderId: 7 });
  assert.deepEqual(parsePosContext(params('order=1234567890')), { serviceType: 'TAKEAWAY', orderId: 1_234_567_890 }); // ten digits
  for (const query of ['', 'table=0', 'table=-1', 'table=abc', 'table=1.5', 'table=9007199254740992', 'table=1&rental=2', 'rental=', 'other=1']) {
    assert.equal(parsePosContext(params(query)), null, query);
  }
  assert.equal(posContextSearch({ serviceType: 'DINE_IN', tableId: 4 }), '?table=4');
  assert.equal(posContextSearch({ serviceType: 'STUDY_ROOM', rentalId: 12 }), '?rental=12');
  assert.equal(posContextSearch({ serviceType: 'TAKEAWAY', orderId: 7 }), '?order=7');
  assert.equal(posContextSearch({ serviceType: 'TAKEAWAY', orderId: null }), '');
  assert.deepEqual(orderContextOf({ serviceType: 'TAKEAWAY', orderId: 7 }), { serviceType: 'TAKEAWAY' });
});

test('X7 sent lines: − opens the cancellation at one unit, remove at the whole unprepared remainder', () => {
  const open = { allowedActions: ['ADD_ITEMS', 'CANCEL_ITEMS'] as Array<'ADD_ITEMS' | 'CANCEL_ITEMS'> };
  assert.deepEqual(sentLineActions(open, { remainingQuantity: 3 }), { decrease: 1, remove: 3 });
  assert.deepEqual(sentLineActions(open, { remainingQuantity: 1 }), { decrease: 1, remove: 1 });
  assert.equal(sentLineActions(open, { remainingQuantity: 0 }), null); // prepared or cancelled: nothing to cancel
  assert.equal(sentLineActions({ allowedActions: ['PAY'] }, { remainingQuantity: 3 }), null); // locked, paid or cancelled
});

test('X6 "Hủy đơn" shows for an open order and states every blocker when it is disabled', () => {
  assert.deepEqual(cancelOrderState({ status: 'OPEN', allowedActions: ['CANCEL_ORDER'], cancelBlockers: [] }), { visible: true, disabled: false, reasonKeys: [] });
  assert.deepEqual(cancelOrderState({ status: 'OPEN', allowedActions: ['PAY'], cancelBlockers: ['ITEMS_PREPARED', 'OTHER_CHARGES'] }), {
    visible: true, disabled: true, reasonKeys: ['orders.cancel.blockers.ITEMS_PREPARED', 'orders.cancel.blockers.OTHER_CHARGES'],
  });
  assert.deepEqual(cancelOrderState({ status: 'OPEN', allowedActions: ['PAY'], cancelBlockers: ['PAYMENT_IN_PROGRESS'] }).reasonKeys, ['orders.cancel.blockers.PAYMENT_IN_PROGRESS']);
  assert.equal(cancelOrderState({ status: 'PAID', allowedActions: [], cancelBlockers: [] }).visible, false);
  assert.equal(cancelOrderState({ status: 'CANCELLED', allowedActions: [], cancelBlockers: [] }).visible, false);
});

test('X2/X4 the cancellation form: a whole quantity within the remainder and a reason of 1–255 characters', () => {
  assert.deepEqual(cancelFormState({ quantity: 1, max: 2, reason: 'Khách đổi ý' }), { quantityValid: true, reasonKey: null, disabled: false });
  assert.deepEqual(cancelFormState({ quantity: 1, max: 2, reason: '   ' }), { quantityValid: true, reasonKey: 'orders.cancel.reason.required', disabled: true });
  assert.deepEqual(cancelFormState({ quantity: 1, max: 2, reason: 'x'.repeat(256) }), { quantityValid: true, reasonKey: 'orders.cancel.reason.tooLong', disabled: true });
  assert.equal(cancelFormState({ quantity: 1, max: 2, reason: 'x'.repeat(255) }).disabled, false);
  for (const quantity of [0, 3, 1.5, Number.NaN]) assert.equal(cancelFormState({ quantity, max: 2, reason: 'Nhập nhầm' }).quantityValid, false);
  assert.equal(cancelFormState({ quantity: null, reason: 'Nhập nhầm' }).disabled, false); // the order dialog has no quantity
  assert.deepEqual(cancelQuickReasons, ['changedMind', 'enteredWrong']);
});

test('the item dialog previews the order total after the cancellation; the server confirms it', () => {
  const order = { amounts: { total: 115_000 } };
  assert.equal(totalAfterCancel(order, { unitPrice: 35_000 }, 2), 45_000);
  assert.equal(totalAfterCancel(order, { unitPrice: 35_000 }, 0), 115_000);
  assert.equal(totalAfterCancel({ amounts: { total: 10_000 } }, { unitPrice: 35_000 }, 1), 0);
});

test('R2/R7 confirm is disabled with a reason: no context, ended rental, closed shift, closed order, empty draft', () => {
  const table = { serviceType: 'DINE_IN', tableId: 1 } as const;
  const open = { status: 'OPEN' as const, paymentState: 'UNPAID' as const, allowedActions: ['ADD_ITEMS' as const, 'CANCEL_ITEMS' as const] };
  const state = (overrides: Partial<Parameters<typeof confirmState>[0]>) => confirmState({ shiftOpen: true, context: table, draftCount: 1, order: open, ...overrides });
  assert.deepEqual(state({}), { disabled: false, reasonKey: null });
  assert.deepEqual(state({ order: null }), { disabled: false, reasonKey: null });
  assert.deepEqual(state({ shiftOpen: undefined }), { disabled: false, reasonKey: null }); // the server decides while loading
  assert.equal(state({ context: null }).reasonKey, 'orders.pos.confirm.noContext');
  assert.equal(state({ contextEnded: true }).reasonKey, 'orders.pos.room.ended');
  assert.equal(state({ draftConflict: true }).reasonKey, 'orders.pos.confirm.draftElsewhere');
  assert.equal(state({ shiftOpen: false }).reasonKey, 'orders.pos.shift.closed');
  assert.equal(state({ order: { status: 'PAID', paymentState: 'PAID', allowedActions: [] } }).reasonKey, 'orders.pos.confirm.orderPaid');
  // D23: an order locked by a payment in flight names the lock.
  assert.equal(state({ order: { status: 'OPEN', paymentState: 'AWAITING_BANK', allowedActions: ['PAY'] } }).reasonKey, 'orders.pos.confirm.paymentPending');
  assert.equal(state({ order: { status: 'OPEN', paymentState: 'NEEDS_RECONCILIATION', allowedActions: ['PAY'] } }).reasonKey, 'orders.pos.confirm.needsReconciliation');
  assert.equal(state({ draftCount: 0 }).reasonKey, 'orders.pos.confirm.emptyDraft');
  assert.equal(state({ draftCount: 0 }).disabled, true);
});

test('D18 the menu hides discontinued items; search ignores diacritics and covers every category', () => {
  const items = [
    { id: 1, categoryId: 1, name: 'Cà phê sữa', unitPrice: 35_000, status: 'AVAILABLE' as const },
    { id: 2, categoryId: 1, name: 'Cold brew', unitPrice: 45_000, status: 'DISCONTINUED' as const },
    { id: 3, categoryId: 2, name: 'Matcha đá xay', unitPrice: 44_000, status: 'OUT_OF_STOCK' as const },
  ];
  assert.deepEqual(visibleMenuItems(items, 1, '').map((item) => item.id), [1]);
  assert.deepEqual(visibleMenuItems(items, 2, '').map((item) => item.id), [3]);
  assert.deepEqual(visibleMenuItems(items, 2, 'ca phe').map((item) => item.id), [1]);
  assert.deepEqual(visibleMenuItems(items, 1, 'DA XAY').map((item) => item.id), [3]);
  assert.deepEqual(visibleMenuItems(items, 1, 'cold').map((item) => item.id), []);
  assert.equal(searchText('  Đá Xay '), 'da xay');
});

test('order locations: table, room and takeaway', () => {
  assert.deepEqual(orderLocationView({ serviceType: 'DINE_IN', table: { id: 1, code: 'B01', areaName: 'Khu acoustic' }, rental: null }), { key: 'orders.location.table', values: { code: 'B01' } });
  assert.deepEqual(orderLocationView({ serviceType: 'STUDY_ROOM', table: null, rental: { id: 1, room: { id: 2, code: 'P02', name: 'Phòng Lá' }, booking: null } }), { key: 'orders.location.room', values: { code: 'P02', name: 'Phòng Lá' } });
  assert.deepEqual(orderLocationView({ serviceType: 'TAKEAWAY', table: null, rental: null }), { key: 'orders.location.TAKEAWAY', values: {} });
});

test('B4 (PR #15): the cart and the order detail dialog decide "Thanh toán" with one rule', async () => {
  const { payAction } = await import('../src/features/orders/pos-view.ts');
  const order = (paymentState: 'UNPAID' | 'AWAITING_BANK' | 'NEEDS_RECONCILIATION' | 'PAID', pay = true) => ({ paymentState, allowedActions: pay ? ['PAY' as const] : [] });
  assert.deepEqual(payAction({ order: order('UNPAID'), draftLines: 0, confirming: false }), { visible: true, disabled: false, labelKey: 'orders.pos.cart.pay', reasonKey: null, locked: false });
  // Unsent lines are not part of `due`: the dialog must not collect less than the cart holds.
  assert.deepEqual(payAction({ order: order('UNPAID'), draftLines: 2, confirming: false }), { visible: true, disabled: true, labelKey: 'orders.pos.cart.pay', reasonKey: 'orders.pos.cart.payDraftFirst', locked: false });
  assert.equal(payAction({ order: order('UNPAID'), draftLines: 0, confirming: true }).disabled, true);
  // A payment in flight: BH05 opens to finish it, whatever the draft holds (D23).
  for (const state of ['AWAITING_BANK', 'NEEDS_RECONCILIATION'] as const) {
    assert.deepEqual(payAction({ order: order(state), draftLines: 3, confirming: false }), { visible: true, disabled: false, labelKey: 'orders.pos.cart.openPayment', reasonKey: null, locked: true });
  }
  assert.equal(payAction({ order: order('PAID', false), draftLines: 0, confirming: false }).visible, false);
  assert.equal(payAction({ order: order('UNPAID', false), draftLines: 0, confirming: false }).visible, false);
});

test('PR #15 R1: leaving the POS for BH05 or BH06 asks first while the draft has lines', async () => {
  const { posExit } = await import('../src/features/orders/pos-view.ts');
  type State = 'UNPAID' | 'AWAITING_BANK' | 'NEEDS_RECONCILIATION' | 'PAID';
  const order = (paymentState: State) => ({ paymentState, allowedActions: paymentState === 'PAID' ? [] : ['PAY' as const] });
  // The cart passes its own draft; the order detail dialog opened from the POS passes the same guard.
  const fromPos = (draftLines: number) => ({ draftLines, confirming: false });
  // The preparation queue opens the same dialog with no draft.
  const fromPreparation = { draftLines: 0, confirming: false };

  // A locked order keeps its way into BH05 (D23), but only through the question when lines would be lost.
  for (const state of ['AWAITING_BANK', 'NEEDS_RECONCILIATION'] as const) {
    assert.equal(posExit({ target: 'payment', order: order(state), ...fromPos(2) }), 'ask', state);
    assert.equal(posExit({ target: 'payment', order: order(state), ...fromPos(0) }), 'go', state);
    assert.equal(posExit({ target: 'payment', order: order(state), ...fromPreparation }), 'go', state);
  }
  // An unlocked order: unsent lines block "Thanh toán" with a reason (B4), so there is nothing to ask.
  assert.equal(posExit({ target: 'payment', order: order('UNPAID'), ...fromPos(2) }), 'unavailable');
  assert.equal(posExit({ target: 'payment', order: order('UNPAID'), ...fromPos(0) }), 'go');
  assert.equal(posExit({ target: 'payment', order: order('UNPAID'), ...fromPreparation }), 'go');
  assert.equal(posExit({ target: 'payment', order: order('UNPAID'), draftLines: 0, confirming: true }), 'unavailable');
  assert.equal(posExit({ target: 'payment', order: order('PAID'), ...fromPos(0) }), 'unavailable');
  // "Xem biên lai" of a paid order (BH06), from the cart or the dialog.
  assert.equal(posExit({ target: 'receipt', order: order('PAID'), ...fromPos(1) }), 'ask');
  assert.equal(posExit({ target: 'receipt', order: order('PAID'), ...fromPos(0) }), 'go');
  assert.equal(posExit({ target: 'receipt', order: order('PAID'), ...fromPreparation }), 'go');
  assert.equal(posExit({ target: 'receipt', order: order('UNPAID'), ...fromPos(0) }), 'unavailable');
});

test('PR #15 R6: only a plain left click in the same tab may be held for the unsent-lines question', async () => {
  const { isPlainLeftClick } = await import('../src/features/orders/pos-view.ts');
  const click = (change: Partial<{ button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
    button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...change,
  });
  assert.equal(isPlainLeftClick(click()), true);
  assert.equal(isPlainLeftClick(click(), null), true);
  assert.equal(isPlainLeftClick(click(), '_self'), true);
  // New tab or window, download: the browser does what the user asked; the draft stays in this tab.
  for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey'] as const) {
    assert.equal(isPlainLeftClick(click({ [modifier]: true })), false, modifier);
  }
  assert.equal(isPlainLeftClick(click({ button: 1 })), false, 'middle');
  assert.equal(isPlainLeftClick(click({ button: 2 })), false, 'right');
  assert.equal(isPlainLeftClick(click(), '_blank'), false, 'target _blank');
});
