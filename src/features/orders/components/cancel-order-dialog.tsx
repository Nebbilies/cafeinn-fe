'use client';

import { useRef, useState } from 'react';
import { Button, Group, List, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { orderErrorKey } from '../api/orders.queries';
import { useOrder } from '../hooks/use-order';
import { useCancelOrder } from '../hooks/use-order-mutations';
import { cancelFormState, cancelOrderState } from '../pos-view';
import type { Order, OrderContext } from '../schemas/order.schema';
import { CancelReasonField } from './cancel-reason-field';

/** "Hủy đơn" (BL-062 X6): every remaining unit of an unpaid order, one reason; the table or room stays in use (X8). */
export function CancelOrderDialog({ orderId, context, onClose, onCancelled }: {
  orderId: number | null;
  context?: OrderContext;
  onClose: () => void;
  onCancelled: (order: Order) => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal opened={orderId !== null} onClose={onClose} size={480} centered title={t('orders.cancel.orderTitle')} closeButtonProps={{ 'aria-label': t('orders.close') }}>
      {orderId !== null && <CancelOrderBody key={orderId} orderId={orderId} context={context} onClose={onClose} onCancelled={onCancelled} />}
    </Modal>
  );
}

function CancelOrderBody({ orderId, context, onClose, onCancelled }: {
  orderId: number; context?: OrderContext; onClose: () => void; onCancelled: (order: Order) => void;
}) {
  const { t } = useTranslation();
  const query = useOrder(orderId);
  if (query.isError && !query.data) {
    return (
      <Stack gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(orderErrorKey(query.error))}</Text>
        <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('orders.retry')}</Button>
      </Stack>
    );
  }
  if (!query.data) return <Group justify="center" py="lg"><Loader size="sm" aria-label={t('orders.loading')} /></Group>;
  return <CancelOrderForm order={query.data} context={context} onClose={onClose} onCancelled={onCancelled} />;
}

function CancelOrderForm({ order, context, onClose, onCancelled }: {
  order: Order; context?: OrderContext; onClose: () => void; onCancelled: (order: Order) => void;
}) {
  const { t } = useTranslation();
  const cancel = useCancelOrder();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const requestId = useRef<string | null>(null);
  const form = cancelFormState({ quantity: null, reason });
  const state = cancelOrderState(order);
  const remaining = order.items.filter((item) => item.remainingQuantity > 0);
  const running = cancel.isPending;

  const submit = () => {
    setChecked(true);
    if (form.disabled || state.disabled || sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    cancel.mutateAsync({ orderId: order.id, reason, requestId: requestId.current, context })
      .then((result) => { onCancelled(result); onClose(); })
      .catch((caught: unknown) => {
        sending.current = false;
        if (caught instanceof ApiError) requestId.current = null;
        setError(t(orderErrorKey(caught)));
      });
  };

  return (
    <Stack gap="md">
      <Text component="h2" fz="lg" fw={600}>{order.code}</Text>
      {remaining.length > 0 ? (
        <Stack gap={4}>
          <Text size="sm">{t('orders.cancel.orderList')}</Text>
          <List size="sm">
            {remaining.map((item) => <List.Item key={item.id}>{t('orders.cancel.orderItem', { name: item.menuItem.name, count: item.remainingQuantity })}</List.Item>)}
          </List>
        </Stack>
      ) : <Text size="sm">{t('orders.cancel.nothingLeft')}</Text>}
      {order.serviceType !== 'TAKEAWAY' && <Text size="sm" c="dimmed">{t('orders.cancel.contextStays')}</Text>}
      {state.reasonKeys.map((key) => <Text key={key} size="sm" role="status">{t(key)}</Text>)}
      <CancelReasonField value={reason} disabled={running || state.disabled} errorKey={checked ? form.reasonKey : null} onChange={(value) => { setReason(value); setError(null); requestId.current = null; }} />
      {error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{error}</Text>}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" disabled={running} onClick={onClose} data-autofocus>{t('orders.cancel.back')}</Button>
        <Button size="sm" color="error" disabled={state.disabled} loading={running} onClick={submit}>{t('orders.cancel.confirm')}</Button>
      </Group>
    </Stack>
  );
}
