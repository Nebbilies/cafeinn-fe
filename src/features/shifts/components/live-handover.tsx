'use client';

import { Fragment } from 'react';
import { List, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '../../../shared/hooks/use-format-money';
import type { ShiftWork } from '../schemas/shift-live.schema';

export function LiveHandover({ work }: { work: ShiftWork }) {
  const { t } = useTranslation('shifts');
  const money = useFormatMoney();
  const groups = [
    { key: 'live.groups.orders', rows: work.orders.map(row => ({
      id: row.id, detail: t('live.orderWork', {
        collected: money(row.collectedAmount), remaining: money(row.remainingAmount),
        units: row.remainingPrepUnits ?? t('live.unknown'),
      }),
    })) },
    { key: 'live.groups.rentals', rows: work.roomRentals.map(row => ({
      id: row.id, detail: t('live.rentalWork', {
        collected: money(row.collectedAmount),
        remaining: row.remainingAmount === null ? t('live.unknown') : money(row.remainingAmount),
      }),
    })) },
    { key: 'live.groups.refunds', rows: work.refundRequests.map(row => ({ id: row.id, detail: money(row.amount) })) },
    { key: 'live.groups.reconciliation', rows: work.reconciliationTransactions.map(row => ({ id: row.id, detail: money(row.amount) })) },
    { key: 'live.groups.pendingQr', rows: work.pendingQrTransactions.map(row => ({ id: row.id, detail: money(row.amount) })) },
  ];
  return <Stack gap="xs">
    {groups.map(({ key, rows }) => <Fragment key={key}>
      <Text fw={600}>{t(key, { count: rows.length })}</Text>
      {rows.length > 0 && <List>{rows.map(row => <List.Item key={row.id}>#{row.id} · {row.detail}</List.Item>)}</List>}
    </Fragment>)}
  </Stack>;
}
