import { z } from 'zod';

const entry = z.object({
  id: z.union([z.string(), z.int()]),
  createdAt: z.iso.datetime({ offset: true }),
  actor: z.object({ id: z.int(), fullName: z.string() }).nullable(),
  action: z.string(),
  entityType: z.string().nullable(),
  entityKey: z.json(),
  details: z.json(),
});

export type AuditEntry = z.infer<typeof entry>;
export const auditPageSchema = z.object({
  items: z.array(entry),
  pagination: z.object({ totalPages: z.int().nonnegative() }),
});
