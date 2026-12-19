import assert from 'node:assert/strict';
import test from 'node:test';
import { eventHref, readEventFilters, validEventDate } from '../src/features/public-events/public-event-filters.ts';
import { formatEventRange } from '../src/shared/lib/format-event-time.ts';

test('event history round-trips applied filters and uses a local detail and list URL', () => {
  const params = new URLSearchParams('search=Nh%E1%BA%A1c+m%E1%BB%99c&fromDate=2030-05-08&toDate=2030-05-10&page=2&pageSize=25');
  const filters = readEventFilters(params);

  assert.deepEqual(filters, { search: 'Nhạc mộc', fromDate: '2030-05-08', toDate: '2030-05-10', page: 2, pageSize: 25 });
  assert.equal(eventHref(filters, 12), '/events/12?' + params.toString());
  assert.equal(eventHref(filters), '/events?' + params.toString());
  assert.equal(eventHref(readEventFilters(new URLSearchParams())), '/events');
});

test('stale or malformed public links cannot send invalid dates, offsets or repeated fields to the API', () => {
  const params = new URLSearchParams('search=a&search=b&fromDate=2040-01-01&toDate=2030-02-30&page=2147483648&pageSize=50');
  assert.deepEqual(readEventFilters(params), { search: '', fromDate: '', toDate: '', page: 1, pageSize: 50 });
  const reversed = readEventFilters(new URLSearchParams('fromDate=2030-05-08&toDate=2030-05-07&pageSize=200'));
  assert.equal(eventHref(reversed), '/events');
  assert.equal(validEventDate('2038-01-19'), true);
  assert.equal(validEventDate('2038-01-20'), false);
});

test('a range that crosses midnight in Vietnam keeps both dates even when the UTC day is unchanged', () => {
  const range = formatEventRange('2030-05-08T16:30:00.000Z', '2030-05-08T17:30:00.000Z', 'vi');
  assert.deepEqual(range, { startDate: '08/05/2030', endDate: '09/05/2030', startTime: '23:30', endTime: '00:30' });
});
