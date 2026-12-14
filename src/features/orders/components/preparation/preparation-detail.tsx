'use client';

import { Anchor, Button, Group, Loader, Paper, Stack, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { livePreparationEnabled } from '../../api/preparation.api';
import { orderErrorKey } from '../../api/orders.queries';
import { usePreparationOrder } from '../../hooks/use-preparation-order';
import { preparationLocationView } from '../../preparation-view';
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
  const finished = order.pendingUnits === 0;
  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start">
        <Stack gap={2}>
          <h2 className={classes.cartTitle}>{`${order.code} · ${t(location.key, location.values)}`}</h2>
          <Text size="sm"><WaitLabel oldestPendingAt={order.oldestPendingAt} deadlineAt={order.deadlineAt} serverTime={order.serverTime} receivedAt={receivedAt} variant="detail" /></Text>
        </Stack>
        {!livePreparationEnabled && <Anchor component="button" size="sm" onClick={() => onViewOrder(order.orderId)}>{t('orders.pos.cart.viewOrder')}</Anchor>}
      </Group>
      <Table verticalSpacing="xs" className={`${tableStyles.table} ${classes.detailTable}`}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('orders.preparation.columns.item')}</Table.Th>
            <Table.Th className={classes.colQuantity}>{t('orders.preparation.columns.quantity')}</Table.Th>
            <Table.Th>{t('orders.preparation.columns.status')}</Table.Th>
            <Table.Th>{t('orders.preparation.columns.actions')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {order.items.map((item) => <PreparationLine key={item.id} item={item} busy={busy} onPrepare={(line, quantity) => onPrepareLine(order, line, quantity)} />)}
        </Table.Tbody>
      </Table>
      <Text size="sm" role="alert" c="var(--cafe-status-error)">{error}</Text>
      {finished ? (
        <Group justify="space-between">
          <Text size="sm" role="status">{t('orders.preparation.finished')}</Text>
          <Button variant="default" size="sm" onClick={onShowPrepared}>{t('orders.preparation.showPrepared')}</Button>
        </Group>
      ) : (
        <Group justify="space-between">
          <Text size="xs" c="dimmed">{t('orders.preparation.hint')}</Text>
          <Button size="sm" loading={busy} onClick={() => onPrepareAll(order)}>{t('orders.preparation.prepareAll', { count: order.pendingUnits })}</Button>
        </Group>
      )}
    </Stack>
  );
}
