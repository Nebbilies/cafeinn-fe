'use client';

import { Fragment, useId, type MouseEvent, type ReactNode } from 'react';
import { Alert, Badge, Button, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { LiveOrderCancellation, LiveSourceAction } from '@/features/refunds';
import { liveOrdersEnabled, liveRefundsEnabled, liveShiftsEnabled } from '@/shared/config/env';
import { OpenShiftLink } from '@/features/shifts';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { cancelOrderState, draftEstimate, draftUnits, payAction, paymentStateKey, type ConfirmState, type Draft, type DraftLine } from '../../pos-view';
import type { Order, OrderItem, OrderPaymentState } from '../../schemas/order.schema';
import { DraftLineRow, SentLine } from './order-line';
import { OrderTotals } from './order-totals';
import classes from '../orders.module.css';

export type PanelMessage = { text: string; tone: 'error' | 'info' };

const paymentColors = {
  UNPAID: 'warning',
  AWAITING_BANK: 'info',
  NEEDS_RECONCILIATION: 'warning',
  PAID: 'success',
  CANCELLED: 'neutral',
} satisfies Record<OrderPaymentState, string>;

type OrderPanelProps = {
  title: string;
  order: Order | null;
  orderState: 'loading' | 'error' | 'ready';
  onRetryOrder: () => void;
  draft: Draft;
  rejectedItemId: number | null;
  shiftClosed: boolean;
  /** "Mở ca" in the closed-shift message; the page may hold the click to ask about unsent lines. */
  onOpenShift: (event: MouseEvent) => void;
  shiftReturn: string;
  cancellationContext: string;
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
  /** − and remove on a sent line open "Hủy món" (X7). */
  onCancelSent: (item: OrderItem, quantity: number) => void;
  /** "Hủy đơn" (X6). */
  onCancelOrder: (order: Order) => void;
  onViewOrder: (order: Order) => void;
  /** BH05 for the order (BL-060). */
  onPay: (order: Order) => void;
  /** BH06 for a paid order (BL-061 D15). */
  onViewReceipt: (order: Order) => void;
};

/** BH03 cart (320px): sent lines with status, draft lines, totals, confirm and the payment boundary. */
export function OrderPanel(props: OrderPanelProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  const payReasonId = useId();
  const { order, draft, confirm } = props;
  const units = order ? order.items.reduce((sum, item) => sum + item.quantity - item.cancelledQuantity, 0) : 0;
  const draftCount = draftUnits(draft);

  return (
    <Paper withBorder radius="md" className={classes.cart} aria-label={props.title} component="section">
      <Stack gap="xs">
        <h2 className={classes.cartTitle}>{props.title}</h2>
        {order ? (
          <Stack gap={6}>
            <Group justify="space-between" gap={6}>
              <Text size="sm" fw={600}>{order.code}</Text>
              <Badge color={paymentColors[order.paymentState]} variant="light" tt="none">{t(paymentStateKey(order))}</Badge>
            </Group>
            <Group justify="space-between" gap={6}>
              <Text size="sm" c="dimmed">{t('orders.pos.cart.units', { count: units })}</Text>
              <Button variant="subtle" size="xs" px="xs" leftSection={<CafeIcon name="eye" />} onClick={() => props.onViewOrder(order)}>
                {t('orders.pos.cart.viewOrder')}
              </Button>
            </Group>
          </Stack>
        ) : props.orderState === 'ready' && (
          <Text size="sm" c="dimmed">{t('orders.pos.cart.newOrder')}</Text>
        )}
      </Stack>

      {props.shiftClosed && (
        <Alert color="var(--cafe-status-warning)" variant="light" icon={<CafeIcon name="info" size={18} />} p="xs">
          {liveOrdersEnabled && !liveShiftsEnabled
            ? <Text size="sm">{t('orders.pos.shift.closedLive')}</Text>
            : <Text size="sm">{t('orders.pos.shift.closedBanner')} <OpenShiftLink source={liveOrdersEnabled ? 'live' : 'fixture'} onClick={props.onOpenShift} returnTo={props.shiftReturn} /></Text>}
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
            <Fragment key={item.id}>
              <SentLine order={order} item={item} onCancel={props.onCancelSent} />
              {liveOrdersEnabled && liveRefundsEnabled &&
                <li><LiveSourceAction action={{ kind: 'item', orderId: order.id, itemId: item.id, remaining: item.remainingQuantity }} /></li>}
            </Fragment>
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
      {order && payAction({ order, draftLines: draft.lines.length, confirming: props.confirming }).visible && (
        <PayButton order={order} draftLines={draft.lines.length} confirming={props.confirming} reasonId={payReasonId} onPay={props.onPay} />
      )}
      {order?.paymentState === 'PAID' && !liveOrdersEnabled && (
        <Button fullWidth variant="default" onClick={() => props.onViewReceipt(order)}>{t('orders.pos.cart.viewReceipt')}</Button>
      )}
      {order && !liveOrdersEnabled && <CancelOrderButton order={order} confirming={props.confirming} onCancel={props.onCancelOrder} />}
      {liveOrdersEnabled && liveRefundsEnabled &&
        <LiveOrderCancellation orderId={order?.status === 'OPEN' ? order.id : null} contextKey={props.cancellationContext}
          hasPreparedItems={order?.status === 'OPEN' && order.items.some((item) => item.preparedQuantity > 0)} />}
      {props.footer}
    </Paper>
  );
}

/** "Hủy đơn" for an open order; a disabled button states every reason (X6, Behavior "Cancelling" 1). */
export function CancelOrderButton({ order, confirming = false, onCancel }: { order: Order; confirming?: boolean; onCancel: (order: Order) => void }) {
  const { t } = useTranslation();
  const reasonId = useId();
  const state = cancelOrderState(order);
  if (!state.visible) return null;
  return (
    <>
      {state.reasonKeys.length > 0 && (
        <Text id={reasonId} size="xs" c="dimmed">{state.reasonKeys.map((key) => t(key)).join(' ')}</Text>
      )}
      <Button
        fullWidth variant="subtle" color="var(--cafe-status-error)" disabled={state.disabled || confirming}
        aria-describedby={state.reasonKeys.length > 0 ? reasonId : undefined} onClick={() => onCancel(order)}
      >
        {t('orders.cancel.cancelOrder')}
      </Button>
    </>
  );
}

/**
 * "Thanh toán" from the server's `PAY` (BL-060). Unsent lines are sent first, so BH05 collects what
 * the order holds; an order locked by a payment in flight opens BH05 to finish it (D23).
 */
function PayButton({ order, draftLines, confirming, reasonId, onPay }: {
  order: Order; draftLines: number; confirming: boolean; reasonId: string; onPay: (order: Order) => void;
}) {
  const { t } = useTranslation();
  const action = payAction({ order, draftLines, confirming });
  return (
    <>
      {action.reasonKey && <Text id={reasonId} size="xs" c="dimmed">{t(action.reasonKey)}</Text>}
      <Button fullWidth variant={action.locked ? 'filled' : 'default'} disabled={action.disabled} aria-describedby={action.reasonKey ? reasonId : undefined} onClick={() => onPay(order)}>
        {t(action.labelKey)}
      </Button>
    </>
  );
}
