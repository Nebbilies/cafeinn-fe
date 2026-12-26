import { Badge } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import classes from './live-finance.module.css';

const statusColors = {
  PENDING_APPROVAL: 'warning',
  APPROVED: 'info',
  REJECTED: 'neutral',
  COMPLETED: 'success',
  FAILED: 'error',
  PENDING_RECONCILIATION: 'warning',
} as const;

export function LiveFinanceStatus({ status }: { status: keyof typeof statusColors }) {
  const { t } = useTranslation('refunds');
  return <Badge variant="light" color={statusColors[status]} classNames={{ root: classes.badge, label: classes.badgeLabel }}>
    {t(status === 'PENDING_RECONCILIATION' ? 'live.pending' : `status.${status}`)}
  </Badge>;
}
