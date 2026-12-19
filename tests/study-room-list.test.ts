import assert from 'node:assert/strict';
import test from 'node:test';
import {
  codeFieldValue, countActiveFilters, emptyStudyRoomCriteria, nextStudyRoomCode, sortLabelKey, studyRoomSortOptions,
} from '../src/features/study-rooms/study-room-list.ts';
import { paginate } from '../src/shared/utils/list-query.ts';
import { studyRoomFixtures } from '../src/features/study-rooms/fixtures/study-rooms.fixture.ts';
import { validateStudyRoomForm } from '../src/features/study-rooms/schemas/study-room.schema.ts';

test('fixtures follow the AD04 design sample', () => {
  assert.equal(studyRoomFixtures.length, 24);
  assert.deepEqual(studyRoomFixtures.slice(0, 3).map(({ code, name, capacity, hourlyRate, status }) => [code, name, capacity, hourlyRate, status]), [
    ['P01', 'Phòng Mộc', 6, 80_000, 'ACTIVE'],
    ['P02', 'Phòng Lá', 4, 60_000, 'ACTIVE'],
    ['P03', 'Phòng Nắng', 8, 100_000, 'MAINTENANCE'],
  ]);
  assert.equal(studyRoomFixtures[9].name, 'Phòng Gió 10');
});

test('criteria start on page 1 with the code sort and no filter', () => {
  assert.deepEqual(emptyStudyRoomCriteria, { page: 1, pageSize: 10, search: '', status: null, capacity: null, sort: 'code.asc' });
  assert.equal(countActiveFilters({ capacity: 6, status: null }), 1);
  assert.equal(countActiveFilters({ capacity: 6, status: 'ACTIVE' }), 2);
  assert.equal(countActiveFilters(emptyStudyRoomCriteria), 0);
});

test('D44: live mode drops the capacity sorts the backend lacks', () => {
  assert.ok(studyRoomSortOptions(false).includes('capacity.asc'));
  assert.deepEqual(studyRoomSortOptions(true), ['code.asc', 'code.desc', 'name.asc', 'name.desc', 'hourlyRate.asc', 'hourlyRate.desc']);
  assert.equal(sortLabelKey('hourlyRate.desc'), 'hourlyRate-desc');
});

test('paginates and clamps out-of-range pages', () => {
  assert.deepEqual({ ...paginate(studyRoomFixtures, 3, 10), items: undefined }, { items: undefined, page: 3, pageCount: 3, start: 21, end: 24, total: 24 });
  assert.equal(paginate(studyRoomFixtures, 9, 10).page, 3);
  assert.deepEqual({ ...paginate([], 1, 10), items: undefined }, { items: undefined, page: 1, pageCount: 1, start: 0, end: 0, total: 0 });
});

test('generates the next room code', () => {
  assert.equal(nextStudyRoomCode(studyRoomFixtures), 'P25');
  assert.equal(nextStudyRoomCode([]), 'P01');
});

const form = { code: 'p07', name: ' Phòng Gió ', capacity: 4, hourlyRate: 60_000, minimumDurationMinutes: 60, amenities: '' };

test('validates the room form against backend column limits', () => {
  const valid = validateStudyRoomForm(form);
  assert.deepEqual(valid.data, { ...form, code: 'P07', name: 'Phòng Gió' });
  const invalid = validateStudyRoomForm({ code: ' ', name: ' ', capacity: 0, hourlyRate: 1.5, minimumDurationMinutes: 0, amenities: 'x'.repeat(201) });
  assert.equal(invalid.data, null);
  assert.deepEqual(invalid.errors, {
    code: 'codeRequired', name: 'nameRequired', capacity: 'capacityInvalid', hourlyRate: 'hourlyRateInvalid',
    minimumDurationMinutes: 'minimumDurationInvalid', amenities: 'amenitiesTooLong',
  });
  assert.equal(validateStudyRoomForm({ ...form, code: 'P'.repeat(11) }).errors.code, 'codeTooLong');
  assert.equal(validateStudyRoomForm({ ...form, capacity: '' }).errors.capacity, 'capacityInvalid');
});

test('validates numeric input before blur without treating an empty rate as zero', () => {
  assert.deepEqual(validateStudyRoomForm({ ...form, capacity: '004', hourlyRate: '000', minimumDurationMinutes: '0060' }).data, {
    ...form, code: 'P07', name: 'Phòng Gió', capacity: 4, hourlyRate: 0, minimumDurationMinutes: 60,
  });
  assert.deepEqual(validateStudyRoomForm({ ...form, capacity: '', hourlyRate: '', minimumDurationMinutes: '' }).errors, {
    capacity: 'capacityInvalid', hourlyRate: 'hourlyRateInvalid', minimumDurationMinutes: 'minimumDurationInvalid',
  });
  assert.deepEqual(validateStudyRoomForm({ ...form, capacity: '0256', hourlyRate: '04294967296', minimumDurationMinutes: '65536' }).errors, {
    capacity: 'capacityInvalid', hourlyRate: 'hourlyRateInvalid', minimumDurationMinutes: 'minimumDurationInvalid',
  });
});

test('the suggested room code fills the field until the user types, and never replaces what was typed', () => {
  // The suggestion arrives after the dialog opened: an untouched field shows it.
  assert.equal(codeFieldValue({ edited: false, typed: '' }, 'P25'), 'P25');
  assert.equal(codeFieldValue({ edited: false, typed: '' }, ''), '');
  // Once the user typed (even to clear the field), a late suggestion changes nothing.
  assert.equal(codeFieldValue({ edited: true, typed: 'P90' }, 'P25'), 'P90');
  assert.equal(codeFieldValue({ edited: true, typed: '' }, 'P25'), '');
});
