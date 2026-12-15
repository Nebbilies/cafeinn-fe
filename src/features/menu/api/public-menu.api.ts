import { z } from 'zod';
import { requestJson } from '../../../shared/api/http-client.ts';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';

const category = z.object({ id: z.int().positive(), name: z.string() });
const page = z.object({
  items: z.array(z.object({
    id: z.int().positive(), code: z.string(), name: z.string(), category,
    unitPrice: z.int().nonnegative(), status: z.enum(['AVAILABLE', 'OUT_OF_STOCK']),
    imageUrl: z.url().nullable(),
  })),
  pagination: paginationSchema,
  catalogUpdatedAt: z.iso.datetime().nullable(),
});

export const publicMenuKey = ['public-menu'] as const;

export async function fetchPublicMenu(base: string, query: { page: number; search: string; category?: string }, signal?: AbortSignal) {
  const params = new URLSearchParams({ page: String(query.page) });
  if (query.search) params.set('search', query.search);
  if (query.category) params.set('categoryId', query.category);
  return page.parse(await requestJson(`${base}/public/menu/items?${params}`, { credentials: 'omit', cache: 'no-store', signal }));
}

export async function fetchPublicMenuCategories(base: string, signal?: AbortSignal) {
  return z.array(category).parse(await requestJson(`${base}/public/menu/categories`, { credentials: 'omit', cache: 'no-store', signal }));
}
