'use client';

import { useState, type Dispatch, type MouseEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { livePaymentPath, paymentPath } from '@/features/payments';
import { PortalPageHeader } from '@/features/portal';
import { openShiftPath } from '@/features/shifts';
import { liveOrdersEnabled, liveRoomsEnabled } from '@/shared/config/env';
import { useCurrentShift } from '../../hooks/use-current-shift';
import { useOpenOrder } from '../../hooks/use-open-order';
import { useOrder } from '../../hooks/use-order';
import { useServiceContexts } from '../../hooks/use-service-contexts';
import {
  confirmState, draftContextConflict, draftUnits, isPlainLeftClick, orderContextOf,
  posContextSearch, posExit, sameContext, type Draft, type DraftAction, type DraftLine, type PosContext, type PosExitTarget,
} from '../../pos-view';
import type { MenuItem, Order } from '../../schemas/order.schema';
import { tableBoardFilters, tableBoardPath, withTableBoardFilters } from '../../table-sales-navigation';
import { CancelItemDialog, type CancelItemTarget } from '../cancel-item-dialog';
import { CancelOrderDialog } from '../cancel-order-dialog';
import { OrderDetailDialog } from '../order-detail-dialog';
import { ItemOptionsDialog } from './item-options-dialog';
import { MenuBrowser } from './menu-browser';
import { OrderPanel, type PanelMessage } from './order-panel';
import { ServiceContextDialog, type ContextSelection } from './service-context-dialog';
import classes from '../orders.module.css';

export const posPath = '/portal/sales';
/** BH08 with BH10 open on the rental ("Quay lại lượt thuê"). */
const rentalSchedulePath = (rentalId: number) => `/portal/study-room-bookings?rental=${rentalId}`;

/**
 * BH03 "Nhập đơn tại quầy": the service context (URL, D7), the menu, the cart of the context's
 * open order and the unsent draft. The server finds or creates the open order on confirmation.
 */
export function PosPage({
  context, draft, dispatch, confirmingDraft, message, rejectedItemId, onConfirm, onOrderUpdated, onResetFeedback, onClearRejection,
}: {
  context: PosContext | null;
  draft: Draft;
  dispatch: Dispatch<DraftAction>;
  confirmingDraft: boolean;
  message: PanelMessage | null;
  rejectedItemId: number | null;
  onConfirm: (order: Order | null) => void;
  onOrderUpdated: (code: string) => void;
  onResetFeedback: () => void;
  onClearRejection: () => void;
}) {
  const { t } = useTranslation();
  const { t: tableText } = useTranslation('tables');
  const router = useRouter();
  const params = useSearchParams();
  const boardFilters = tableBoardFilters(params);
  const [contextDialog, setContextDialog] = useState(context === null);
  // The draft was started in another context (any URL change: "Đổi", Back/Forward, a link).
  const draftConflict = draftContextConflict(draft, context);
  const [editing, setEditing] = useState<DraftLine | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  /** Destination held while the user decides about the unsent lines (PR #15 R1). */
  const [leaving, setLeaving] = useState<string | null>(null);

  const shift = useCurrentShift();
  const contexts = useServiceContexts(draftConflict || context?.serviceType === 'DINE_IN' || context?.serviceType === 'STUDY_ROOM');
  const openOrder = useOpenOrder(context && context.serviceType !== 'TAKEAWAY' ? orderContextOf(context) : null);
  const takeawayOrder = useOrder(context?.serviceType === 'TAKEAWAY' ? context.orderId : null);
  const orderQuery = context?.serviceType === 'TAKEAWAY' ? takeawayOrder : openOrder;
  const order: Order | null = context && !(context.serviceType === 'TAKEAWAY' && context.orderId === null) ? orderQuery.data ?? null : null;
  /** "Hủy món" and "Hủy đơn" (BL-062 X6, X7); unsent draft lines stay as they are. */
  const [cancellingItem, setCancellingItem] = useState<CancelItemTarget | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState<number | null>(null);

  const table = context?.serviceType === 'DINE_IN' ? contexts.data?.tables.find((item) => item.id === context.tableId) : undefined;
  const rental = context?.serviceType === 'STUDY_ROOM' ? contexts.data?.rentals.find((item) => item.id === context.rentalId) : undefined;
  const rentalEnded = context?.serviceType === 'STUDY_ROOM' && !!contexts.data && !rental;
  const orderState = !context || (context.serviceType === 'TAKEAWAY' && context.orderId === null) ? 'ready'
    : orderQuery.isError && !orderQuery.data ? 'error' : orderQuery.data === undefined ? 'loading' : 'ready';
  const confirm = confirmState({
    shiftOpen: shift.isSuccess ? shift.data.shift !== null : undefined,
    context,
    contextEnded: rentalEnded,
    draftConflict,
    draftCount: draft.lines.length,
    order,
  });

  const goTo = (next: PosContext) => {
    onResetFeedback();
    const query = next.serviceType === 'TAKEAWAY' && next.orderId === null ? '?new=takeaway' : posContextSearch(next);
    router.push(withTableBoardFilters(`${posPath}${query}`, boardFilters));
  };
  // A draft in another context is handled by the draft dialog after the URL changed.
  const selectContext = (selection: ContextSelection) => {
    const next: PosContext = selection.serviceType === 'TAKEAWAY' ? { serviceType: 'TAKEAWAY', orderId: null } : selection;
    setContextDialog(false);
    if (!sameContext(next, context)) goTo(next);
  };

  const cancelled = (result: Order) => { onResetFeedback(); onOrderUpdated(result.code); };

  /** The cart's "Thanh toán" / "Mở màn thanh toán" and "Xem biên lai": the draft would be lost, so ask first (R1). */
  const leave = (item: Order, target: PosExitTarget) => {
    const step = posExit({ target, order: item, draftLines: draft.lines.length, confirming: confirmingDraft });
    const href = liveOrdersEnabled ? livePaymentPath(item.id, 'pos', undefined, boardFilters)
      : paymentPath(item.id, 'pos', target === 'receipt', boardFilters);
    if (step === 'go') router.push(href);
    else if (step === 'ask') setLeaving(href);
  };
  /** "Mở ca" (BL-063 S14) is another page too: the same question, and no leaving while lines are being sent. */
  const shiftReturn = context
    ? withTableBoardFilters(posPath + (posContextSearch(context) || '?new=takeaway'), boardFilters)
    : tableBoardPath(boardFilters);
  const openShift = (event: MouseEvent) => {
    if (!isPlainLeftClick(event) || (draft.lines.length === 0 && !confirmingDraft)) return;
    event.preventDefault();
    if (!confirmingDraft) setLeaving(openShiftPath(liveOrdersEnabled ? 'live' : 'fixture', shiftReturn));
  };
  const discardAndLeave = () => {
    if (leaving === null) return;
    dispatch({ type: 'clear' });
    router.push(leaving);
  };

  const addProduct = (item: MenuItem) => { onClearRejection(); dispatch({ type: 'add', item, context }); };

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
      return rental && (rental.booking?.code ?? t('orders.pos.context.walkIn'));
    }
    if (!context) return undefined;
    return panelTitle();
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
            {/* The rental and the POS must read the same source, or the id opens another rental (BL-057). */}
            {context?.serviceType === 'STUDY_ROOM' && liveRoomsEnabled === liveOrdersEnabled && (
              <Button variant="default" size="sm" disabled={confirmingDraft} onClick={() => {
                const href = rentalSchedulePath(order?.rental?.id ?? context.rentalId);
                if (draft.lines.length) setLeaving(href);
                else router.push(href);
              }}>{t('orders.pos.backToRental')}</Button>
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
            shiftClosed={shift.isSuccess && shift.data.shift === null}
            onOpenShift={openShift}
            shiftReturn={shiftReturn}
            cancellationContext={posContextSearch(context)}
            confirm={confirm}
            confirmLabel={t(context.serviceType === 'TAKEAWAY' ? 'orders.pos.confirm.takeaway' : 'orders.pos.confirm.order')}
            confirming={confirmingDraft}
            message={rentalEnded ? { tone: 'info', text: t('orders.pos.room.ended') } : message}
            footer={context.serviceType === 'TAKEAWAY' && order ? (
              <Button fullWidth variant="default" disabled={confirmingDraft} onClick={() => { dispatch({ type: 'clear' }); goTo({ serviceType: 'TAKEAWAY', orderId: null }); }}>
                {t('orders.pos.newTakeaway')}
              </Button>
            ) : undefined}
            onConfirm={() => { if (!confirm.disabled) onConfirm(order); }}
            onDraftIncrement={(key) => dispatch({ type: 'increment', key })}
            onDraftDecrement={(key) => dispatch({ type: 'decrement', key })}
            onDraftRemove={(key) => dispatch({ type: 'remove', key })}
            onDraftEdit={setEditing}
            onCancelSent={(item, quantity) => { if (order) setCancellingItem({ orderId: order.id, itemId: item.id, quantity }); }}
            onCancelOrder={(item) => setCancellingOrder(item.id)}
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
      <CancelItemDialog target={cancellingItem} context={context ? orderContextOf(context) : undefined} onClose={() => setCancellingItem(null)} onCancelled={cancelled} />
      <CancelOrderDialog orderId={cancellingOrder} context={context ? orderContextOf(context) : undefined} onClose={() => setCancellingOrder(null)} onCancelled={cancelled} />
      <ItemOptionsDialog
        line={editing}
        onClose={() => setEditing(null)}
        onApply={(key, ice, note) => { dispatch({ type: 'setOptions', key, ice, note }); setEditing(null); }}
      />
      {/* R1: leaving the POS clears unsent lines after staff confirm. */}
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
    </>
  );
}
