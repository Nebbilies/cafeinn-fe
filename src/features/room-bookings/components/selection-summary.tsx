'use client';

import type { ReactNode } from 'react';
import { Group, Paper, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { SelectionError } from '../room-schedule';
import classes from './room-booking.module.css';

type SelectionSummaryProps = {
  /** "P02 · Phòng Lá · 08:00–10:00" when a range is selected. */
  title: string | null;
  detail?: string | null;
  error: SelectionError | null;
  actions?: ReactNode;
};

/** Card under the grid: selected slot and actions, or the instruction when nothing is selected. */
export function SelectionSummary({ title, detail, error, actions }: SelectionSummaryProps) {
  const { t } = useTranslation();
  return (
    <Paper className={classes.summary} radius="md">
      <Text fw={500}>{title ?? t('roomBookings.selection.none')}</Text>
      <Text size="sm" c="dimmed">{title ? detail : t('roomBookings.selection.instruction')}</Text>
      <Text size="sm" c="var(--cafe-status-error)" role="alert" className={classes.summaryError}>
        {error ? t(`roomBookings.selection.errors.${error}`) : ''}
      </Text>
      {title && actions && <Group gap={8} className={classes.summaryActions}>{actions}</Group>}
    </Paper>
  );
}
