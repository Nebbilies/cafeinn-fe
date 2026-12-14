import type { Expense } from '../../src/features/expenses/api/expenses.schema.ts';
import { profitLineCodes, type ProfitReport } from '../../src/features/reports/api/profit-report.schema.ts';

export const expenseResponse: Expense = {
  id: 1, category: 'H4', amount: 500_000, occurredOn: '2026-12-31', allocationEndsOn: '2026-11-30', monthlyStatementReceivedOn: '2026-12-02',
  sourceCode: 'UTILITY/2026-11', documentNumber: 'ELEC-11', allocationBasis: 'November electricity statement', description: 'Electricity',
  revision: 1, voidedAt: null, createdAt: '2026-12-02T03:00:00.000Z', updatedAt: '2026-12-02T03:00:00.000Z',
};
const amounts: Record<string, number> = { A: 100_000, B: 20_000, C: 30_000, D: 5_000, F: 40_000, H1: 15_000, H2: 10_000, H3: 20_000, H4: 1_000, H5: 2_000 };
export function savedProfitReport(kind: 'complete' | 'missing' | 'zero' | 'loss' = 'complete', id = 1): ProfitReport {
  const zero = kind === 'zero';
  const missing = kind === 'missing';
  const recordedAmounts: Record<string, number> = { ...amounts, ...(kind === 'loss' && { F: 147_000 }) };
  return {
    id, version: id, fromDate: '2026-12-01', toDate: '2026-12-31', currency: 'VND', status: id === 1 ? 'CHECKED' : 'PROVISIONAL',
    dataCompleteness: missing ? 'MISSING_DATA' : 'COMPLETE', createdById: 1, reviewerId: id === 1 ? 1 : null,
    checkedAt: id === 1 ? '2026-12-06T04:00:00.000Z' : null, createdAt: '2026-12-06T03:00:00.000Z', notes: null,
    scope: 'Operating profit excludes financing costs and income tax.',
    lines: profitLineCodes.map(code => ({
      code, amount: missing && ['F', 'H5'].includes(code) ? null : zero ? 0 : recordedAmounts[code],
      dataStatus: missing && ['F', 'H5'].includes(code) ? 'MISSING_DATA' : zero ? 'NO_ACTIVITY' : 'AVAILABLE', notes: 'Reconciled fixture source',
      expenseEvidence: code === 'F' || code.startsWith('H') ? {
        expenseDigest: 'a'.repeat(64), confirmedById: missing && ['F', 'H5'].includes(code) ? null : 1,
        entries: zero ? [] : [{ ...expenseResponse, id: 1, revision: 1, amount: recordedAmounts[code] }],
      } : null,
      ...(['A', 'B', 'C', 'D'].includes(code) && { revenueEvidence: {
        revenueDigest: 'b'.repeat(64), confirmedById: 1,
        entries: zero ? [] : [{ sourceId: code + ':1', amount: amounts[code], occurredOn: '2026-12-06', reference: 'Recorded service evidence' }],
      } }),
    })),
    totals: missing ? { E: 145_000, G: null, H: null, I: null, J: null, outcome: null }
      : zero ? { E: 0, G: 0, H: 0, I: 0, J: null, outcome: 'BREAK_EVEN' }
        : kind === 'loss' ? { E: 145_000, G: -2_000, H: 48_000, I: -50_000, J: -34.48275862068966, outcome: 'LOSS' }
          : { E: 145_000, G: 105_000, H: 48_000, I: 57_000, J: 39.310344827586206, outcome: 'PROFIT' },
  };
}
