import assert from 'node:assert/strict';
import test from 'node:test';
import { auditParams, type AuditFilterValues } from '../src/features/audit-log/api/audit-log-filters.ts';

const filters: AuditFilterValues = {
  from: '', to: '', employeeId: '', action: '', entityType: '', entityId: '', sort: 'newest',
};

test('audit filters support unbounded and one-sided history with exact backend names', () => {
  assert.deepEqual(Object.fromEntries(auditParams(filters)!), { sort: 'newest' });
  assert.deepEqual(Object.fromEntries(auditParams({ ...filters, from: '2026-12-01T00:00' })!), {
    from: '2026-12-01T00:00:00+07:00', sort: 'newest',
  });
  assert.deepEqual(Object.fromEntries(auditParams({ ...filters, to: '2026-12-31T23:59' })!), {
    to: '2027-01-01T00:00:00+07:00', sort: 'newest',
  });
  assert.deepEqual(Object.fromEntries(auditParams({
    ...filters, employeeId: ' 2147483647 ', entityId: '9007199254740991',
    entityType: ' RoomRental ', action: 'ROOM_EXTENDED', sort: 'oldest',
  })!), { employeeId: '2147483647', entityId: '9007199254740991', entityType: 'RoomRental', action: 'ROOM_EXTENDED', sort: 'oldest' });
});

test('invalid audit filters are blocked before they can replace applied results', () => {
  for (const employeeId of ['0', '01', '1e2', '-1', '2.5', '2147483648']) {
    assert.equal(auditParams({ ...filters, employeeId }), null, employeeId);
  }
  for (const entityId of ['0', '01', '1e2', '9007199254740992']) {
    assert.equal(auditParams({ ...filters, entityId }), null, entityId);
  }
  for (const entityType of ['1Order', 'Order/Item', 'a'.repeat(31)]) {
    assert.equal(auditParams({ ...filters, entityType }), null, entityType);
  }
  assert.equal(auditParams({ ...filters, action: 'UNKNOWN_ACTION' }), null);
  assert.equal(auditParams({ ...filters, from: '2026-12-02T00:00', to: '2026-12-01T23:59' }), null);
  assert.equal(auditParams({ ...filters, to: '2038-01-19T10:14' }), null);
});
