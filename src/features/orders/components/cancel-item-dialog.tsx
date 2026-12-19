'use client';

import { useRef, useState } from 'react';
import { Button, Group, Loader, Modal, NumberInput, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { OrderError } from '../api/order-error';
import { orderErrorKey } from '../api/orders.queries';
import { useOrder } from '../hooks/use-order';
import { useCancelOrderItem } from '../hooks/use-order-mutations';
import { cancelFormState, totalAfterCancel } from '../pos-view';
import type { Order, OrderContext, OrderItem } from '../schemas/order.schema';
import { CancelReasonField } from './cancel-reason-field';
import classes from './orders.module.css';

/** The line to cancel from and the quantity the dialog starts at (− one unit, remove the remainder, X7). */
export type CancelItemTarget = { orderId: number; itemId: number; quantity: number };

/** "Hủy món" (BL-062 X2–X5): unprepared units of one sent line, with a mandatory reason. */
export function CancelItemDialog({ target, context, onClose, onCancelled }: {
  target: CancelItemTarget | null;
  /** The cart's table or room, whose open-order cache gets the returned order. */
  context?: OrderContext;
  onClose: () => void;
  onCancelled: (order: Order) => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal opened={target !== null} onClose={onClose} size={480} centered title={t('orders.cancel.itemTitle')} closeButtonProps={{ 'aria-label': t('orders.close') }}>
      {target && <CancelItemBody key={`${target.orderId}:${target.itemId}`} target={target} context={context} onClose={onClose} onCancelled={onCancelled} />}
    </Modal>
  );
}

function CancelItemBody({ target, context, onClose, onCancelled }: {
  target: CancelItemTarget; context?: OrderContext; onClose: () => void; onCancelled: (order: Order) => void;
}) {
  const { t } = useTranslation();
  const query = useOrder(target.orderId);
  const item = query.data?.items.find((line) => line.id === target.itemId);
  if (query.isError && !query.data) {
    return (
      <Stack gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(orderErrorKey(query.error))}</Text>
        <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('orders.retry')}</Button>
      </Stack>
    );
  }
  if (!query.data) return <Group justify="center" py="lg"><Loader size="sm" aria-label={t('orders.loading')} /></Group>;
  if (!item) return <Text size="sm" role="alert">{t('orders.apiErrors.ORDER_ITEM_NOT_FOUND')}</Text>;
  return <CancelItemForm order={query.data} item={item} initialQuantity={target.quantity} context={context} onClose={onClose} onCancelled={onCancelled} />;
}

function CancelItemForm({ order, item, initialQuantity, context, onClose, onCancelled }: {
  order: Order; item: OrderItem; initialQuantity: number; context?: OrderContext; onClose: () => void; onCancelled: (order: Order) => void;
}) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const cancel = useCancelOrderItem();
  const [quantity, setQuantity] = useState<number | null>(Math.min(initialQuantity, item.remainingQuantity));
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The pending state renders a tick after the click, so a fast double click would send twice.
  const sending = useRef(false);
  // One request id per user action; kept after a network error so the retry is the same action.
  const requestId = useRef<string | null>(null);
  const max = item.remainingQuantity;
  const form = cancelFormState({ quantity: quantity ?? Number.NaN, max, reason });
  const running = cancel.isPending;

  const edit = (apply: () => void) => {
    apply();
    setError(null);
    requestId.current = null;
  };

  const submit = () => {
    setChecked(true);
    if (form.disabled || quantity === null || sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    cancel.mutateAsync({ orderId: order.id, itemId: item.id, quantity, reason, requestId: requestId.current, context })
      .then((result) => { onCancelled(result); onClose(); })
      .catch((caught: unknown) => {
        sending.current = false;
        if (caught instanceof ApiError) requestId.current = null;
        // X4: the kitchen prepared units meanwhile. The dialog stays with the new maximum and the reason.
        if (caught instanceof OrderError && caught.code === 'CANCEL_QUANTITY_EXCEEDED' && caught.remainingQuantity !== undefined) {
          setQuantity(caught.remainingQuantity > 0 ? Math.min(quantity, caught.remainingQuantity) : null);
          setError(t('orders.apiErrors.CANCEL_QUANTITY_EXCEEDED', { remaining: caught.remainingQuantity }));
          return;
        }
        setError(t(orderErrorKey(caught)));
      });
  };

  return (
    <Stack gap="md">
      <Text component="h2" fz="lg" fw={600}>{item.menuItem.name}</Text>
      <dl className={classes.detailList}>
        {(['quantity', 'preparedQuantity', 'cancelledQuantity', 'remainingQuantity'] as const).map((field) => (
          <div key={field} className={classes.detailRow}>
            <dt>{t(`orders.cancel.counts.${field}`)}</dt><dd>{item[field]}</dd>
          </div>
        ))}
      </dl>
      {max > 0 ? (
        <NumberInput
          label={t('orders.cancel.quantity')}
          min={1}
          max={max}
          step={1}
          allowDecimal={false}
          allowNegative={false}
          clampBehavior="strict"
          value={quantity ?? ''}
          disabled={running}
          error={checked && !form.quantityValid ? t('orders.cancel.quantityInvalid', { max }) : undefined}
          onChange={(value) => edit(() => setQuantity(typeof value === 'number' ? value : null))}
        />
      ) : <Text size="sm" role="status">{t('orders.cancel.nothingToCancel')}</Text>}
      <CancelReasonField value={reason} disabled={running} errorKey={checked ? form.reasonKey : null} onChange={(value) => edit(() => setReason(value))} />
      <div className={classes.totalRow}>
        <span>{t('orders.cancel.newTotal')}</span>
        <strong>{formatMoney(totalAfterCancel(order, item, form.quantityValid && quantity !== null ? quantity : 0))}</strong>
      </div>
      {error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{error}</Text>}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" disabled={running} onClick={onClose} data-autofocus>{t('orders.cancel.back')}</Button>
        <Button size="sm" color="error" disabled={max === 0} loading={running} onClick={submit}>{t('orders.cancel.confirm')}</Button>
      </Group>
    </Stack>
  );
}
