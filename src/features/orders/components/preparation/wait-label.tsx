'use client';

import { useTranslation } from 'react-i18next';
import { useTickingNow } from '../../hooks/use-ticking-now';
import { waitView } from '../../preparation-view';
import classes from '../orders.module.css';

type WaitLabelProps = {
  oldestPendingAt: string | null;
  deadlineAt: string | null;
  /** Card: "Chờ lâu nhất 05:20" or "Deadline 20:50 · Quá hạn". Detail: "Gửi lúc 20:42:00 · Deadline 20:50". */
  variant: 'card' | 'detail';
};

/**
 * The only part of BH04 that changes every second (R17): it owns the one-second clock, so the
 * queue and the detail table re-render only when their data change.
 */
export function WaitLabel({ oldestPendingAt, deadlineAt, variant }: WaitLabelProps) {
  const { t } = useTranslation();
  const now = useTickingNow(1000);
  const wait = waitView({ oldestPendingAt, deadlineAt, now });
  if (!wait) return null;
  const overdue = wait.overdue ? ` · ${t('orders.preparation.overdue')}` : '';
  const text = variant === 'detail'
    ? `${t('orders.preparation.sentAt', { time: wait.sentAt })} · ${t('orders.preparation.deadline', { time: wait.deadline })}${overdue}`
    : wait.overdue
      ? `${t('orders.preparation.deadline', { time: wait.deadline })}${overdue}`
      : t('orders.preparation.longestWait', { elapsed: wait.elapsed });
  return <span className={wait.overdue ? classes.overdue : classes.waiting}>{text}</span>;
}
