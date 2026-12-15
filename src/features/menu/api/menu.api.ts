import { z } from 'zod';
import { staffRequest } from '@/features/auth/api/auth.api';

export const menuStatuses = ['AVAILABLE', 'OUT_OF_STOCK', 'DISCONTINUED'] as const;
const status = z.enum(menuStatuses);
export type MenuStatus = z.infer<typeof status>;
export type MenuMode = 'items' | 'categories';
export type MenuSort = 'name.asc' | 'name.desc' | 'id.asc';

const option = z.object({ id: z.int().positive(), name: z.string() });
const record = option.extend({ code: z.string(), description: z.string().nullable(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() });
const category = record.extend({ itemCount: z.int().nonnegative() });
const item = record.extend({
  categoryId: z.int().positive(), category: option, unitPrice: z.int().nonnegative(), status, hasOrderHistory: z.boolean(),
  imageUrl: z.string().nullable().default(null),
});
const historyEvent = z.object({
  id: z.string(), createdAt: z.iso.datetime(), employeeId: z.int().nullable(), employeeName: z.string().nullable(), before: status, after: status,
});
const pagination = z.object({ page: z.int(), pageSize: z.int(), totalItems: z.int(), totalPages: z.int() });
const page = <T extends z.ZodType>(schema: T) => z.object({ items: z.array(schema), pagination });
const categoryPage = page(category);
const itemPage = page(item);
const historyPage = page(historyEvent);
const categoryOptions = z.array(option);

export type MenuCategory = z.infer<typeof category>;
export type MenuItem = z.infer<typeof item>;
export type MenuRecord = MenuItem | MenuCategory;

export type MenuListQuery = {
  page: number;
  pageSize: number;
  search: string;
  sort: MenuSort;
  hasItems?: string;
  categoryId?: string;
  status?: MenuStatus;
};

export type MenuMutation =
  | { kind: 'save'; mode: MenuMode; id?: number; body: { name?: string; description?: string | null; categoryId?: number; unitPrice?: number }; image?: File | null }
  | { kind: 'delete'; mode: MenuMode; id: number }
  | { kind: 'status'; id: number; status: MenuStatus };

export async function listMenu(mode: MenuMode, query: MenuListQuery, signal: AbortSignal) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(name, String(value));
  }
  const response = await staffRequest(`/menu/${mode}?${params}`, 'GET', undefined, signal);
  return mode === 'items' ? itemPage.parse(response) : categoryPage.parse(response);
}

export async function getMenuRecord(mode: MenuMode, id: number, signal: AbortSignal) {
  const response = await staffRequest(`/menu/${mode}/${id}`, 'GET', undefined, signal);
  return mode === 'items' ? item.parse(response) : category.parse(response);
}

export async function listCategoryOptions(signal: AbortSignal) {
  return categoryOptions.parse(await staffRequest('/menu/categories/options', 'GET', undefined, signal));
}

export async function listStatusHistory(id: number, pageNumber: number, signal: AbortSignal) {
  return historyPage.parse(await staffRequest(`/menu/items/${id}/status-history?page=${pageNumber}`, 'GET', undefined, signal));
}

export async function mutateMenu(input: MenuMutation) {
  if (input.kind === 'status') {
    return item.parse(await staffRequest(`/menu/items/${input.id}/status`, 'PATCH', { status: input.status }));
  }
  const path = `/menu/${input.mode}${input.id === undefined ? '' : `/${input.id}`}`;
  if (input.kind === 'delete') {
    await staffRequest(path, 'DELETE');
    return;
  }
  const response = input.id === undefined || Object.keys(input.body).length > 0
    ? await staffRequest(path, input.id === undefined ? 'POST' : 'PATCH', input.body) : undefined;
  if (input.mode === 'categories') return category.parse(response);
  const saved = response === undefined ? undefined : item.parse(response);
  if (input.image === undefined) return saved;
  try {
    const result = await staffRequest(`/menu/items/${saved?.id ?? input.id}/image`, input.image ? 'PUT' : 'DELETE', input.image ?? undefined);
    return item.parse(result);
  } catch (error) {
    if (saved) throw new MenuImageSaveError(saved, error);
    throw error;
  }
}

export class MenuImageSaveError extends Error {
  constructor(readonly saved: MenuItem, cause: unknown) {
    super('Dish saved, image change failed.', { cause });
  }
}
