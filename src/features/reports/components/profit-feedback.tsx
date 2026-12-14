import { Button, Group, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';

const codes = new Set(['INVALID_INPUT', 'PROFIT_REPORT_NOT_FOUND', 'REPORT_SNAPSHOT_UNAVAILABLE', 'REPORT_VERSION_CONFLICT', 'REPORT_VERSION_LIMIT', 'REPORT_EXPENSES_CHANGED', 'REPORT_EXPENSE_EVIDENCE_REQUIRED', 'REPORT_DATA_INCOMPLETE', 'REPORT_REVENUE_CHANGED', 'REPORT_REVENUE_UNVERIFIED', 'REPORT_PERIOD_TOO_LARGE', 'REPORT_AMOUNT_OUT_OF_RANGE']);
export function ProfitError({ error }: { error: unknown }) {
  const { t } = useTranslation('profit');
  return <Text role="alert" c="error">{t(error instanceof ApiError && codes.has(error.code) ? 'errors.' + error.code : 'error')}</Text>;
}
export function ProfitDenied({ retry, pending }: { retry: () => void; pending: boolean }) {
  const { t } = useTranslation();
  return <Group><Text role="alert">{t('auth.errors.FORBIDDEN')}</Text><Button variant="default" loading={pending} onClick={retry}>{t('auth.retry')}</Button></Group>;
}

const issueKeys: Record<string, string> = {
  'Prepared quantities do not reconcile with the dated item preparation evidence.': 'preparation',
  'A surcharge is linked to a check-in with no guests.': 'checkIn',
  'A room checkout lacks a finalized charge or valid checkout time.': 'checkout',
  'A completed refund lacks verified completion or revenue impact evidence.': 'refund',
  'A successful refund transaction has no completed refund request.': 'unlinkedRefund',
  'Completed refunds exceed the original allocation amount.': 'overRefunded',
  'An effective deduction lacks valid date, amount or source evidence.': 'deduction',
  'A revenue reduction is recorded more than once.': 'duplicate',
  'Amount exceeds the report line limit.': 'amount',
};
export function RevenueIssue({ issue }: { issue: string }) {
  const { t } = useTranslation('profit');
  return <Text size="sm" c="error">{t(issueKeys[issue] ? 'issues.' + issueKeys[issue] : 'evidenceIssue')}</Text>;
}
