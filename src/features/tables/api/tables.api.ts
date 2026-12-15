import { z } from 'zod';
import { staffRequest } from '../../auth/api/auth.api.ts';

export const operationalStatus = z.enum(['ACTIVE', 'INACTIVE']);
export const areaKind = z.enum(['REGULAR', 'ACOUSTIC']);
export const areaSorts = ['name.asc', 'name.desc', 'id.asc'] as const;
export const tableSorts = ['code.asc', 'code.desc', 'seats.asc', 'seats.desc', 'id.asc'] as const;
const id = z.int().min(1).max(2_147_483_647);
const dates = { createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const areaFields = z.object({
  name: z.string().trim().min(1).max(100),
  kind: areaKind,
  status: operationalStatus,
});
export const tableFields = z.object({
  code: z.string().trim().toUpperCase().min(1).max(10),
  seats: z.int().min(1).max(255),
  areaId: id,
  status: operationalStatus,
});

const areaRecord = areaFields.extend({ id, tableCount: z.int().nonnegative(), ...dates });
const tableRecord = tableFields.extend({
  id, areaName: z.string(), areaStatus: operationalStatus, occupancy: z.enum(['VACANT', 'OCCUPIED']), ...dates,
});
const pagination = z.object({
  page: z.int().positive(), pageSize: z.int().positive(), totalItems: z.int().nonnegative(), totalPages: z.int().nonnegative(),
});
const directories = { areas: areaRecord, tables: tableRecord };
const pages = {
  areas: z.object({ items: z.array(areaRecord), pagination }),
  tables: z.object({ items: z.array(tableRecord), pagination }),
};
const editArea = areaFields.partial().refine((input) => Object.keys(input).length > 0);
const editTable = tableFields.partial().refine((input) => Object.keys(input).length > 0);

export type DirectoryMode = keyof typeof directories;
export type AreaRecord = z.infer<typeof areaRecord>;
export type TableRecord = z.infer<typeof tableRecord>;
export type DirectoryRecord = AreaRecord | TableRecord;
export type AreaFields = z.input<typeof areaFields>;
export type TableFields = z.input<typeof tableFields>;
export type OperationalStatus = z.infer<typeof operationalStatus>;
export type AreaKind = z.infer<typeof areaKind>;
export type DirectoryQuery = {
  page: number;
  pageSize: 10 | 25 | 50;
  search?: string;
  sort: (typeof areaSorts)[number] | (typeof tableSorts)[number];
  status?: OperationalStatus;
  areaId?: number;
  kind?: AreaKind;
};

type SaveDirectoryInput =
  | { mode: 'areas'; id?: number; body: Partial<AreaFields> }
  | { mode: 'tables'; id?: number; body: Partial<TableFields> };

export async function listDirectory(mode: DirectoryMode, query: DirectoryQuery, signal: AbortSignal): Promise<{
  items: DirectoryRecord[];
  pagination: z.infer<typeof pagination>;
}> {
  const params = new URLSearchParams({
    page: String(query.page), pageSize: String(query.pageSize), sort: query.sort,
  });
  const search = query.search?.trim();
  if (search) params.set('search', search);
  if (query.status) params.set('status', query.status);
  if (mode === 'areas' && query.kind) params.set('kind', query.kind);
  if (mode === 'tables' && query.areaId !== undefined) params.set('areaId', String(query.areaId));
  const response = await staffRequest(`/${mode}?${params}`, 'GET', undefined, signal);
  return pages[mode].parse(response);
}

export async function listAreaOptions(
  signal: AbortSignal,
  filters: Pick<DirectoryQuery, 'kind' | 'status'> = {},
) {
  const query = { page: 1, pageSize: 50, sort: 'name.asc', ...filters } as const;
  const first = await listDirectory('areas', query, signal);
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pagination.totalPages - 1) }, (_, index) =>
    listDirectory('areas', { ...query, page: index + 2 }, signal)));
  return [first, ...rest].flatMap((page) => page.items).filter((record): record is AreaRecord => 'kind' in record);
}

export async function getDirectoryRecord(mode: DirectoryMode, recordId: number, signal: AbortSignal) {
  return directories[mode].parse(await staffRequest(`/${mode}/${recordId}`, 'GET', undefined, signal));
}

export async function saveDirectoryRecord(input: SaveDirectoryInput) {
  const isCreate = input.id === undefined;
  const schema = input.mode === 'areas' ? (isCreate ? areaFields : editArea) : (isCreate ? tableFields : editTable);
  const path = isCreate ? `/${input.mode}` : `/${input.mode}/${input.id}`;
  return directories[input.mode].parse(await staffRequest(path, isCreate ? 'POST' : 'PATCH', schema.parse(input.body)));
}

export async function deleteDirectoryRecord(mode: DirectoryMode, recordId: number) {
  await staffRequest(`/${mode}/${recordId}`, 'DELETE');
}
