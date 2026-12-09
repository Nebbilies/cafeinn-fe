'use client';

import { useId, type ReactNode } from 'react';
import { Alert, Anchor, Button, Loader, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { draftEstimate, draftUnits, paymentStatusKey, type ConfirmState, type Draft, type DraftLine } from '../../pos-view';
import type { Order, OrderItem } from '../../schemas/order.schema';
import { DraftLineRow, SentLine } from './order-line';
import { OrderTotals } from './order-totals';
import classes from '../orders.module.css';

export type PanelMessage = { text: string; tone: 'error' | 'info' };

type OrderPanelProps = {
  title: string;
  order: Order | null;
  orderState: 'loading' | 'error' | 'ready';
  onRetryOrder: () => void;
  draft: Draft;
  rejectedItemId: number | null;
  pendingItemIds: ReadonlySet<number>;
  shiftClosed: boolean;
  confirm: ConfirmState;
  confirmLabel: string;
  /** A confirmation is sending the draft: the draft lines are locked. */
  confirming: boolean;
  message: PanelMessage | null;
  /** Extra actions under the confirm button (D21 "Đơn mang đi mới"). */
  footer?: ReactNode;
  onConfirm: () => void;
  onDraftIncrement: (key: number) => void;
  onDraftDecrement: (key: number) => void;
  onDraftRemove: (key: number) => void;
  onDraftEdit: (line: DraftLine) => void;
  onChangeSent: (item: OrderItem, quantity: number) => void;
  onViewOrder: (order: Order) => void;
};

/** BH03 cart (320px): sent lines with status, draft lines, totals, confirm and the payment boundary. */
export function OrderPanel(props: OrderPanelProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  const { order, draft, confirm } = props;
  const units = order ? order.items.reduce((sum, item) => sum + item.quantity - item.cancelledQuantity, 0) : 0;
  const draftCount = draftUnits(draft);

  return (
    <Paper withBorder radius="md" className={classes.cart} aria-label={props.title} component="section">
      <Stack gap={2}>
        <h2 className={classes.cartTitle}>{props.title}</h2>
        <Text size="sm" c="dimmed">
          {order
            ? <>{t('orders.pos.cart.orderLine', { code: order.code, count: units, status: t(paymentStatusKey(order)) })} · <Anchor component="button" size="sm" onClick={() => props.onViewOrder(order)}>{t('orders.pos.cart.viewOrder')}</Anchor></>
            : props.orderState === 'ready' ? t('orders.pos.cart.newOrder') : null}
        </Text>
      </Stack>

      {props.shiftClosed && (
        <Alert color="var(--cafe-status-warning)" variant="light" icon={<CafeIcon name="info" size={18} />} p="xs">
          <Text size="sm">{t('orders.pos.shift.closedBanner')}</Text>
        </Alert>
      )}

      {props.orderState === 'loading' && <Loader size="sm" aria-label={t('orders.loading')} />}
      {props.orderState === 'error' && (
        <Stack gap="xs" align="flex-start" role="alert">
          <Text size="sm">{t('orders.pos.cart.loadError')}</Text>
          <Button variant="default" size="sm" onClick={props.onRetryOrder}>{t('orders.retry')}</Button>
        </Stack>
      )}

      {order && order.items.length > 0 && (
        <ul className={classes.lines} aria-label={t('orders.pos.cart.sent')}>
          {order.items.map((item) => (
            <SentLine key={item.id} order={order} item={item} pending={props.pendingItemIds.has(item.id)} onChange={props.onChangeSent} />
          ))}
        </ul>
      )}

      {draft.lines.length > 0 && (
        <>
          <p className={classes.sectionLabel}>{t('orders.pos.cart.unsent', { count: draftCount })}</p>
          <ul className={classes.lines} aria-label={t('orders.pos.cart.unsentList')}>
            {draft.lines.map((line) => (
              <DraftLineRow
                key={line.key}
                line={line}
                rejected={line.menuItemId === props.rejectedItemId}
                onIncrement={props.onDraftIncrement}
                onDecrement={props.onDraftDecrement}
                onRemove={props.onDraftRemove}
                onEdit={props.onDraftEdit}
                locked={props.confirming}
              />
            ))}
          </ul>
        </>
      )}

      {!order && draft.lines.length === 0 && props.orderState === 'ready' && <Text size="sm" c="dimmed">{t('orders.pos.cart.empty')}</Text>}

      <OrderTotals order={order} estimate={draftEstimate(draft)} />

      <Text size="sm" role={props.message?.tone === 'error' ? 'alert' : 'status'} c={props.message?.tone === 'error' ? 'var(--cafe-status-error)' : undefined}>
        {props.message?.text}
      </Text>
      {confirm.reasonKey && confirm.disabled && <Text id={reasonId} size="xs" c="dimmed">{t(confirm.reasonKey)}</Text>}
      <Button fullWidth disabled={confirm.disabled} loading={props.confirming} aria-describedby={confirm.disabled && confirm.reasonKey ? reasonId : undefined} onClick={props.onConfirm}>
        {props.confirmLabel}
      </Button>
      {order && order.amounts.due > 0 && (
        <Button fullWidth variant="default" disabled title={t('orders.comingSoon')}>
          {t('orders.pos.cart.pay')} · {t('orders.comingSoon')}
        </Button>
      )}
      {props.footer}
    </Paper>
  );
}
