import type { ProgramFilters } from './api/public-programs.api.ts';
import { listPageSizes } from '../../shared/api/pagination.schema.ts';
import { calendarDate } from '../../shared/lib/calendar-date.ts';
import { MAX_PROGRAM_DATE, MIN_PROGRAM_DATE } from '../../shared/lib/program-date.ts';

export const maxEventSearchLength = 150;
export const emptyEventFilters = { search: '', fromDate: '', toDate: '' };
const defaultPageSize = listPageSizes[0];
const maxPageOffset = 2_147_483_647;

export function validEventDate(value: string) {
  return value === '' || (value >= MIN_PROGRAM_DATE && value <= MAX_PROGRAM_DATE && calendarDate.safeParse(value).success);
}

export function readEventFilters(params: Pick<URLSearchParams, 'getAll'>): ProgramFilters {
  function single(key: string) {
    const values = params.getAll(key);
    return values.length === 1 ? values[0] : '';
  }

  const search = single('search').trim();
  const from = single('fromDate');
  const to = single('toDate');
  const fromDate = validEventDate(from) ? from : '';
  const toDate = validEventDate(to) ? to : '';
  const ordered = !fromDate || !toDate || fromDate <= toDate;
  const pageSize = listPageSizes.find((size) => String(size) === single('pageSize')) ?? defaultPageSize;
  const rawPage = single('page');
  const page = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const validPage = Number.isSafeInteger(page) && page >= 1 && (page - 1) * pageSize <= maxPageOffset;

  return {
    search: search.length <= maxEventSearchLength ? search : '',
    fromDate: ordered ? fromDate : '',
    toDate: ordered ? toDate : '',
    page: validPage ? page : 1,
    pageSize,
  };
}

export function eventHref(filters: ProgramFilters, id?: number) {
  const path = id === undefined ? '/events' : '/events/' + id;
  const query = new URLSearchParams();
  for (const key of ['search', 'fromDate', 'toDate'] as const) {
    if (filters[key]) query.set(key, filters[key]);
  }
  if (filters.page !== 1) query.set('page', String(filters.page));
  if (filters.pageSize !== defaultPageSize) query.set('pageSize', String(filters.pageSize));
  return query.size ? path + '?' + query : path;
}
