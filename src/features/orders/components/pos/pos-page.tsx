'use client';

import { useCallback, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { OrderError } from '../../api/order-error';
import { orderErrorCode, orderErrorKey } from '../../api/orders.queries';
import { useCurrentShift } from '../../hooks/use-current-shift';
import { useOpenOrder } from '../../hooks/use-open-order';
import { useOrder } from '../../hooks/use-order';
import { useAddOrderItems, useChangeOrderItem, usePendingOrderItemIds, usePlaceOrder } from '../../hooks/use-order-mutations';
import { useServiceContexts } from '../../hooks/use-service-contexts';
import {
  confirmState, draftReducer, draftToOrderLines, draftUnits, emptyDraft, orderContextOf, parsePosContext, paymentStatusKey,
  posContextSearch, sameContext, type DraftLine, type IceOption, type PosContext,
} from '../../pos-view';
import type { MenuItem, Order, OrderItem } from '../../schemas/order.schema';
import { OrderDetailDialog } from '../order-detail-dialog';
import { ItemOptionsDialog } from './item-options-dialog';
import { MenuBrowser } from './menu-browser';
import { OrderPanel, type PanelMessage } from './order-panel';
import { rentalLabel, ServiceContextDialog, type ContextSelection } from './service-context-dialog';
import classes from '../orders.module.css';

export const posPath = '/portal/sales';
/** BH08 with BH10 open on the rental ("Quay lại lượt thuê"). */
const rentalSchedulePath = (rentalId: number) => `/portal/study-room-bookings?rental=${rentalId}`;

/**
 * BH03 "Nhập đơn tại quầy": the service context (URL, D7), the menu, the cart of the context's
 * open order and the unsent draft. The server finds or creates the open order on confirmation.
 */
export function PosPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  const urlContext = parsePosContext(params);
  // A takeaway cart has no URL context until its order exists.
  const [takeawayDraft, setTakeawayDraft] = useState(false);
  const context: PosContext | null = urlContext ?? (takeawayDraft ? { serviceType: 'TAKEAWAY', orderId: null } : null);
  const [contextDialog, setContextDialog] = useState(() => parsePosContext(params) === null);
  const [keepPrompt, setKeepPrompt] = useState<PosContext | null>(null);
  const [draft, dispatch] = useReducer(draftReducer, emptyDraft);
  const [editing, setEditing] = useState<DraftLine | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [message, setMessage] = useState<PanelMessage | null>(null);
  const [rejectedItemId, setRejectedItemId] = useState<number | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const shift = useCurrentShift();
  const contexts = useServiceContexts(context?.serviceType === 'DINE_IN' || context?.serviceType === 'STUDY_ROOM');
  const openOrder = useOpenOrder(context && context.serviceType !== 'TAKEAWAY' ? orderContextOf(context) : null);
  const takeawayOrder = useOrder(context?.serviceType === 'TAKEAWAY' ? context.orderId : null);
  const orderQuery = context?.serviceType === 'TAKEAWAY' ? takeawayOrder : openOrder;
  const order: Order | null = context && !(context.serviceType === 'TAKEAWAY' && context.orderId === null) ? orderQuery.data ?? null : null;
  const place = usePlaceOrder();
  const addItems = useAddOrderItems();
  const change = useChangeOrderItem();
  const pendingItemIds = usePendingOrderItemIds(order?.id ?? null);

  const table = context?.serviceType === 'DINE_IN' ? contexts.data?.tables.find((item) => item.id === context.tableId) : undefined;
  const rental = context?.serviceType === 'STUDY_ROOM' ? contexts.data?.rentals.find((item) => item.id === context.rentalId) : undefined;
  const rentalEnded = context?.serviceType === 'STUDY_ROOM' && !!contexts.data && !rental;
  const orderState = !context || (context.serviceType === 'TAKEAWAY' && context.orderId === null) ? 'ready'
    : orderQuery.isError && !orderQuery.data ? 'error' : orderQuery.data === undefined ? 'loading' : 'ready';
  const confirm = confirmState({
    shiftOpen: shift.data ? shift.data.shift !== null : undefined,
    context,
    contextEnded: rentalEnded,
    draftCount: draft.lines.length,
    order,
  });

  const iceText = (ice: IceOption) => (ice === 'NORMAL' ? null : t(`orders.ice.${ice}`));
  const resetFeedback = () => { setMessage(null); setRejectedItemId(null); };

  const goTo = (next: PosContext) => {
    resetFeedback();
    setTakeawayDraft(next.serviceType === 'TAKEAWAY' && next.orderId === null);
    router.push(`${posPath}${posContextSearch(next)}`);
  };
  const selectContext = (selection: ContextSelection) => {
    const next: PosContext = selection.serviceType === 'TAKEAWAY' ? { serviceType: 'TAKEAWAY', orderId: null } : selection;
    setContextDialog(false);
    if (draft.lines.length > 0 && !sameContext(next, context)) setKeepPrompt(next);
    else goTo(next);
  };

  const showError = (error: unknown, current: Order | null) => {
    const code = orderErrorCode(error);
    setRejectedItemId(error instanceof OrderError && code === 'MENU_ITEM_UNAVAILABLE' ? error.menuItemId ?? null : null);
    if (code === 'ORDER_ALREADY_PAID' && current) {
      // R7: the paid order is left alone; the next confirmation starts a new takeaway order.
      setMessage({ tone: 'info', text: t('orders.pos.paidNotice', { code: current.code }) });
      if (context?.serviceType === 'TAKEAWAY') { setTakeawayDraft(true); router.replace(posPath); }
      return;
    }
    setMessage({ tone: 'error', text: t(orderErrorKey(error)) });
  };

  // The pending state renders a tick after mutate(), so a fast double click would send the draft
  // (or a line change) twice; these guards drop the repeat synchronously.
  const confirming = useRef(false);
  const changingLines = useRef(new Set<number>());

  const submit = () => {
    if (!context || confirm.disabled || confirming.current) return;
    confirming.current = true;
    const settled = () => { confirming.current = false; };
    const lines = draftToOrderLines(draft, iceText);
    const count = draftUnits(draft);
    const requestId = crypto.randomUUID();
    resetFeedback();
    const sent = (result: Order) => {
      dispatch({ type: 'clear' });
      setToast({ id: Date.now(), text: t('orders.pos.toast.sent', { count, code: result.code }) });
    };
    if (context.serviceType === 'TAKEAWAY' && context.orderId !== null) {
      addItems.mutate({ orderId: context.orderId, lines, requestId }, { onSettled: settled, onSuccess: sent, onError: (error) => showError(error, order) });
      return;
    }
    place.mutate({ context: orderContextOf(context), lines, requestId }, {
      onSettled: settled,
      onSuccess: ({ order: result }) => {
        sent(result);
        if (context.serviceType === 'TAKEAWAY') { setTakeawayDraft(false); router.replace(`${posPath}?order=${result.id}`); }
      },
      onError: (error) => showError(error, order),
    });
  };

  const changeSent = (item: OrderItem, quantity: number) => {
    if (!order || changingLines.current.has(item.id)) return;
    changingLines.current.add(item.id);
    resetFeedback();
    // mutateAsync settles every call; mutate() would skip the callbacks of an earlier line still in flight.
    change.mutateAsync({ orderId: order.id, itemId: item.id, quantity, requestId: crypto.randomUUID(), context: context ? orderContextOf(context) : undefined })
      .then(
        (result) => setToast({ id: Date.now(), text: t('orders.pos.toast.updated', { code: result.code }) }),
        (error: unknown) => showError(error, order),
      )
      .finally(() => { changingLines.current.delete(item.id); });
  };

  const addProduct = (item: MenuItem) => { setRejectedItemId(null); dispatch({ type: 'add', item }); };

  const panelTitle = () => {
    switch (context?.serviceType) {
      case 'DINE_IN': return t('orders.pos.cart.title.DINE_IN', { code: table?.code ?? order?.table?.code ?? '' });
      case 'STUDY_ROOM': return t('orders.pos.cart.title.STUDY_ROOM', { name: rental?.room.name ?? order?.rental?.room.name ?? '' });
      case 'TAKEAWAY': return t('orders.pos.cart.title.TAKEAWAY');
      default: return '';
    }
  };
  const headerContext = () => {
    if (context?.serviceType === 'STUDY_ROOM') {
      const who = rental ? rentalLabel(rental, t('orders.pos.context.walkIn')).split(' · ')[0] : null;
      return [who, order ? t('orders.pos.header.roomOrder', { code: order.code }) : null].filter(Boolean).join(' · ');
    }
    if (!context) return undefined;
    return [panelTitle(), order?.code, order ? t(paymentStatusKey(order)) : null].filter(Boolean).join(' · ');
  };

  return (
    <>
      <PortalPageHeader
        title={t('orders.pos.title')}
        context={headerContext()}
        actions={(
          <>
            {context?.serviceType === 'STUDY_ROOM' && (
              <Button component={Link} href={rentalSchedulePath(order?.rental?.id ?? context.rentalId)} variant="default" size="sm">{t('orders.pos.backToRental')}</Button>
            )}
            <Button variant={context ? 'default' : 'filled'} size="sm" onClick={() => setContextDialog(true)}>
              {context ? t('orders.pos.changeContext') : t('orders.pos.chooseContext')}
            </Button>
          </>
        )}
      />
      <div className={classes.posWorkspace}>
        <MenuBrowser onAdd={addProduct} />
        {context ? (
          <OrderPanel
            title={panelTitle()}
            order={order}
            orderState={orderState}
            onRetryOrder={() => orderQuery.refetch()}
            draft={draft}
            rejectedItemId={rejectedItemId}
            pendingItemIds={pendingItemIds}
            shiftClosed={shift.data?.shift === null}
            confirm={confirm}
            confirmLabel={t(context.serviceType === 'TAKEAWAY' ? 'orders.pos.confirm.takeaway' : 'orders.pos.confirm.order')}
            confirming={place.isPending || addItems.isPending}
            message={rentalEnded ? { tone: 'info', text: t('orders.pos.room.ended') } : message}
            footer={context.serviceType === 'TAKEAWAY' && order ? (
              <Button fullWidth variant="default" onClick={() => { dispatch({ type: 'clear' }); goTo({ serviceType: 'TAKEAWAY', orderId: null }); }}>
                {t('orders.pos.newTakeaway')}
              </Button>
            ) : undefined}
            onConfirm={submit}
            onDraftIncrement={(key) => dispatch({ type: 'increment', key })}
            onDraftDecrement={(key) => dispatch({ type: 'decrement', key })}
            onDraftRemove={(key) => dispatch({ type: 'remove', key })}
            onDraftEdit={setEditing}
            onChangeSent={changeSent}
            onViewOrder={(item) => setViewing(item.id)}
          />
        ) : (
          <Paper withBorder radius="md" p="md" component="section" aria-label={t('orders.pos.noContext.title')}>
            <Stack gap="sm" align="flex-start">
              <Text size="sm">{t('orders.pos.noContext.text')}</Text>
              <Button size="sm" onClick={() => setContextDialog(true)}>{t('orders.pos.chooseContext')}</Button>
              {draft.lines.length > 0 && <Text size="xs" c="dimmed">{t('orders.pos.cart.unsent', { count: draftUnits(draft) })}</Text>}
            </Stack>
          </Paper>
        )}
      </div>

      <ServiceContextDialog opened={contextDialog} current={context} onClose={() => setContextDialog(false)} onSelect={selectContext} />
      <Modal opened={keepPrompt !== null} onClose={() => setKeepPrompt(null)} centered size={440} title={t('orders.pos.keepDraft.title')} closeButtonProps={{ 'aria-label': t('orders.close') }}>
        <Stack gap="md">
          <Text size="sm">{t('orders.pos.keepDraft.text', { count: draftUnits(draft) })}</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" size="sm" onClick={() => { dispatch({ type: 'clear' }); goTo(keepPrompt!); setKeepPrompt(null); }}>{t('orders.pos.keepDraft.discard')}</Button>
            <Button size="sm" data-autofocus onClick={() => { goTo(keepPrompt!); setKeepPrompt(null); }}>{t('orders.pos.keepDraft.keep')}</Button>
          </Group>
        </Stack>
      </Modal>
      <ItemOptionsDialog
        line={editing}
        onClose={() => setEditing(null)}
        onApply={(key, ice, note) => { dispatch({ type: 'setOptions', key, ice, note }); setEditing(null); }}
      />
      <OrderDetailDialog orderId={viewing} onClose={() => setViewing(null)} />
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
