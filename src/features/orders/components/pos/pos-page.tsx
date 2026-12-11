'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { paymentPath } from '@/features/payments';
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
  confirmState, draftContextConflict, draftReducer, draftSnapshot, draftUnits, emptyDraft, followsCreatedOrder, orderContextOf,
  parsePosContext, paymentStateKey, posContextSearch, posExit, sameContext, type DraftLine, type IceOption, type PosContext, type PosExitTarget,
} from '../../pos-view';
import type { MenuItem, Order, OrderItem } from '../../schemas/order.schema';
import { tableBoardFilters, tableBoardPath, withTableBoardFilters } from '../../table-sales-navigation';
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
  const { t: tableText } = useTranslation('tables');
  const router = useRouter();
  const params = useSearchParams();
  const urlContext = parsePosContext(params);
  const boardFilters = tableBoardFilters(params);
  // A takeaway cart has no URL context until its order exists.
  // "Đơn mang đi mới" from BH06NewOrder (BL-060 D26) opens a fresh takeaway draft.
  const takeawayDraft = urlContext === null && params.get('new') === 'takeaway';
  const context: PosContext | null = urlContext ?? (takeawayDraft ? { serviceType: 'TAKEAWAY', orderId: null } : null);
  const [contextDialog, setContextDialog] = useState(() => parsePosContext(params) === null && params.get('new') !== 'takeaway');
  const [draft, dispatch] = useReducer(draftReducer, emptyDraft);
  // A draft started without a context belongs to the first context it is shown in.
  if (draft.lines.length > 0 && draft.context === null && context !== null) dispatch({ type: 'bind', context });
  // The draft was started in another context (any URL change: "Đổi", Back/Forward, a link).
  const draftConflict = draftContextConflict(draft, context);
  // Async results compare the context they were sent from with the one shown now.
  const contextRef = useRef(context);
  useEffect(() => { contextRef.current = context; });
  const [editing, setEditing] = useState<DraftLine | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  /** BH05 or BH06, held while the user decides about the unsent lines (PR #15 R1). */
  const [leaving, setLeaving] = useState<string | null>(null);
  const [message, setMessage] = useState<PanelMessage | null>(null);
  const [rejectedItemId, setRejectedItemId] = useState<number | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const shift = useCurrentShift();
  const contexts = useServiceContexts(draftConflict || context?.serviceType === 'DINE_IN' || context?.serviceType === 'STUDY_ROOM');
  const openOrder = useOpenOrder(context && context.serviceType !== 'TAKEAWAY' ? orderContextOf(context) : null);
  const takeawayOrder = useOrder(context?.serviceType === 'TAKEAWAY' ? context.orderId : null);
  const orderQuery = context?.serviceType === 'TAKEAWAY' ? takeawayOrder : openOrder;
  const order: Order | null = context && !(context.serviceType === 'TAKEAWAY' && context.orderId === null) ? orderQuery.data ?? null : null;
  const place = usePlaceOrder();
  const addItems = useAddOrderItems();
  const change = useChangeOrderItem();
  const pendingItemIds = usePendingOrderItemIds(order?.id ?? null);
  // While a confirmation sends the draft, the menu, the draft and the context stay as they are.
  const confirmingDraft = place.isPending || addItems.isPending;

  const table = context?.serviceType === 'DINE_IN' ? contexts.data?.tables.find((item) => item.id === context.tableId) : undefined;
  const rental = context?.serviceType === 'STUDY_ROOM' ? contexts.data?.rentals.find((item) => item.id === context.rentalId) : undefined;
  const rentalEnded = context?.serviceType === 'STUDY_ROOM' && !!contexts.data && !rental;
  const orderState = !context || (context.serviceType === 'TAKEAWAY' && context.orderId === null) ? 'ready'
    : orderQuery.isError && !orderQuery.data ? 'error' : orderQuery.data === undefined ? 'loading' : 'ready';
  const confirm = confirmState({
    shiftOpen: shift.data ? shift.data.shift !== null : undefined,
    context,
    contextEnded: rentalEnded,
    draftConflict,
    draftCount: draft.lines.length,
    order,
  });

  const iceText = (ice: IceOption) => (ice === 'NORMAL' ? null : t(`orders.ice.${ice}`));
  const resetFeedback = () => { setMessage(null); setRejectedItemId(null); };

  const goTo = (next: PosContext) => {
    resetFeedback();
    const query = next.serviceType === 'TAKEAWAY' && next.orderId === null ? '?new=takeaway' : posContextSearch(next);
    router.push(withTableBoardFilters(`${posPath}${query}`, boardFilters));
  };
  // A draft in another context is handled by the draft dialog after the URL changed.
  const selectContext = (selection: ContextSelection) => {
    const next: PosContext = selection.serviceType === 'TAKEAWAY' ? { serviceType: 'TAKEAWAY', orderId: null } : selection;
    setContextDialog(false);
    if (!sameContext(next, context)) goTo(next);
  };

  /** `sentFrom` is the context of the failed request; the page may show another one by now. */
  const showError = (error: unknown, current: Order | null, sentFrom: PosContext | null) => {
    const code = orderErrorCode(error);
    if (!sameContext(sentFrom, contextRef.current)) {
      setToast({ id: Date.now(), tone: 'warning', text: t(orderErrorKey(error)) });
      return;
    }
    setRejectedItemId(error instanceof OrderError && code === 'MENU_ITEM_UNAVAILABLE' ? error.menuItemId ?? null : null);
    if (code === 'ORDER_ALREADY_PAID' && current) {
      // R7: the paid order is left alone; the next confirmation starts a new takeaway order.
      setMessage({ tone: 'info', text: t('orders.pos.paidNotice', { code: current.code }) });
      if (sentFrom?.serviceType === 'TAKEAWAY') {
        const fresh: PosContext = { serviceType: 'TAKEAWAY', orderId: null };
        dispatch({ type: 'bind', context: fresh });
        router.replace(withTableBoardFilters(`${posPath}?new=takeaway`, boardFilters));
      }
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
    const sentFrom = context;
    // Exactly these lines are sent; a success removes only them from the draft.
    const snapshot = draftSnapshot(draft, iceText);
    const requestId = crypto.randomUUID();
    resetFeedback();
    const sent = (result: Order, rest: PosContext) => {
      dispatch({ type: 'sent', keys: snapshot.keys, context: rest });
      setToast({ id: Date.now(), text: t('orders.pos.toast.sent', { count: snapshot.units, code: result.code }) });
    };
    // mutateAsync settles every call, so the guard is always released.
    const request = sentFrom.serviceType === 'TAKEAWAY' && sentFrom.orderId !== null
      ? addItems.mutateAsync({ orderId: sentFrom.orderId, lines: snapshot.lines, requestId }).then((result) => sent(result, sentFrom))
      : place.mutateAsync({ context: orderContextOf(sentFrom), lines: snapshot.lines, requestId }).then(({ order: result }) => {
        if (sentFrom.serviceType !== 'TAKEAWAY') { sent(result, sentFrom); return; }
        sent(result, { serviceType: 'TAKEAWAY', orderId: result.id });
        // The cache already holds the new order; the page follows it only if it still shows this cart.
        if (followsCreatedOrder(sentFrom, contextRef.current)) router.replace(withTableBoardFilters(`${posPath}?order=${result.id}`, boardFilters));
      });
    request
      .catch((error: unknown) => showError(error, order, sentFrom))
      .finally(() => { confirming.current = false; });
  };

  const changeSent = (item: OrderItem, quantity: number) => {
    if (!order || changingLines.current.has(item.id)) return;
    changingLines.current.add(item.id);
    resetFeedback();
    // mutateAsync settles every call; mutate() would skip the callbacks of an earlier line still in flight.
    const sentFrom = context;
    change.mutateAsync({ orderId: order.id, itemId: item.id, quantity, requestId: crypto.randomUUID(), context: sentFrom ? orderContextOf(sentFrom) : undefined })
      .then(
        (result) => setToast({ id: Date.now(), text: t('orders.pos.toast.updated', { code: result.code }) }),
        (error: unknown) => showError(error, order, sentFrom),
      )
      .finally(() => { changingLines.current.delete(item.id); });
  };

  /** The cart's "Thanh toán" / "Mở màn thanh toán" and "Xem biên lai": the draft would be lost, so ask first (R1). */
  const leave = (item: Order, target: PosExitTarget) => {
    const step = posExit({ target, order: item, draftLines: draft.lines.length, confirming: confirmingDraft });
    const href = paymentPath(item.id, 'pos', target === 'receipt', boardFilters);
    if (step === 'go') router.push(href);
    else if (step === 'ask') setLeaving(href);
  };
  const discardAndLeave = () => {
    if (leaving === null) return;
    dispatch({ type: 'clear' });
    router.push(leaving);
  };

  const addProduct = (item: MenuItem) => { setRejectedItemId(null); dispatch({ type: 'add', item, context }); };

  /** "Bàn B01", "P02 · Phòng Lá", "Mang đi": names a context in the draft dialog. */
  const contextName = (value: PosContext) => {
    switch (value.serviceType) {
      case 'DINE_IN': {
        const found = contexts.data?.tables.find((item) => item.id === value.tableId);
        return t('orders.location.table', { code: found?.code ?? `#${value.tableId}` });
      }
      case 'STUDY_ROOM': {
        const found = contexts.data?.rentals.find((item) => item.id === value.rentalId);
        return found ? t('orders.location.room', { code: found.room.code, name: found.room.name }) : t('orders.pos.draftContext.rental', { id: value.rentalId });
      }
      case 'TAKEAWAY':
        return value.orderId === null ? t('orders.location.TAKEAWAY') : t('orders.pos.draftContext.takeawayOrder', { id: value.orderId });
    }
  };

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
    return [panelTitle(), order?.code, order ? t(paymentStateKey(order)) : null].filter(Boolean).join(' · ');
  };

  return (
    <>
      <PortalPageHeader
        title={t('orders.pos.title')}
        context={headerContext()}
        actions={(
          <>
            <Button size="sm" variant="default" disabled={confirmingDraft} onClick={() => {
              const href = tableBoardPath(boardFilters);
              if (draft.lines.length) setLeaving(href);
              else router.push(href);
            }}>{tableText('sales.board')}</Button>
            {context?.serviceType === 'STUDY_ROOM' && (
              <Button component={Link} href={rentalSchedulePath(order?.rental?.id ?? context.rentalId)} variant="default" size="sm">{t('orders.pos.backToRental')}</Button>
            )}
            <Button variant={context ? 'default' : 'filled'} size="sm" disabled={confirmingDraft} onClick={() => setContextDialog(true)}>
              {context ? t('orders.pos.changeContext') : t('orders.pos.chooseContext')}
            </Button>
          </>
        )}
      />
      <div className={classes.posWorkspace}>
        <MenuBrowser onAdd={addProduct} locked={confirmingDraft} />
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
            confirming={confirmingDraft}
            message={rentalEnded ? { tone: 'info', text: t('orders.pos.room.ended') } : message}
            footer={context.serviceType === 'TAKEAWAY' && order ? (
              <Button fullWidth variant="default" disabled={confirmingDraft} onClick={() => { dispatch({ type: 'clear' }); goTo({ serviceType: 'TAKEAWAY', orderId: null }); }}>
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
            onPay={(item) => leave(item, 'payment')}
            onViewReceipt={(item) => leave(item, 'receipt')}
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
      {/* Behavior 7: the user decides where a draft started elsewhere goes; nothing moves on its own. */}
      <Modal
        opened={draftConflict && !confirmingDraft}
        onClose={() => undefined}
        withCloseButton={false}
        closeOnEscape={false}
        closeOnClickOutside={false}
        centered
        size={480}
        title={t('orders.pos.draftContext.title')}
      >
        {draftConflict && draft.context && context && (
          <Stack gap="md">
            <Text size="sm">{t('orders.pos.draftContext.text', { count: draftUnits(draft), from: contextName(draft.context), to: contextName(context) })}</Text>
            <Group justify="flex-end" gap="sm">
              <Button variant="default" size="sm" onClick={() => dispatch({ type: 'clear' })}>{t('orders.pos.draftContext.discard')}</Button>
              <Button variant="default" size="sm" data-autofocus onClick={() => goTo(draft.context!)}>{t('orders.pos.draftContext.back', { name: contextName(draft.context) })}</Button>
              <Button size="sm" onClick={() => dispatch({ type: 'bind', context })}>{t('orders.pos.draftContext.move', { name: contextName(context) })}</Button>
            </Group>
          </Stack>
        )}
      </Modal>
      <ItemOptionsDialog
        line={editing}
        onClose={() => setEditing(null)}
        onApply={(key, ice, note) => { dispatch({ type: 'setOptions', key, ice, note }); setEditing(null); }}
      />
      {/* R1: BH05 and BH06 are other pages, so the unsent lines go only when the user says so. */}
      <Modal opened={leaving !== null} onClose={() => setLeaving(null)} centered size={480} title={t('orders.pos.leaveDraft.title', { count: draftUnits(draft) })}>
        <Stack gap="md">
          <Text size="sm">{t('orders.pos.leaveDraft.text')}</Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" size="sm" data-autofocus onClick={() => setLeaving(null)}>{t('orders.pos.leaveDraft.stay')}</Button>
            <Button size="sm" onClick={discardAndLeave}>{t('orders.pos.leaveDraft.discard')}</Button>
          </Group>
        </Stack>
      </Modal>
      {/* The dialog shows the cart's order, so the cart's unsent lines block its "Thanh toán" too (B4).
          It steps aside while the R1 question is open (one modal at a time) and is back after "Ở lại". */}
      <OrderDetailDialog
        orderId={leaving === null ? viewing : null}
        onClose={() => setViewing(null)}
        from="pos"
        boardFilters={boardFilters}
        guard={{ draftLines: draft.lines.length, confirming: confirmingDraft, askLeave: setLeaving }}
      />
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
