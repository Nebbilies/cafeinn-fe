'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api';
import { liveRefundsEnabled } from '@/shared/config/env';
import { Anchor, Badge, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon, type CafeIconName } from '@/shared/ui/cafe-icon';
import type { ShiftWork } from '../schemas/shift-live.schema';
import classes from './live-shifts.module.css';

type WorkRow = {
  id: number;
  status?: { label: string; color: 'success' | 'warning' | 'error' | 'info' };
  subject?: string;
  facts: [label: string, value: string | number][];
};

export function LiveHandover({ work }: { work: ShiftWork }) {
  const { t } = useTranslation('shifts');
  const money = useFormatMoney();
  const permissions = useQuery(sessionQuery).data?.permissions;
  const refundPath = liveRefundsEnabled && permissions?.includes('refunds.approve') ? '/portal/adjustments'
    : liveRefundsEnabled && permissions?.includes('refunds.request') ? '/portal/sales/refunds' : null;
  const groups: { key: string; icon: CafeIconName; rows: WorkRow[] }[] = [
    { key: 'live.groups.orders', icon: 'menu-book', rows: work.orders.map(row => ({
      id: row.id,
      status: row.status === 'PAID'
        ? { label: t('backlog.state.ORDER.PAID'), color: 'success' }
        : { label: t('live.orderOpen'), color: 'info' },
      facts: [
        [t('backlog.paid'), money(row.collectedAmount)],
        [t('backlog.due'), money(row.remainingAmount)],
        [t('live.prepRemaining'), row.remainingPrepUnits ?? t('live.unknown')],
      ],
    })) },
    { key: 'live.groups.rentals', icon: 'room', rows: work.roomRentals.map(row => ({
      id: row.id,
      subject: row.contactName ?? undefined,
      facts: [
        [t('backlog.paid'), money(row.collectedAmount)],
        [t('backlog.due'), row.remainingAmount === null ? t('live.unknown') : money(row.remainingAmount)],
      ],
    })) },
    { key: 'live.groups.refunds', icon: 'receipt', rows: work.refundRequests.map(row => ({
      id: row.id,
      status: {
        label: t(`backlog.state.REFUND.${row.status}`),
        color: row.status === 'FAILED' ? 'error' : row.status === 'APPROVED' ? 'info' : 'warning',
      },
      facts: [[t('live.drawerAmount'), money(row.amount)]],
    })) },
    { key: 'live.groups.reconciliation', icon: 'info', rows: work.reconciliationTransactions.map(row => ({
      id: row.id,
      facts: [
        [t('live.drawerAmount'), money(row.amount)],
        [t('live.method'), t(row.method === 'CASH' ? 'live.cashMethod' : 'cash.transfers')],
      ],
    })) },
    { key: 'live.groups.pendingQr', icon: 'clock', rows: work.pendingQrTransactions.map(row => ({
      id: row.id,
      facts: [[t('live.drawerAmount'), money(row.amount)]],
    })) },
  ];
  const nonempty = groups.filter(({ rows }) => rows.length > 0);
  if (nonempty.length === 0) return <Text size="sm" c="dimmed">{t('backlog.empty')}</Text>;

  return <div>
    {nonempty.map(({ key, icon, rows }) => (
      <details key={key} className={classes.group}>
        <summary className={classes.groupTitle}>
          <CafeIcon name={icon} />
          <Text component="span" size="sm" fw={600}>{t(key)}</Text>
          <span className={classes.groupCount}>{rows.length}</span>
          <span className={classes.chevron}><CafeIcon name="chevron-down" /></span>
        </summary>
        <ul className={classes.entries} role="list">
          {rows.map(({ id, subject, status, facts }) => (
            <li key={id} className={classes.entry}>
              <div className={classes.entryHeading}>
                {key === 'live.groups.refunds' && refundPath
                  ? <Anchor component={Link} href={`${refundPath}?request=${id}`}>#{id}</Anchor>
                  : <Text component="strong" size="sm" fw={600}>#{id}</Text>}
                {subject && <Text component="span" size="sm">{subject}</Text>}
                {status && <Badge size="sm" color={status.color} classNames={{ root: classes.badge, label: classes.badgeLabel }}>{status.label}</Badge>}
              </div>
              <dl className={classes.facts}>
                {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
            </li>
          ))}
        </ul>
      </details>
    ))}
  </div>;
}