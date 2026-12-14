'use client';

import { Badge, VisuallyHidden } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { useTickingNow } from '../../hooks/use-ticking-now';
import { preparationClockTime, waitView } from '../../preparation-view';
import classes from '../orders.module.css';

type WaitLabelProps = {
  oldestPendingAt: string | null;
  deadlineAt: string | null;
  serverTime?: string;
  receivedAt: number;
  variant: 'card' | 'detail';
};

/** Keeps the ticking clock local to the wait label. */
export function WaitLabel({ oldestPendingAt, deadlineAt, serverTime, receivedAt, variant }: WaitLabelProps) {
  const { t } = useTranslation();
  const now = useTickingNow();
  const serverNow = preparationClockTime(now, receivedAt, serverTime);
  const wait = waitView({ oldestPendingAt, deadlineAt, now: serverNow });
  if (!wait) return null;
  const totalMinutes = wait.overdue ? wait.overdueMinutes : wait.elapsedMinutes;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  let duration = t('orders.preparation.durationMinutes', { count: minutes });
  if (hours > 0) {
    duration = t('orders.preparation.durationHoursAndMinutes', { hours, minutes });
  } else if (minutes === 0) {
    duration = t('orders.preparation.lessThanMinute');
  }

  if (variant === 'card' && !wait.overdue) {
    const label = t('orders.preparation.waited', { duration });
    return (
      <span className={`${classes.waitStatus} ${classes.waiting}`} title={label}>
        <CafeIcon name="clock" size={14} />
        <span aria-hidden="true">{duration}</span>
        <VisuallyHidden component="span">{label}</VisuallyHidden>
      </span>
    );
  }
  return (
    <span className={classes.waitStatus}>
      {variant === 'detail' && (
        <span className={classes.waiting}>{t('orders.preparation.deadline', { time: wait.deadline })}</span>
      )}
      {wait.overdue && (
        <Badge component="span" color="warning" variant="light" size="sm" tt="none" leftSection={<CafeIcon name="clock" size={12} />}>
          {t('orders.preparation.overdueBy', { duration })}
        </Badge>
      )}
    </span>
  );
}
