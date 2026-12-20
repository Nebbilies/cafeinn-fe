import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const view = await import('../src/features/refunds/refund-view.ts');
const { refundErrorCodes, refundErrorKey } = await import('../src/features/refunds/api/refunds.queries.ts');
const { RefundError } = await import('../src/features/refunds/api/refund-error.ts');
const { refundFilterSchema, refundSourceKindSchema, refundStatusSchema } = await import('../src/features/refunds/schemas/refund.schema.ts');
const { paymentMethodSchema, reconciliationReasonSchema } = await import('../src/features/payments/schemas/payment.schema.ts');

type Tree = { [key: string]: string | Tree };
const load = (locale: string): Tree => JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${locale}/refunds.json`, import.meta.url), 'utf8'));

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out.set(`${prefix}${key}`, value);
    else for (const [child, text] of leaves(value, `${prefix}${key}.`)) out.set(child, text);
  }
  return out;
}
const vi = leaves(load('vi'));
const en = leaves(load('en'));
const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();
const assertKey = (key: string) => {
  assert.ok(vi.has(key), `vi is missing ${key}`);
  assert.ok(en.has(key), `en is missing ${key}`);
};

test('Vietnamese and English define the same refund keys with the same placeholders', () => {
  assert.deepEqual([...vi.keys()].sort(), [...en.keys()].sort());
  for (const [key, text] of vi) {
    assert.deepEqual(placeholders(text), placeholders(en.get(key)!), `placeholders differ for ${key}`);
    assert.ok(!text.includes('\u00b7') && !en.get(key)!.includes('\u00b7'), `middle dot in ${key}`);
    assert.ok(text.trim() && en.get(key)!.trim(), `${key} is empty`);
  }
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test('every literal key the refunds feature translates exists in both languages', () => {
  const used = new Set<string>();
  for (const file of files(fileURLToPath(new URL('../src/features/refunds/', import.meta.url)))) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\(\s*'([A-Za-z][\w.]*)'/g)) used.add(match[1]);
    for (const match of source.matchAll(/(?:key|Key): '([A-Za-z][\w.]*)'/g)) used.add(match[1]);
  }
  assert.ok(used.size > 30, `only ${used.size} keys found`);
  used.forEach(assertKey);
});

test('every status, source, reason and error code has a text in both languages', () => {
  for (const status of refundStatusSchema.options) {
    const shown = view.refundStatusView({ status, processing: status === 'FAILED' });
    assertKey(shown.key);
    if (shown.noteKey) assertKey(shown.noteKey);
  }
  assertKey(view.refundStatusView({ status: 'APPROVED', processing: true }).noteKey!);
  for (const kind of [...refundSourceKindSchema.options, 'COLLECTION' as const]) assertKey(view.sourceKindKey(kind));
  for (const reason of reconciliationReasonSchema.options) assertKey(`collectionReasons.${reason}`);
  for (const method of paymentMethodSchema.options) assertKey(`methods.${method}`);
  for (const filter of refundFilterSchema.options) assertKey(`list.filters.${filter}`);
  for (const outcome of ['SUCCEEDED', 'REFUSED', 'UNKNOWN']) { assertKey(`result.outcomes.${outcome}`); assertKey(`result.done.${outcome}`); }
  for (const decision of ['approve', 'reject', 'withdraw']) assertKey(`decision.done.${decision}`);
  for (const column of ['code', 'order', 'source', 'amount', 'requestedBy', 'requestedAt', 'status']) assertKey(`list.columns.${column}`);
  for (const column of ['payment', 'order', 'reason', 'amount', 'action']) assertKey(`unresolved.columns.${column}`);
  for (const key of [view.basisError(''), view.basisError('x'.repeat(256)), view.bankReferenceError(''), view.bankReferenceError('x'.repeat(51))]) assertKey(key!);
  for (const code of [...refundErrorCodes, 'UNKNOWN_CODE']) assertKey(refundErrorKey(new RefundError(409, code)));
  const source = { allocationId: 1, paymentId: 1, kind: 'SURCHARGE' as const, label: 'x', collected: 1, refunded: 0, held: 0, refundable: 1, items: [] };
  const reasons = [
    view.requestState({ source: null, mode: 'amount', choices: [], amount: null, reason: '', canRequest: false }),
    view.requestState({ source: null, mode: 'amount', choices: [], amount: null, reason: '', canRequest: true }),
    view.requestState({ source: { ...source, refundable: 0 }, mode: 'amount', choices: [], amount: null, reason: '', canRequest: true }),
    view.requestState({ source: { ...source, kind: 'ITEMS' }, mode: 'items', choices: [], amount: null, reason: '', canRequest: true }),
    view.requestState({ source: { ...source, kind: 'ITEMS' }, mode: 'items', choices: [{ orderItemId: 9, preparedQuantity: 1, unpreparedQuantity: 0 }], amount: null, reason: '', canRequest: true }),
    view.requestState({ source, mode: 'amount', choices: [], amount: null, reason: '', canRequest: true }),
    view.requestState({ source, mode: 'amount', choices: [], amount: 2, reason: '', canRequest: true }),
    view.requestState({ source, mode: 'amount', choices: [], amount: 1, reason: '', canRequest: true }),
    view.requestState({ source, mode: 'amount', choices: [], amount: 1, reason: 'x'.repeat(256), canRequest: true }),
  ];
  for (const state of reasons) assertKey(state.reasonKey!);
});
