import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NEXT_PUBLIC_LIVE_ROOMS = 'true';
const { permittedSections } = await import('../src/features/portal/portal-navigation.ts');

test('the live queue is reachable by either BE read permission independently of sales', () => {
  const hasQueue = (...permissions: string[]) => permittedSections({ permissions, roles: [] })
    .some(({ slug }) => slug === 'payment-reconciliation');
  assert.equal(hasQueue('reports.read'), true);
  assert.equal(hasQueue('refunds.approve'), true);
  assert.equal(hasQueue('sales.manage'), false);
});
