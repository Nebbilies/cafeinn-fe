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
  assert.equal(params?.get('to'), period.to + ':59.999+07:00');
  assert.equal(periodParams({ ...period, to: '' }), null);
  assert.equal(periodParams({ ...period, to: '2026-11-30T23:59' }), null);
});
