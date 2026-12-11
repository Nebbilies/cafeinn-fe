import { z } from 'zod';
import { calendarDate, validOptionalDates } from '../../../shared/lib/calendar-date.ts';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';

export const expenseCategories = ['F', 'H1', 'H2', 'H3', 'H4', 'H5'] as const;
export const expenseSorts = ['occurredOn.desc', 'occurredOn.asc'] as const;
export const maxExpenseAmount = 4_294_967_295;
const text = z.string().trim().min(1).max(255);
const fields = z.strictObject({
  sourceCode: z.string().trim().max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/).toUpperCase(),
  category: z.enum(expenseCategories), amount: z.int().min(1).max(maxExpenseAmount),
  allocationEndsOn: calendarDate, monthlyStatementReceivedOn: calendarDate.nullable().optional(),
  documentNumber: z.string().trim().min(1).max(50).nullable().optional(),
  allocationBasis: text.nullable().optional(), description: text,
});
export const expenseInputSchema = fields.superRefine((value, context) => {
  if ((value.category === 'F' || value.monthlyStatementReceivedOn) && !value.allocationBasis)
    context.addIssue({ code: 'custom', path: ['allocationBasis'], message: 'allocationBasis' });
  if (value.monthlyStatementReceivedOn && calendarDate.safeParse(value.allocationEndsOn).success) {
    const nextDay = new Date(value.allocationEndsOn + 'T00:00:00Z');
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    if (nextDay.getUTCDate() !== 1)
      context.addIssue({ code: 'custom', path: ['allocationEndsOn'], message: 'monthEnd' });
  }
});
export const expensePatchSchema = fields.partial().extend({ revision: z.int().min(1).max(maxExpenseAmount), reason: text })
  .refine(value => Object.keys(value).some(key => key !== 'revision' && key !== 'reason'));
export const expenseCancellationSchema = z.strictObject({ revision: z.int().min(1).max(maxExpenseAmount), reason: text });
export const expenseSchema = z.object({
  id: z.int().positive(), category: z.enum(expenseCategories), amount: z.int().nonnegative(), occurredOn: calendarDate,
  allocationEndsOn: calendarDate.nullable(), monthlyStatementReceivedOn: calendarDate.nullable(), sourceCode: z.string().nullable(),
  documentNumber: z.string().nullable(), allocationBasis: z.string().nullable(), description: z.string(),
  revision: z.int().positive(), voidedAt: z.iso.datetime().nullable(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
});
export const expenseListSchema = z.object({ items: z.array(expenseSchema), pagination: paginationSchema });
export const expenseFiltersSchema = z.strictObject({
  fromDate: z.string(), toDate: z.string(), category: z.enum(['', ...expenseCategories]),
  status: z.enum(['active', 'voided', 'all']), sort: z.enum(expenseSorts),
  page: z.int().positive(), pageSize: z.int().min(1).max(50),
}).refine(value => validOptionalDates(value.fromDate, value.toDate));

export type Expense = z.infer<typeof expenseSchema>;
export type ExpenseInput = z.infer<typeof expenseInputSchema>;
export type ExpenseFilters = z.infer<typeof expenseFiltersSchema>;
