import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../src/', import.meta.url);

function sourceFiles(dir: URL): URL[] {
  return readdirSync(dir).flatMap(name => {
    const child = new URL(`${name}${statSync(new URL(`${name}`, dir)).isDirectory() ? '/' : ''}`, dir);
    return statSync(child).isDirectory() ? sourceFiles(child) : /\.(ts|tsx|json)$/.test(name) ? [child] : [];
  });
}

test('no source file or translation still names the old VALIDATION_ERROR code', () => {
  const offenders = sourceFiles(root).filter(file => readFileSync(file, 'utf8').includes('VALIDATION_ERROR')).map(file => file.pathname.split('/src/')[1]);
  assert.deepEqual(offenders, []);
});

type Tree = { [key: string]: string | Tree };
const textOf = (locale: string, namespace: string, path: string[]): unknown =>
  path.reduce<unknown>((node, key) => (node as Tree | undefined)?.[key], JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${locale}/${namespace}.json`, import.meta.url), 'utf8')) as Tree);

const namespaces: Array<[string, string[]]> = [
  ['common', ['roomBookings', 'apiErrors']], ['common', ['orders', 'apiErrors']], ['payments', ['apiErrors']],
  ['refunds', ['apiErrors']], ['shifts', ['apiErrors']], ['tables', ['errors']],
];

test('INVALID_INPUT has a text in every namespace that had the old code, in vi and en', () => {
  for (const locale of ['vi', 'en']) {
    for (const [namespace, path] of namespaces) {
      const text = textOf(locale, namespace, [...path, 'INVALID_INPUT']);
      assert.equal(typeof text, 'string', `${locale}/${namespace}.${path.join('.')}.INVALID_INPUT`);
      assert.notEqual(text, '');
    }
  }
});

test('error mappers accept INVALID_INPUT and drop the old name', async () => {
  const { ApiError } = await import('../src/shared/api/api-error.ts');
  const { orderErrorKey } = await import('../src/features/orders/api/orders.queries.ts');
  const { paymentErrorKey } = await import('../src/features/payments/api/payments.queries.ts');
  const { refundErrorKey } = await import('../src/features/refunds/api/refunds.queries.ts');
  const { shiftErrorKey } = await import('../src/features/shifts/api/shifts.queries.ts');
  const { apiErrorKey } = await import('../src/features/room-bookings/api/room-bookings.queries.ts');
  const error = new ApiError(400, 'INVALID_INPUT');
  assert.equal(orderErrorKey(error), 'orders.apiErrors.INVALID_INPUT');
  assert.equal(paymentErrorKey(error), 'apiErrors.INVALID_INPUT');
  assert.equal(refundErrorKey(error), 'apiErrors.INVALID_INPUT');
  assert.equal(shiftErrorKey(error), 'apiErrors.INVALID_INPUT');
  assert.equal(apiErrorKey('INVALID_INPUT'), 'roomBookings.apiErrors.INVALID_INPUT');
});
