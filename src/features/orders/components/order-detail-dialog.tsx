'use client';

import Link from 'next/link';
import { useId, type MouseEvent } from 'react';
import { Badge, Button, Group, Loader, Modal, Stack, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { paymentPath, type PaymentOrigin } from '@/features/payments';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { orderErrorKey } from '../api/orders.queries';
import { useOrder } from '../hooks/use-order';
import { vietnamClock } from '../order-time';
import { isPlainLeftClick, orderLocationView, payAction, paymentStateKey, posExit, type PosExitTarget } from '../pos-view';
import type { Order } from '../schemas/order.schema';
import type { TableBoardFilters } from '../table-sales-navigation';
import classes from './orders.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

/**
 * What the opening screen holds that the order does not: the POS cart's unsent lines and a running
 * confirmation. `askLeave` receives BH05's or BH06's address instead of following it while those
 * lines would be lost (`posExit`, PR #15 R1).
 */
export type PayGuard = { draftLines: number; confirming: boolean; askLeave?: (href: string) => void };

/**
 * "Xem đơn" (BH02Orders detail rows, BH04Detail): order facts and every line's four counts (UC-039 A02, D9),
 * with "Thanh toán" or "Xem biên lai" (BL-060 D15). `from` is where BH05's "Quay lại" leads; "Thanh toán"
 * follows the same rule as the cart (`payAction`, PR #15 B4).
 */
export function OrderDetailDialog({ orderId, onClose, from, guard, boardFilters }: {
  orderId: number | null; onClose: () => void; from: PaymentOrigin; guard: PayGuard; boardFilters?: TableBoardFilters;
}) {
  const { t } = useTranslation();
  const query = useOrder(orderId);
  const order = orderId !== null && query.data?.id === orderId ? query.data : null;
  const location = order && orderLocationView(order);
  const title = order && location ? (
    <span className={classes.orderDetailHeading}>
      <span>{t('orders.detail.orderTitle', { code: order.code })}</span>
      <span className={classes.orderDetailContext}>{t(location.key, location.values)}, {vietnamClock(order.createdAt)}</span>
    </span>
  ) : t('orders.detail.title');
  return (
    <Modal opened={orderId !== null} onClose={onClose} size={640} centered title={title} closeButtonProps={{ 'aria-label': t('orders.close') }}>
      {query.isError && !order ? (
        <Stack gap="sm" align="flex-start" role="alert">
          <Text size="sm">{t(orderErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('orders.retry')}</Button>
        </Stack>
      ) : !order ? (
        <Group justify="center" py="xl"><Loader size="sm" aria-label={t('orders.loading')} /></Group>
      ) : (
        <OrderDetail order={order} onClose={onClose} from={from} guard={guard} boardFilters={boardFilters} />
      )}
    </Modal>
  );
}

function OrderDetail({ order, onClose, from, guard, boardFilters }: {
  order: Order; onClose: () => void; from: PaymentOrigin; guard: PayGuard; boardFilters?: TableBoardFilters;
}) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const pay = payAction({ order, ...guard });
  // A modified click opens a new tab and keeps this POS and its draft: the browser handles it (R6).
  const leave = (target: PosExitTarget) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainLeftClick(event, event.currentTarget.getAttribute('target'))) return;
    if (!guard.askLeave || posExit({ target, order, ...guard }) !== 'ask') return;
    event.preventDefault();
    guard.askLeave(paymentPath(order.id, from, target === 'receipt', boardFilters));
  };
  const payReasonId = useId();
  const preparation = order.preparation.pendingUnits > 0
    ? t('orders.detail.pendingUnits', { count: order.preparation.pendingUnits })
    : t('orders.detail.allPrepared');
  return (
    <Stack gap="md">
      <dl className={classes.detailList}>
        <div className={classes.detailRow}>
          <dt>{t('orders.detail.payment')}</dt><dd>{t(paymentStateKey(order))}</dd>
        </div>
        <div className={classes.detailRow}>
          <dt>{t('orders.detail.preparation')}</dt><dd>{preparation}</dd>
        </div>
      </dl>
      {order.items.length > 0 && (
        <Table verticalSpacing="xs" fz="sm" className={`${tableStyles.table} ${classes.detailTable}`}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t('orders.detail.item')}</Table.Th>
              <Table.Th className={classes.orderDetailQuantity}>{t('orders.detail.quantity')}</Table.Th>
              <Table.Th className={classes.orderDetailPreparation}>{t('orders.detail.preparation')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {order.items.map((item) => {
              const { quantity, preparedQuantity, remainingQuantity, cancelledQuantity } = item;
              return (
                <Table.Tr key={item.id}>
                  <Table.Td>
                    {item.menuItem.name}
                    {item.notes && <Text size="xs" c="dimmed">{item.notes}</Text>}
                  </Table.Td>
                  <Table.Td className={classes.orderDetailQuantity}>{quantity}</Table.Td>
                  <Table.Td>
                    <Group gap={4}>
                      {remainingQuantity > 0 && (
                        <Badge color="warning" variant="light" size="sm" tt="none">
                          {t('orders.detail.remainingCount', { count: remainingQuantity })}
                        </Badge>
                      )}
                      {preparedQuantity > 0 && (
                        <Badge color="success" variant="light" size="sm" tt="none">
                          {preparedQuantity === quantity ? t('orders.lineStatus.PREPARED') : t('orders.detail.preparedCount', { count: preparedQuantity })}
                        </Badge>
                      )}
                      {cancelledQuantity > 0 && (
                        <Badge color="error" variant="light" size="sm" tt="none">
                          {cancelledQuantity === quantity ? t('orders.lineStatus.CANCELLED') : t('orders.detail.cancelledCount', { count: cancelledQuantity })}
                        </Badge>
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
      {pay.visible && pay.reasonKey && <Text id={payReasonId} size="xs" c="dimmed" ta="right">{t(pay.reasonKey)}</Text>}
      <Group justify="space-between" align="center" gap="sm" className={classes.orderDetailFooter}>
        <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('orders.close')}</Button>
        <Group justify="flex-end" gap="md" ml="auto">
          <Stack gap={0} ta="right">
            <Text size="sm" c="dimmed">{t('orders.detail.total')}</Text>
            <Text component="strong" size="lg" fw={700}>{formatMoney(order.amounts.total)}</Text>
          </Stack>
          {order.paymentState === 'PAID' && (
            <Button component={Link} href={paymentPath(order.id, from, true, boardFilters)} onClick={leave('receipt')} variant="default" size="sm">{t('orders.pos.cart.viewReceipt')}</Button>
          )}
          {pay.visible && (pay.disabled
            ? <Button size="sm" disabled aria-describedby={pay.reasonKey ? payReasonId : undefined}>{t(pay.labelKey)}</Button>
            : <Button component={Link} href={paymentPath(order.id, from, false, boardFilters)} onClick={leave('payment')} size="sm">{t(pay.labelKey)}</Button>)}
        </Group>
      </Group>
    </Stack>
  );
}
