import { z } from 'zod';

export const auditEntrySchema = z.object({
  id: z.string().regex(/^[1-9]\d{0,18}$/),
  createdAt: z.iso.datetime(),
  actor: z.object({ id: z.int(), fullName: z.string() }).nullable(),
  action: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().regex(/^[1-9]\d{0,15}$/).nullable(),
});

export const auditDetailSchema = auditEntrySchema.extend({
  details: z.record(z.string(), z.json()).nullable(),
  related: z.object({
    orderIds: z.array(z.int().positive()),
    transactionIds: z.array(z.int().positive()),
    shiftIds: z.array(z.int().positive()),
  }),
});

export const auditPageSchema = z.object({
  items: z.array(auditEntrySchema),
  pagination: z.object({
    page: z.int().positive(), pageSize: z.int().min(1).max(50),
    totalItems: z.int().nonnegative(), totalPages: z.int().nonnegative(),
  }),
});
