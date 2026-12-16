'use client';

import { Button, Group, Paper, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useSignOut } from '@/features/portal';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { ClosedShift } from '../schemas/shift.schema';
import { signedMoney } from '../shift-view';
import { BacklogList } from './backlog-list';
import { CashRow, CashRows } from './cash-rows';
import classes from './shifts.module.css';

/** BH12 "Ca đã chốt": the stored record, read-only (S12), and the way to the next shift. */
export function ClosedShiftSummary({ shift, onOpenShift }: { shift: ClosedShift; onOpenShift: () => void }) {
  const { t } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  const signOut = useSignOut();
  return (
    <div className={classes.workspace}>
      <Paper withBorder radius="md" className={classes.panel} component="section" aria-label={t('closed.result')}>
        <h2 className={classes.panelTitle}>{t('closed.result')}</h2>
        <dl className={`${classes.rows} ${classes.cashFocus}`}>
          <CashRow label={t('closed.counted')} strong>{formatMoney(shift.countedCash)}</CashRow>
          <CashRow label={t('cash.difference')} strong>{signedMoney(shift.difference, formatMoney)}</CashRow>
          <CashRow label={t('cash.expected')}>{formatMoney(shift.cash.expected)}</CashRow>
        </dl>
        {shift.explanation && (
          <div className={classes.explanation}>
            <h3 className={classes.sectionTitle}>{t('closed.explanation')}</h3>
            <Text size="sm">{shift.explanation}</Text>
          </div>
        )}
        <CashRows cash={shift.cash} />
        <dl className={`${classes.rows} ${classes.cashSubgroup}`}>
          <CashRow label={t('closed.collections')}>{shift.cash.collectionCount}</CashRow>
        </dl>
      </Paper>
      <Paper withBorder radius="md" className={classes.panel} component="section" aria-label={t('closed.backlog')}>
        <h2 className={classes.panelTitle}>{t('closed.backlog')}</h2>
        <BacklogList entries={shift.backlog} />
      </Paper>
      <Paper withBorder radius="md" className={classes.shiftActions}>
        {signOut.isError && <Text className={classes.error} role="alert">{t('closed.signOutFailed')}</Text>}
        <Group className={classes.summaryActions} gap="sm">
          <Button onClick={onOpenShift}>{t('closed.openNext')}</Button>
          <Button variant="default" loading={signOut.isPending} onClick={() => signOut.mutate()}>{t('closed.signOut')}</Button>
        </Group>
      </Paper>
    </div>
  );
}
