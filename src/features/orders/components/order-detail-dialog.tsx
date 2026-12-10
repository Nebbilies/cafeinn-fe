'use client';

import Link from 'next/link';
import { useId, type MouseEvent, type ReactNode } from 'react';
import { Button, Group, Loader, Modal, Stack, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { paymentPath, type PaymentOrigin } from '@/features/payments';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { orderErrorKey } from '../api/orders.queries';
import { useOrder } from '../hooks/use-order';
import { vietnamClock } from '../order-time';
import { isPlainLeftClick, lineStatusView, orderLocationView, payAction, paymentStateKey, posExit, type PosExitTarget } from '../pos-view';
import { lineProgress } from '../preparation-view';
import type { Order } from '../schemas/order.schema';
import classes from './orders.module.css';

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
export function OrderDetailDialog({ orderId, onClose, from, guard }: { orderId: number | null; onClose: () => void; from: PaymentOrigin; guard: PayGuard }) {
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
        <OrderDetail order={order} onClose={onClose} from={from} guard={guard} />
      )}
    </Modal>
  );
}

function OrderDetail({ order, onClose, from, guard }: { order: Order; onClose: () => void; from: PaymentOrigin; guard: PayGuard }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const pay = payAction({ order, ...guard });
  // A modified click opens a new tab and keeps this POS and its draft: the browser handles it (R6).
  const leave = (target: PosExitTarget) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainLeftClick(event, event.currentTarget.getAttribute('target'))) return;
    if (!guard.askLeave || posExit({ target, order, ...guard }) !== 'ask') return;
    event.preventDefault();
    guard.askLeave(paymentPath(order.id, from, target === 'receipt'));
  };
  const payReasonId = useId();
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
      {pay.visible && pay.reasonKey && <Text id={payReasonId} size="xs" c="dimmed" ta="right">{t(pay.reasonKey)}</Text>}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('orders.close')}</Button>
        {order.paymentState === 'PAID' && (
          <Button component={Link} href={paymentPath(order.id, from, true)} onClick={leave('receipt')} variant="default" size="sm">{t('orders.pos.cart.viewReceipt')}</Button>
        )}
        {pay.visible && (pay.disabled
          ? <Button size="sm" disabled aria-describedby={pay.reasonKey ? payReasonId : undefined}>{t(pay.labelKey)}</Button>
          : <Button component={Link} href={paymentPath(order.id, from)} onClick={leave('payment')} size="sm">{t(pay.labelKey)}</Button>)}
      </Group>
    </Stack>
  );
}
