import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const view = await import('../src/features/payments/payment-view.ts');
const display = await import('../src/features/payments/customer-display.ts');
const { paymentErrorCodes, paymentErrorKey } = await import('../src/features/payments/api/payments.queries.ts');
const { PaymentError } = await import('../src/features/payments/api/payment-error.ts');
const schema = await import('../src/features/payments/schemas/payment.schema.ts');
const { customerDisplaySnapshotSchema } = await import('../src/features/payments/schemas/customer-display.schema.ts');

type Tree = { [key: string]: string | Tree };
const load = (locale: string): Tree => JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${locale}/payments.json`, import.meta.url), 'utf8'));
const vi = load('vi');
const en = load('en');

function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}${key}`;
    if (typeof value === 'string') out.set(path, value);
    else for (const [child, text] of leaves(value, `${path}.`)) out.set(child, text);
  }
  return out;
}
const viLeaves = leaves(vi);
const enLeaves = leaves(en);
const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();

test('Vietnamese and English define the same payments keys with the same placeholders', () => {
  assert.deepEqual([...viLeaves.keys()].filter((key) => !enLeaves.has(key)), []);
  assert.deepEqual([...enLeaves.keys()].filter((key) => !viLeaves.has(key)), []);
  for (const [key, text] of viLeaves) {
    assert.deepEqual(placeholders(text), placeholders(enLeaves.get(key)!), `placeholders differ for ${key}`);
    assert.notEqual(text.trim(), '', `vi ${key} is empty`);
    assert.notEqual(enLeaves.get(key)!.trim(), '', `en ${key} is empty`);
  }
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test('every literal key the payments feature translates exists in both languages', () => {
  const root = new URL('../src/features/payments/', import.meta.url);
  const used = new Set<string>();
  for (const file of files(fileURLToPath(root))) {
    const source = readFileSync(file, 'utf8');
    if (!source.includes("useTranslation('payments')") && !file.endsWith('payment-view.ts') && !file.endsWith('customer-display.ts')) continue;
    for (const match of source.matchAll(/\bt\(\s*'([A-Za-z][\w.]*)'/g)) used.add(match[1]);
    for (const match of source.matchAll(/Key: '([A-Za-z][\w.]*)'/g)) used.add(match[1]);
  }
  assert.ok(used.size > 50, `only ${used.size} keys found`);
  for (const key of used) {
    assert.ok(viLeaves.has(key), `vi is missing ${key}`);
    assert.ok(enLeaves.has(key), `en is missing ${key}`);
  }
});

test('every key the view models and error mapping return exists in both languages', () => {
  const summary = (blocker: string) => ({ blockers: [blocker], allowedActions: [], amounts: { due: 1 } }) as never;
  const keys = [
    ...schema.paymentStateSchema.options.map(view.paymentStateKey),
    ...schema.paymentMethodSchema.options.map(view.paymentMethodKey),
    ...schema.paymentBlockerSchema.options.map((blocker) => view.collectState({ summary: summary(blocker), method: 'CASH', cash: 1, running: false }).reasonKey!),
    view.collectState({ summary: { blockers: [], allowedActions: ['PAY_CASH'], amounts: { due: 10 } } as never, method: 'CASH', cash: null, running: false }).reasonKey!,
    view.collectState({ summary: { blockers: [], allowedActions: ['PAY_CASH'], amounts: { due: 10 } } as never, method: 'CASH', cash: 1, running: false }).reasonKey!,
    ...schema.reconciliationReasonSchema.options.flatMap((reason) => ['BANK_TRANSFER', 'CASH'].flatMap((method) => {
      const item = view.reconcileView({ method: method as never, reconciliationReason: reason });
      return [item.titleKey, item.reasonKey];
    })),
    ...['DINE_IN', 'STUDY_ROOM', 'TAKEAWAY'].map((serviceType) => view.paymentTitle({
      serviceType, table: { id: 1, code: 'B01' }, rental: { id: 1, room: { code: 'P01', name: 'Phòng Mộc' }, booking: null },
    } as never).key),
    ...[...paymentErrorCodes, 'UNKNOWN_CODE'].map((code) => paymentErrorKey(new PaymentError(409, code))),
    paymentErrorKey(new TypeError('network')),
    ...customerDisplaySnapshotSchema.shape.state.options.map(display.displayStateKey),
    ...[...view.receiptRows({ amounts: { items: 1, surcharges: 1, roomCharge: 1, total: 3 }, method: 'BANK_TRANSFER', amountReceived: 3, change: 0, bankReference: 'FT1' }).totals,
      ...view.receiptRows({ amounts: { items: 1, surcharges: 1, roomCharge: 1, total: 3 }, method: 'BANK_TRANSFER', amountReceived: 3, change: 0, bankReference: 'FT1' }).payment,
      ...view.receiptRows({ amounts: { items: 1, surcharges: 0, roomCharge: 0, total: 1 }, method: 'CASH', amountReceived: 1, change: 0, bankReference: null }).payment].map((row) => row.key),
    'receipt.internal', view.validateReceiptEmail('')!, view.validateReceiptEmail('x')!,
    ...schema.bankDemoEventSchema.options.map((event) => `demo.${event}`),
  ];
  for (const key of keys) {
    assert.ok(viLeaves.has(key), `vi is missing ${key}`);
    assert.ok(enLeaves.has(key), `en is missing ${key}`);
  }
});
