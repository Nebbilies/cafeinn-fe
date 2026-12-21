'use client';

import { useCallback, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { OrderError } from '../api/order-error';
import { orderErrorCode, orderErrorKey } from '../api/orders.queries';
import { useAddOrderItems, usePlaceOrder } from '../hooks/use-order-mutations';
import { draftReducer, draftSnapshot, emptyDraft, followsCreatedOrder, orderContextOf, parsePosContext, sameContext, type PosContext } from '../pos-view';
import { createRequestIdKeeper } from '../order-request-id';
import type { Order } from '../schemas/order.schema';
import { tableBoardFilters, usesPosWorkspace, withTableBoardFilters, type TableBoardFilters } from '../table-sales-navigation';
import { PosPage, posPath } from './pos/pos-page';
import type { PanelMessage } from './pos/order-panel';
import { TableBoard } from './table-board';

type CartFeedback = { context: PosContext; message: PanelMessage; rejectedItemId: number | null };
type ActiveCart = { context: PosContext | null; filters: TableBoardFilters };

export function SalesWorkspace() {
  const { data: session } = useQuery(sessionQuery);
  if (!session?.permissions.includes('sales.manage')) return null;
  return <SessionSalesWorkspace key={session.sessionGeneration} />;
}

function SessionSalesWorkspace() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  // The draft and its in-flight confirmation belong to Sales, including browser Back to the board.
  const [draft, dispatch] = useReducer(draftReducer, emptyDraft);
  const [feedback, setFeedback] = useState<CartFeedback | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const place = usePlaceOrder();
  const addItems = useAddOrderItems();
  const confirming = useRef(false);
  const requestIds = useRef(createRequestIdKeeper());
  const confirmingDraft = place.isPending || addItems.isPending;
  const cart = useMemo<ActiveCart>(() => ({
    context: parsePosContext(params) ?? (params.get('new') === 'takeaway' ? { serviceType: 'TAKEAWAY', orderId: null } : null),
    filters: tableBoardFilters(params),
  }), [params]);
  const { context } = cart;
  const activeCart = useRef<ActiveCart | null>(null);
  useLayoutEffect(() => {
    activeCart.current = cart;
    return () => { activeCart.current = null; };
  }, [cart]);

  // Bind a context-free draft before the cart is first shown in a service context.
  if (draft.lines.length > 0 && draft.context === null && context !== null) dispatch({ type: 'bind', context });

  const currentFeedback = feedback && sameContext(feedback.context, context) ? feedback : null;
  const showOrderError = (error: unknown, order: Order | null, sentFrom: PosContext | null) => {
    const cart = activeCart.current;
    if (!cart || !sentFrom || !sameContext(sentFrom, cart.context)) {
      setToast({ id: Date.now(), tone: 'warning', text: t(orderErrorKey(error)) });
      return;
    }

    const code = orderErrorCode(error);
    if (code === 'ORDER_ALREADY_PAID' && order) {
      // R7: the paid order is left alone; the next confirmation starts a new takeaway order.
      const next: PosContext = sentFrom.serviceType === 'TAKEAWAY' ? { serviceType: 'TAKEAWAY', orderId: null } : sentFrom;
      setFeedback({ context: next, message: { tone: 'info', text: t('orders.pos.paidNotice', { code: order.code }) }, rejectedItemId: null });
      if (sentFrom.serviceType === 'TAKEAWAY') {
        dispatch({ type: 'bind', context: next });
        router.replace(withTableBoardFilters(`${posPath}?new=takeaway`, cart.filters));
      }
      return;
    }

    setFeedback({
      context: sentFrom,
      message: { tone: 'error', text: t(orderErrorKey(error)) },
      rejectedItemId: error instanceof OrderError && code === 'MENU_ITEM_UNAVAILABLE' ? error.menuItemId ?? null : null,
    });
  };

  const submit = async (order: Order | null) => {
    if (!context || confirmingDraft || confirming.current) return;
    confirming.current = true;
    const sentFrom = context;
    const snapshot = draftSnapshot(draft, (ice) => ice === 'NORMAL' ? null : t(`orders.ice.${ice}`));
    const input = { lines: snapshot.lines, requestId: requestIds.current.take(sentFrom, snapshot.lines) };
    setFeedback(null);

    try {
      const result = sentFrom.serviceType === 'TAKEAWAY' && sentFrom.orderId !== null
        ? await addItems.mutateAsync({ ...input, orderId: sentFrom.orderId })
        : (await place.mutateAsync({ ...input, context: orderContextOf(sentFrom) })).order;
      requestIds.current.settle();
      const rest: PosContext = sentFrom.serviceType === 'TAKEAWAY' ? { serviceType: 'TAKEAWAY', orderId: result.id } : sentFrom;
      dispatch({ type: 'sent', keys: snapshot.keys, context: rest });
      setToast({ id: Date.now(), text: t('orders.pos.toast.sent', { count: snapshot.units, code: result.code }) });

      const cart = activeCart.current;
      if (cart && followsCreatedOrder(sentFrom, cart.context)) {
        router.replace(withTableBoardFilters(`${posPath}?order=${result.id}`, cart.filters));
      }
    } catch (error) {
      requestIds.current.settle(error);
      showOrderError(error, order, sentFrom);
    } finally {
      confirming.current = false;
    }
  };

  return (
    <>
      {usesPosWorkspace(params) ? (
        <PosPage context={context} draft={draft} dispatch={dispatch} confirmingDraft={confirmingDraft}
          message={currentFeedback?.message ?? null} rejectedItemId={currentFeedback?.rejectedItemId ?? null}
          onConfirm={submit}
          onOrderUpdated={(code) => setToast({ id: Date.now(), text: t('orders.pos.toast.updated', { code }) })}
          onResetFeedback={() => setFeedback(null)}
          onClearRejection={() => setFeedback((current) => current?.rejectedItemId == null ? current : { ...current, rejectedItemId: null })}
        />
      ) : <TableBoard />}
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
