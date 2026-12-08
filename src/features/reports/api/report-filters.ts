import { z } from 'zod';
import { periodParams } from '../report-period.ts';
import { reportSources } from './report.schema.ts';

const optionalId = z.string().trim().refine(value => value === '' || (
  /^[1-9]\d*$/.test(value) && Number(value) <= 2_147_483_647
));
const filterValues = z.object({
  from: z.string(), to: z.string(),
  groupBy: z.enum(['day', 'month', 'year']),
  method: z.enum(['ALL', 'CASH', 'BANK_TRANSFER']),
  source: z.enum(['ALL', ...reportSources]),
  eventId: optionalId, shiftId: optionalId, orderId: optionalId,
});

export function collectionParams(values: z.input<typeof filterValues>) {
  const parsed = filterValues.safeParse(values);
  if (!parsed.success) return null;
  const filters = parsed.data;
  const params = periodParams(filters, { maxDays: 366 });
  if (!params) return null;
  params.set('groupBy', filters.groupBy);
  if (filters.method !== 'ALL') params.set('method', filters.method);
  if (filters.source !== 'ALL') params.set('source', filters.source);
  for (const key of ['eventId', 'shiftId', 'orderId'] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  return params;
}

export type CollectionFilterValues = z.input<typeof filterValues>;
