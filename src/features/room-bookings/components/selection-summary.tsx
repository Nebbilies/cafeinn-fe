'use client';

import type { ReactNode } from 'react';
import { Group, Paper, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { useFormatDuration } from '../hooks/use-format-duration';
import classes from './room-booking.module.css';

type SelectionSummaryProps = {
  selection: {
    room: { code: string; name: string };
    startTime: string;
    endTime: string;
    minutes: number;
  } | null;
  amount?: number;
  pricePending?: boolean;
  retryPrice?: ReactNode;
  note?: string;
  /** Translation key of an inline message (selection rule or failed booking). */
  errorKey: string | null;
  actions?: ReactNode;
};

/** Card under the grid: selected slot and actions, or the instruction when nothing is selected. */
export function SelectionSummary({ selection, amount, pricePending, retryPrice, note, errorKey, actions }: SelectionSummaryProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const formatDuration = useFormatDuration();
  return (
    <Paper className={classes.summary} radius="md">
      {selection ? (
        <dl className={classes.selectionFacts}>
          <div>
            <dt><CafeIcon name="room" />{t('roomBookings.fields.room')}</dt>
            <dd><strong>{selection.room.name}</strong><small>{selection.room.code}</small></dd>
          </div>
          <div>
            <dt><CafeIcon name="clock" />{t('roomBookings.fields.time')}</dt>
            <dd><strong>{selection.startTime}–{selection.endTime}</strong><small>{formatDuration(selection.minutes)}</small></dd>
          </div>
          <div>
            <dt>{t('roomBookings.fields.estimate')}</dt>
            <dd aria-live="polite">
              {amount === undefined
                ? pricePending ? t('roomBookings.selection.loadingPrice') : retryPrice ?? '—'
                : <strong>{formatMoney(amount)}</strong>}
            </dd>
          </div>
        </dl>
      ) : (
        <>
          <Text fw={500}>{t('roomBookings.selection.none')}</Text>
          <Text size="sm" c="dimmed">{t('roomBookings.selection.instruction')}</Text>
        </>
      )}
      {note && <Text size="sm" c="dimmed">{note}</Text>}
      <Text size="sm" c="var(--cafe-status-error)" role="alert" className={classes.summaryError}>
        {errorKey ? t(errorKey) : ''}
      </Text>
      {selection && actions && <Group gap={8} className={classes.summaryActions}>{actions}</Group>}
    </Paper>
  );
}
