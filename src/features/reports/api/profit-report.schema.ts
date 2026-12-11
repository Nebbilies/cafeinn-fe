import { z } from 'zod';
import { calendarDate, reportPeriodSchema } from '../../../shared/lib/calendar-date.ts';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';

export const revenueCodes = ['A', 'B', 'C', 'D'] as const;
export const costCodes = ['F', 'H1', 'H2', 'H3', 'H4', 'H5'] as const;
export const profitLineCodes = [...revenueCodes, ...costCodes] as const;
export const reportStatuses = ['PROVISIONAL', 'CHECKED'] as const;
const money = z.int().nullable();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const note = z.string().trim().min(1).max(255);
const confirmation = z.strictObject({ code: z.enum(profitLineCodes), digest, note });
export const createProfitReportSchema = z.strictObject({
  fromDate: calendarDate, toDate: calendarDate, notes: note.optional(),
  expenseConfirmations: z.array(confirmation.extend({ code: z.enum(costCodes) })).max(6).default([]),
  revenueConfirmations: z.array(confirmation.extend({ code: z.enum(revenueCodes) })).max(4).default([]),
}).refine(value => value.fromDate <= value.toDate)
  .refine(value => [value.expenseConfirmations, value.revenueConfirmations].every(lines => new Set(lines.map(line => line.code)).size === lines.length));
export const profitSummarySchema = z.object({
  id: z.int().positive(), fromDate: calendarDate, toDate: calendarDate, version: z.int().positive(), currency: z.literal('VND'),
  status: z.enum(reportStatuses), dataCompleteness: z.enum(['COMPLETE', 'MISSING_DATA']),
  createdAt: z.iso.datetime(), checkedAt: z.iso.datetime().nullable(), reviewerId: z.int().nullable(), notes: z.string().nullable(),
});
const expenseEvidence = z.object({
  expenseDigest: digest, confirmedById: z.int().nullable(), entries: z.array(z.object({
    id: z.int(), revision: z.int(), sourceCode: z.string().nullable(), amount: z.int(), occurredOn: calendarDate,
    allocationEndsOn: calendarDate.nullable(), monthlyStatementReceivedOn: calendarDate.nullable(),
    documentNumber: z.string().nullable(), allocationBasis: z.string().nullable(), description: z.string(),
  })),
});
const revenueEvidence = z.object({
  revenueDigest: digest.optional(), confirmedById: z.int().positive().nullable().optional(),
  entries: z.array(z.object({ sourceId: z.string(), amount: z.int().nonnegative(), occurredOn: calendarDate, occurredAt: z.iso.datetime().optional(), reference: z.string().optional() })),
});
export const profitReportSchema = profitSummarySchema.extend({
  createdById: z.int().nullable(), scope: z.string(),
  lines: z.array(z.object({
    code: z.enum(profitLineCodes), amount: money, dataStatus: z.enum(['AVAILABLE', 'NO_ACTIVITY', 'MISSING_DATA']), notes: z.string().nullable(),
    expenseEvidence: expenseEvidence.nullable(), revenueEvidence: revenueEvidence.nullable().optional(),
  })).length(10).refine(lines => new Set(lines.map(line => line.code)).size === 10),
  totals: z.object({ E: money, G: money, H: money, I: money, J: z.number().nullable(), outcome: z.enum(['PROFIT', 'LOSS', 'BREAK_EVEN']).nullable() }),
});
export const profitListSchema = z.object({ items: z.array(profitSummarySchema), pagination: paginationSchema });
const previewLine = z.object({ code: z.enum(profitLineCodes), recordedAmount: money, entryCount: z.int().nonnegative(), digest, canConfirm: z.boolean() });
export const expensePreviewSchema = reportPeriodSchema.safeExtend({ categories: z.array(previewLine.extend({ code: z.enum(costCodes), recordedAmount: z.int() })).length(6) });
export const revenuePreviewSchema = reportPeriodSchema.safeExtend({ lines: z.array(previewLine.extend({ code: z.enum(revenueCodes), issues: z.array(z.string()) })).length(4) });
export type ProfitReport = z.infer<typeof profitReportSchema>;
export type ProfitSummary = z.infer<typeof profitSummarySchema>;
export type ProfitPeriod = z.infer<typeof reportPeriodSchema>;
export type ProfitReportInput = z.infer<typeof createProfitReportSchema>;
export type PreviewLine = z.infer<typeof previewLine> & { issues?: string[] };
export type ProfitListFilters = ProfitPeriod & { page: number; pageSize: number; status: '' | (typeof reportStatuses)[number] };
