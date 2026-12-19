import { z } from 'zod';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';
import { requestJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';

const count = z.int().nonnegative();
const summary = z.object({
  id: z.int().positive(), name: z.string(), coverImageUrl: z.string().nullable(),
  kind: z.enum(['SPECIAL', 'RECURRING']), startsAt: z.iso.datetime(), endsAt: z.iso.datetime(),
  publicationState: z.enum(['PUBLISHED', 'UPDATING', 'CANCELLED']),
  surchargePerPerson: count, bookingAllowed: z.boolean(),
  registrationClosedReason: z.enum(['UPDATING', 'CANCELLED', 'ENDED', 'REGISTRATION_CLOSED', 'FULL']).nullable(),
  availability: z.object({ capacity: count, arrived: count, held: count, remaining: count }).nullable(),
});
const detail = summary.extend({
  description: z.string(),
  venueName: z.string().nullable().optional(),
  slots: z.array(z.object({
    id: z.int().positive(), kind: z.enum(['SOUNDCHECK', 'PERFORMANCE', 'BREAK', 'PREPARATION']),
    stage: z.string(), content: z.string().nullable(), startsAt: z.iso.datetime(), endsAt: z.iso.datetime(),
    artists: z.array(z.string()),
  })),
});
const listItem = summary.extend({ artistNames: z.array(z.string()).optional() });
const programPage = z.object({ items: z.array(listItem), pagination: paginationSchema });
export type PublicProgram = z.infer<typeof summary>;
export type ProgramFilters = { search: string; fromDate: string; toDate: string; page: number; pageSize: number };

function read(path: string, signal: AbortSignal) {
  return requestJson(publicEnvironment.apiBaseUrl + '/public/programs' + path, { credentials: 'omit', cache: 'no-store', signal });
}
export async function listPublicPrograms(filters: ProgramFilters, signal: AbortSignal) {
  const query = new URLSearchParams({ page: String(filters.page), pageSize: String(filters.pageSize) });
  for (const key of ['search', 'fromDate', 'toDate'] as const) {
    if (filters[key]) query.set(key, filters[key]);
  }
  return programPage.parse(await read('?' + query, signal));
}
export async function getPublicProgram(id: number, signal: AbortSignal) {
  return detail.parse(await read('/' + id, signal));
}
