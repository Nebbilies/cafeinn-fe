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
  const pending = item.pendingUnits > 0;
  return (
    <UnstyledButton className={classes.queueCard} aria-current={selected || undefined} onClick={() => onSelect(item.orderId)}>
      <span className={classes.queueCardRow}>
        <span className={classes.queueCode}>{item.code}</span>
        <span className={classes.queueLocation}>
          {t(location.key, location.values)}
          {location.roomCode && <span className={classes.roomCode}>{location.roomCode}</span>}
        </span>
      </span>
      <span className={classes.queueCardRow}>
        <span className={classes.queueUnits}>
          {pending && t('orders.preparation.pendingUnits', { count: item.pendingUnits })}
          {!pending && item.refundHeldUnits > 0 && t('orders.preparation.refundHeldUnits', { count: item.refundHeldUnits })}
          {!pending && item.refundHeldUnits === 0 && t('orders.preparation.preparedUnits', { count: item.preparedUnits })}
        </span>
        <WaitLabel oldestPendingAt={item.oldestPendingAt} deadlineAt={item.deadlineAt} serverTime={serverTime} receivedAt={receivedAt} variant="card" />
      </span>
    </UnstyledButton>
  );
}
