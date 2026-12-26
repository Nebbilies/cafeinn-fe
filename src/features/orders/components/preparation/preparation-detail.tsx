'use client';

import { LiveSourceAction } from '@/features/refunds';
import { liveRefundsEnabled } from '@/shared/config/env';
import { Anchor, Button, Group, Loader, Paper, Stack, Table, Text } from '@mantine/core';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { livePreparationEnabled } from '../../api/preparation.api';
import { orderErrorKey } from '../../api/orders.queries';
import { usePreparationOrder } from '../../hooks/use-preparation-order';
import { vietnamClock } from '../../order-time';
import { maxPreparationLinesPerRequest, pendingPreparationLines, preparationLocationView } from '../../preparation-view';
import type { OrderItem } from '../../schemas/order.schema';
import type { PreparationOrder } from '../../schemas/preparation.schema';
import { PreparationLine } from './preparation-line';
import { WaitLabel } from './wait-label';
import classes from '../orders.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

type PreparationDetailProps = {
  orderId: number | null;
  busy: boolean;
  error: string | null;
  onPrepareLine: (order: PreparationOrder, item: OrderItem, quantity: number) => void;
  onPrepareAll: (order: PreparationOrder) => void;
  onViewOrder: (orderId: number) => void;
  onShowPrepared: () => void;
};

/** Cafe/POS/PreparationDetail (648px): send time and deadline, the lines and "Làm xong tất cả". */
export function PreparationDetail({ orderId, ...props }: PreparationDetailProps) {
  const { t } = useTranslation();
  const query = usePreparationOrder(orderId);
  const order = orderId !== null && query.data?.orderId === orderId ? query.data : null;

  const body = () => {
    if (orderId === null) return <Text size="sm" c="dimmed">{t('orders.preparation.selectOrder')}</Text>;
    if (query.isError && !order) {
      return (
        <Stack gap="xs" align="flex-start" role="alert">
          <Text size="sm">{t(orderErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('orders.retry')}</Button>
        </Stack>
      );
    }
    if (!order) return <Loader size="sm" aria-label={t('orders.loading')} />;
    return <DetailBody order={order} receivedAt={query.dataUpdatedAt} {...props} />;
  };

  return (
    <Paper withBorder radius="md" className={classes.detail} component="section" aria-label={t('orders.preparation.detail')}>
      {body()}
    </Paper>
  );
}

function DetailBody({ order, receivedAt, busy, error, onPrepareLine, onPrepareAll, onViewOrder, onShowPrepared }: { order: PreparationOrder; receivedAt: number } & Omit<PreparationDetailProps, 'orderId'>) {
  const { t } = useTranslation();
  const location = preparationLocationView(order);
  const locationName = t(location.key, location.values);
  const locationLabel = location.roomCode ? `${locationName} (${location.roomCode})` : locationName;
  const finished = order.pendingUnits === 0;
  const overBulkLimit = livePreparationEnabled && pendingPreparationLines(order.items).length > maxPreparationLinesPerRequest;
  return (
    <Stack gap="md" className={classes.preparationDetailBody}>
      <Group justify="space-between" align="flex-start">
        <Stack gap={2}>
          <h2 className={classes.cartTitle}>{t('orders.detail.orderTitle', { code: order.code })}</h2>
          <Text size="sm" c="dimmed">
            {order.oldestPendingAt
              ? t('orders.preparation.locationAndSentAt', { location: locationLabel, time: vietnamClock(order.oldestPendingAt, true) })
              : locationLabel}
          </Text>
          <WaitLabel oldestPendingAt={order.oldestPendingAt} deadlineAt={order.deadlineAt} serverTime={order.serverTime} receivedAt={receivedAt} variant="detail" />
        </Stack>
        {!livePreparationEnabled && <Anchor component="button" size="sm" onClick={() => onViewOrder(order.orderId)}>{t('orders.pos.cart.viewOrder')}</Anchor>}
      </Group>
      <Table.ScrollContainer minWidth={480} type="native">
        <Table verticalSpacing="xs" className={`${tableStyles.table} ${classes.preparationTable}`}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t('orders.preparation.columns.item')}</Table.Th>
              <Table.Th className={classes.colQuantity}>{t('orders.preparation.columns.quantity')}</Table.Th>
              <Table.Th className={classes.preparationStatus}>{t('orders.detail.preparation')}</Table.Th>
              <Table.Th className={classes.preparationActions}>{t('orders.preparation.columns.actions')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {order.items.map((item) => <Fragment key={item.id}>
              <PreparationLine item={item} busy={busy} onPrepare={(line, quantity) => onPrepareLine(order, line, quantity)} />
              {livePreparationEnabled && liveRefundsEnabled && <Table.Tr><Table.Td colSpan={4}>
                <LiveSourceAction action={{ kind: 'item', orderId: order.orderId, itemId: item.id, remaining: item.remainingQuantity }} />
              </Table.Td></Table.Tr>}
            </Fragment>)}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {error && <Text size="sm" role="alert" c="var(--cafe-status-error)">{error}</Text>}
      <Group component="footer" justify="space-between" className={classes.preparationDetailFooter}>
        {finished ? (
          <>
            <Text size="sm" role="status">{t(order.refundHeldUnits > 0 ? 'orders.preparation.onlyRefundHeld' : 'orders.preparation.finished')}</Text>
            {order.refundHeldUnits === 0 && <Button variant="default" size="sm" onClick={onShowPrepared}>{t('orders.preparation.showPrepared')}</Button>}
          </>
        ) : (
          <>
            {overBulkLimit && (
              <Text size="sm" c="dimmed">{t('orders.preparation.bulkLimit', { count: maxPreparationLinesPerRequest })}</Text>
            )}
            <Button ml="auto" size="sm" loading={busy} disabled={overBulkLimit} onClick={() => onPrepareAll(order)}>{t('orders.preparation.prepareAll', { count: order.pendingUnits })}</Button>
          </>
        )}
      </Group>
    </Stack>
  );
}
