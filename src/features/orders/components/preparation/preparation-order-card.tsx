'use client';

import { UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { preparationLocationView } from '../../preparation-view';
import type { PreparationOrderSummary } from '../../schemas/preparation.schema';
import { WaitLabel } from './wait-label';
import classes from '../orders.module.css';

/** Cafe/POS/PreparationOrder: code, location, units and the wait (pending tab only). */
export function PreparationOrderCard({ item, serverTime, receivedAt, selected, onSelect }: { item: PreparationOrderSummary; serverTime: string; receivedAt: number; selected: boolean; onSelect: (orderId: number) => void }) {
  const { t } = useTranslation();
  const location = preparationLocationView(item);
  return (
    <UnstyledButton className={classes.queueCard} aria-current={selected || undefined} onClick={() => onSelect(item.orderId)}>
      <span className={classes.queueCardRow}>
        <span className={classes.queueCode}>{item.code}</span>
        <span className={classes.queueLocation}>{t(location.key, location.values)}</span>
      </span>
      <span className={classes.queueCardRow}>
        <span className={classes.queueUnits}>{t('orders.preparation.units', { pending: item.pendingUnits, prepared: item.preparedUnits })}</span>
        <WaitLabel oldestPendingAt={item.oldestPendingAt} deadlineAt={item.deadlineAt} serverTime={serverTime} receivedAt={receivedAt} variant="card" />
      </span>
    </UnstyledButton>
  );
}
