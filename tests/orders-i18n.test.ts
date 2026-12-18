import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import test from 'node:test';

const {
  iceOptions, lineStatusView, orderLocationView, paymentStateKey, confirmState, cancelOrderState, cancelFormState, cancelQuickReasons,
} = await import('../src/features/orders/pos-view.ts');
const { preparationLocationView } = await import('../src/features/orders/preparation-view.ts');
const { orderErrorKey } = await import('../src/features/orders/api/orders.queries.ts');
const { OrderError } = await import('../src/features/orders/api/order-error.ts');
const { cancelBlockerSchema, orderItemStatusSchema, orderPaymentStateSchema, serviceTypeSchema } = await import('../src/features/orders/schemas/order.schema.ts');

type Tree = { [key: string]: string | Tree };
const load = (locale: string): Tree => JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${locale}/common.json`, import.meta.url), 'utf8'));
const vi = load('vi');
const en = load('en');

/** Leaf keys with i18next plural suffixes folded, since Vietnamese has no plural forms. */
function leafKeys(tree: Tree, prefix = ''): Set<string> {
  const keys = new Set<string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}${key.replace(/_(zero|one|two|few|many|other)$/, '')}`;
    if (typeof value === 'string') keys.add(path);
    else for (const child of leafKeys(value, `${path}.`)) keys.add(child);
  }
  return keys;
}

function has(tree: Tree, key: string) {
  let node: string | Tree | undefined = tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] ?? node[`${part}_other`] : undefined;
  return typeof node === 'string';
}

test('Vietnamese and English define the same orders keys', () => {
  const viKeys = leafKeys(vi.orders as Tree, 'orders.');
  const enKeys = leafKeys(en.orders as Tree, 'orders.');
  assert.deepEqual([...viKeys].filter((key) => !enKeys.has(key)), []);
  assert.deepEqual([...enKeys].filter((key) => !viKeys.has(key)), []);
});

test('every key the view models and error mapping produce exists in both languages', () => {
  const keys = [
    ...serviceTypeSchema.options.flatMap((type) => [
      `orders.serviceType.${type}`, `orders.pos.context.submit.${type}`, `orders.preparation.filters.${type}`, `orders.pos.cart.title.${type}`,
      orderLocationView({ serviceType: type, table: null, rental: null }).key,
      preparationLocationView({ serviceType: type, location: null }).key,
    ]),
    preparationLocationView({ serviceType: 'DINE_IN', location: 'B01' }).key,
    preparationLocationView({ serviceType: 'STUDY_ROOM', location: 'P02 · Phòng Lá' }).key,
    'orders.preparation.filters.ALL',
    ...orderPaymentStateSchema.options.map((paymentState) => paymentStateKey({ paymentState })),
    ...orderItemStatusSchema.options.map((status) => lineStatusView({ status, preparedQuantity: 0, remainingQuantity: 2 }).key),
    lineStatusView({ status: 'PENDING', preparedQuantity: 1, remainingQuantity: 1 }).key,
    'orders.detail.refundHeldCount', 'orders.detail.refundedCount', 'orders.preparation.refundHeldUnits', 'orders.preparation.onlyRefundHeld',
    ...iceOptions.map((ice) => `orders.ice.${ice}`),
    ...cancelOrderState({ status: 'OPEN', allowedActions: [], cancelBlockers: cancelBlockerSchema.options }).reasonKeys,
    ...['', 'x'.repeat(256)].map((reason) => cancelFormState({ quantity: null, reason }).reasonKey!),
    ...cancelQuickReasons.map((reason) => `orders.cancel.quickReasons.${reason}`),
    ...['pending', 'prepared'].map((tab) => `orders.preparation.tabs.${tab}`),
    ...['SHIFT_NOT_OPEN', 'TABLE_UNAVAILABLE', 'RENTAL_NOT_IN_USE', 'MENU_ITEM_UNAVAILABLE', 'ORDER_NOT_FOUND', 'ORDER_ITEM_NOT_FOUND', 'ORDER_ALREADY_PAID',
      'ORDER_CHANGE_NOT_ALLOWED', 'ORDER_CANCELLED', 'CANCEL_QUANTITY_EXCEEDED', 'ORDER_NOT_CANCELLABLE', 'PREPARE_QUANTITY_INVALID', 'PREPARATION_ORDER_NOT_FOUND', 'VALIDATION_ERROR', 'FORBIDDEN', 'UNKNOWN_CODE']
      .map((code) => orderErrorKey(new OrderError(409, code))),
    ...[
      confirmState({ shiftOpen: true, context: null, draftCount: 1, order: null }),
      confirmState({ shiftOpen: false, context: { serviceType: 'TAKEAWAY', orderId: null }, draftCount: 1, order: null }),
      confirmState({ shiftOpen: true, context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, contextEnded: true, draftCount: 1, order: null }),
      confirmState({ shiftOpen: true, context: { serviceType: 'DINE_IN', tableId: 1 }, draftCount: 0, order: null }),
      confirmState({ shiftOpen: true, context: { serviceType: 'DINE_IN', tableId: 1 }, draftCount: 1, order: { status: 'PAID', paymentState: 'PAID', allowedActions: [] } }),
      confirmState({ shiftOpen: true, context: { serviceType: 'DINE_IN', tableId: 1 }, draftCount: 1, order: { status: 'CANCELLED', paymentState: 'CANCELLED', allowedActions: [] } }),
      confirmState({ shiftOpen: true, context: { serviceType: 'DINE_IN', tableId: 1 }, draftCount: 1, order: { status: 'OPEN', paymentState: 'AWAITING_BANK', allowedActions: ['PAY'] } }),
      confirmState({ shiftOpen: true, context: { serviceType: 'DINE_IN', tableId: 1 }, draftCount: 1, order: { status: 'OPEN', paymentState: 'NEEDS_RECONCILIATION', allowedActions: ['PAY'] } }),
    ].map((state) => state.reasonKey!),
  ];
  for (const key of keys) {
    assert.ok(has(vi, key), `vi is missing ${key}`);
    assert.ok(has(en, key), `en is missing ${key}`);
  }
});

test('every literal orders key used in the feature components resolves to a text in both languages', () => {
  const dir = new URL('../src/features/orders/components/', import.meta.url);
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((file) => file.endsWith('.tsx'));
  const used = new Set<string>();
  for (const file of files) {
    for (const match of readFileSync(new URL(file.split(sep).join('/'), dir), 'utf8').matchAll(/\bt\(\s*'(orders\.[\w.-]+)'/g)) used.add(match[1]);
  }
  assert.ok(used.size > 80);
  assert.deepEqual([...used].filter((key) => !has(vi, key)), [], 'missing or not a text in vi');
  assert.deepEqual([...used].filter((key) => !has(en, key)), [], 'missing or not a text in en');
});
