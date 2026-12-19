import { z } from 'zod';

export const listPageSizes = [10, 25, 50] as const;

export const paginationSchema = z.object({
  page: z.int().positive(), pageSize: z.int().min(1).max(50), totalItems: z.int().nonnegative(), totalPages: z.int().nonnegative(),
});
