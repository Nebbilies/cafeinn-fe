'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button, Group, Loader, Modal, Stack, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { paymentPath, type PaymentOrigin } from '@/features/payments';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { orderErrorKey } from '../api/orders.queries';
import { useOrder } from '../hooks/use-order';
import { vietnamClock } from '../order-time';
import { lineStatusView, orderLocationView, paymentStateKey } from '../pos-view';
import { lineProgress } from '../preparation-view';
import type { Order } from '../schemas/order.schema';
import classes from './orders.module.css';

/**
 * "Xem đơn" (BH02Orders detail rows, BH04Detail): order facts and every line's four counts (UC-039 A02, D9),
 * with "Thanh toán" or "Xem biên lai" (BL-060 D15). `from` is where BH05's "Quay lại" leads.
 */
export function OrderDetailDialog({ orderId, onClose, from }: { orderId: number | null; onClose: () => void; from: PaymentOrigin }) {
  const { t } = useTranslation();
  const query = useOrder(orderId);
  const order = orderId !== null && query.data?.id === orderId ? query.data : null;
  return (
    <Modal opened={orderId !== null} onClose={onClose} size={640} centered title={t('orders.detail.title')} closeButtonProps={{ 'aria-label': t('orders.close') }}>
      {query.isError && !order ? (
        <Stack gap="sm" align="flex-start" role="alert">
          <Text size="sm">{t(orderErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('orders.retry')}</Button>
        </Stack>
      ) : !order ? (
        <Group justify="center" py="xl"><Loader size="sm" aria-label={t('orders.loading')} /></Group>
      ) : (
        <OrderDetail order={order} onClose={onClose} from={from} />
      )}
    </Modal>
  );
}

function OrderDetail({ order, onClose, from }: { order: Order; onClose: () => void; from: PaymentOrigin }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const location = orderLocationView(order);
  const rows: [string, ReactNode][] = [
    [t('orders.detail.code'), order.code],
    [t('orders.detail.location'), t(location.key, location.values)],
    [t('orders.detail.createdAt'), vietnamClock(order.createdAt, true)],
    [t('orders.detail.total'), formatMoney(order.amounts.total)],
    [t('orders.detail.payment'), t(paymentStateKey(order))],
    [t('orders.detail.preparation'), order.preparation.pendingUnits > 0
      ? t('orders.detail.pendingUnits', { count: order.preparation.pendingUnits })
      : t('orders.detail.allPrepared')],
  ];
  return (
    <Stack gap="md">
      <dl className={classes.detailList}>
        {rows.map(([label, value]) => <div key={label} className={classes.detailRow}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {order.items.length > 0 && (
        <Table verticalSpacing="xs" fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t('orders.detail.item')}</Table.Th>
              <Table.Th>{t('orders.detail.counts')}</Table.Th>
              <Table.Th>{t('orders.detail.status')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {order.items.map((item) => {
              const status = lineStatusView(item);
              return (
                <Table.Tr key={item.id}>
                  <Table.Td>
                    {item.menuItem.name}
                    {item.notes && <Text size="xs" c="dimmed">{item.notes}</Text>}
                  </Table.Td>
                  <Table.Td>{t('orders.progress', lineProgress(item))}</Table.Td>
                  <Table.Td>{t(status.key, status.values)}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('orders.close')}</Button>
        {order.paymentState === 'PAID' && (
          <Button component={Link} href={paymentPath(order.id, from, true)} variant="default" size="sm">{t('orders.pos.cart.viewReceipt')}</Button>
        )}
        {order.allowedActions.includes('PAY') && (
          <Button component={Link} href={paymentPath(order.id, from)} size="sm">{t('orders.pos.cart.pay')}</Button>
        )}
      </Group>
    </Stack>
  );
}
