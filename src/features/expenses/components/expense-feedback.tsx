import { Button, Group, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';

const codes = new Set(['INVALID_INPUT', 'EXPENSE_NOT_FOUND', 'EXPENSE_SOURCE_CONFLICT', 'EXPENSE_SOURCE_IMMUTABLE', 'EXPENSE_STATE_CONFLICT']);
export function ExpenseError({ error }: { error: unknown }) {
  const { t } = useTranslation('expenses');
  const key = error instanceof ApiError && codes.has(error.code) ? 'errors.' + error.code : 'loadError';
  return <Text role="alert" c="error">{t(key)}</Text>;
}
export function ExpenseDenied({ retry, pending }: { retry: () => void; pending: boolean }) {
  const { t } = useTranslation();
  return <Group><Text role="alert">{t('auth.errors.FORBIDDEN')}</Text><Button variant="default" loading={pending} onClick={retry}>{t('auth.retry')}</Button></Group>;
}
