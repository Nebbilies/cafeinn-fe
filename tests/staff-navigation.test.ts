import test from 'node:test';
import assert from 'node:assert/strict';
import { permittedSections } from '../src/features/portal/portal-navigation.ts';
test('sales precedes events for a multi-role employee', () => {
  assert.deepEqual(
    permittedSections({ roles: ['EVENT_STAFF', 'SALES_STAFF'], permissions: ['events.manage', 'sales.manage'] }).map((s) => s.slug),
    ['sales', 'preparation', 'study-room-bookings', 'shifts', 'events', 'event-check-in'],
  );
  assert.deepEqual(permittedSections({ roles: [], permissions: [] }), []);
});

test('report and audit links follow backend read permissions regardless of role', () => {
  const links = (roles: string[], permissions: string[]) =>
    permittedSections({ roles, permissions }).map(section => section.slug);
  assert.deepEqual(links(['SALES_STAFF'], ['reports.read', 'audit.read']), ['revenue', 'audit-log']);
  assert.deepEqual(links([], ['reports.read']), ['revenue']);
  assert.deepEqual(links(['SALES_STAFF'], []), []);
  assert.deepEqual(links(['ADMIN'], []), []);
  assert.deepEqual(links(['ADMIN'], ['reports.read']), ['revenue']);
  assert.deepEqual(links(['ADMIN'], ['audit.read']), ['audit-log']);
});

test('both menu grants expose the shared menu destination, once for a multi-role employee', () => {
  const staff = [
    { roles: ['ADMIN'], permissions: ['menu.manage'] },
    { roles: ['SALES_STAFF'], permissions: ['menu.status'] },
    { roles: ['ADMIN', 'SALES_STAFF'], permissions: ['menu.manage', 'menu.status'] },
  ];
  for (const session of staff) {
    assert.deepEqual(permittedSections(session).map(({ slug }) => slug), ['menu']);
  }
});
