import assert from 'node:assert/strict';
import test from 'node:test';
import { currentPeriod, periodParams } from '../src/features/reports/report-period.ts';

test('report defaults use the cafe calendar across UTC month boundaries', () => {
  assert.deepEqual(currentPeriod(new Date('2026-11-30T17:01:00Z')), { from: '2026-12-01T00:00', to: '2026-12-01T23:59' });
});

test('selected minutes are inclusive and encoded with the cafe offset', () => {
  const period = { from: '2026-12-01T00:00', to: '2026-12-01T00:00' };
  const params = periodParams(period);
  assert.equal(params?.get('from'), period.from + ':00+07:00');
  assert.equal(params?.get('to'), '2026-12-01T00:01:00+07:00');
  assert.equal(periodParams(period, { inclusiveEnd: true })?.get('to'), period.to + ':59.999+07:00');
  assert.equal(periodParams({ ...period, to: '' }), null);
  assert.equal(periodParams({ ...period, to: '2026-11-30T23:59' }), null);
});

test('exclusive end includes the entire last minute across day and year boundaries', () => {
  assert.equal(periodParams({ from: '2026-12-01T00:00', to: '2026-12-31T23:59' })?.get('to'), '2027-01-01T00:00:00+07:00');
});

test('reports reject invalid calendar dates and periods beyond the backend limit', () => {
  assert.equal(periodParams({ from: '2026-02-30T00:00', to: '2026-03-01T23:59' }), null);
  const period = { from: '2026-01-01T00:00', to: '2027-01-01T23:59' };
  assert.ok(periodParams(period, { maxDays: 366 }));
  assert.equal(periodParams({ ...period, to: '2027-01-02T00:00' }, { maxDays: 366 }), null);
  assert.ok(periodParams({ ...period, to: '2028-01-01T00:00' }));
});

test('date bounds are checked after converting Vietnam time and including the final minute', () => {
  assert.ok(periodParams({ from: '1970-01-01T07:01', to: '1970-01-01T07:01' }));
  assert.equal(periodParams({ from: '1970-01-01T07:00', to: '1970-01-01T07:01' }), null);
  assert.ok(periodParams({ from: '2038-01-19T10:00', to: '2038-01-19T10:13' }));
  for (const inclusiveEnd of [false, true]) {
    assert.equal(periodParams({ from: '2038-01-19T10:00', to: '2038-01-19T10:14' }, { inclusiveEnd }), null);
  }
  assert.equal(periodParams({ from: '2026-12-01T00:00:01', to: '2026-12-01T00:01' }), null);
});
