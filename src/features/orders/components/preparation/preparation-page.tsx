'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { livePreparationEnabled } from '../../api/preparation.api';
import { orderErrorCode, orderErrorKey } from '../../api/orders.queries';
import { usePendingPreparationOrderIds, usePrepareItems, type PrepareItemsInput } from '../../hooks/use-prepare-items';
import { maxPreparationLinesPerRequest, pendingPreparationLines, selectedOrderFromUrl } from '../../preparation-view';
import type { PreparationCriteria, PreparationOrder } from '../../schemas/preparation.schema';
import { OrderDetailDialog } from '../order-detail-dialog';
import { PreparationDetail } from './preparation-detail';
import { PreparationQueue } from './preparation-queue';
import classes from '../orders.module.css';

const preparationPath = '/portal/preparation';

/** BH04 "Theo dõi chế biến": the queue and the selected order (`?order=<id>`). */
export function PreparationPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  const selectedId = selectedOrderFromUrl(params);
  const [criteria, setCriteria] = useState<PreparationCriteria>({ tab: 'pending', search: '', serviceType: null });
  const [viewing, setViewing] = useState<number | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const prepare = usePrepareItems();
  const pendingOrderIds = usePendingPreparationOrderIds();
  // The disabled state renders a tick after the call, so a fast double click would send a second
  // operation for units the first one already prepared; this guard drops it synchronously. It is
  // per order and released when that operation settles, so moving to another order never leaves
  // a lock behind.
  const inFlight = useRef(new Set<number>());
  // A failure is shown in the panel only while its order is selected.
  const [failure, setFailure] = useState<{ orderId: number; text: string } | null>(null);
  const selectedRef = useRef(selectedId);
  useEffect(() => { selectedRef.current = selectedId; }, [selectedId]);
  const error = failure && failure.orderId === selectedId ? failure.text : null;

  const select = (orderId: number) => {
    setFailure(null);
    router.replace(`${preparationPath}?order=${orderId}`, { scroll: false });
  };

  // One operation id per click; the hook's single retry reuses it (R15). mutateAsync settles every
  // call, also after the page moved to another order, so each result reaches its toast or panel.
  const run = (order: PreparationOrder, input: PrepareItemsInput) => {
    if (inFlight.current.has(input.orderId)) return;
    inFlight.current.add(input.orderId);
    setFailure(null);
    prepare.mutateAsync(input)
      .then(
        ({ order: result, alreadyProcessed }) => setToast({
          id: Date.now(),
          text: t(alreadyProcessed ? 'orders.preparation.toast.repeated' : 'orders.preparation.toast.prepared', { code: result.code }),
        }),
        (cause: unknown) => {
          if (orderErrorCode(cause) === 'PREPARATION_ALREADY_PROCESSED') {
            setToast({ id: Date.now(), text: t('orders.preparation.toast.repeated', { code: order.code }) });
            return;
          }
          const text = t(orderErrorKey(cause));
          if (selectedRef.current === input.orderId) setFailure({ orderId: input.orderId, text });
          else setToast({ id: Date.now(), tone: 'warning', text: t('orders.preparation.toast.failed', { code: order.code, error: text }) });
        },
      )
      .finally(() => { inFlight.current.delete(input.orderId); });
  };
  const operationId = (orderId: number) => `${orderId}:${crypto.randomUUID()}`;
  const prepareLine = (order: PreparationOrder, item: { id: number }, quantity: number) => run(order, { orderId: order.orderId, operationId: operationId(order.orderId), lines: [{ orderItemId: item.id, quantity }] });
  const prepareAll = (order: PreparationOrder) => {
    const lines = pendingPreparationLines(order.items);
    if (lines.length === 0 || (livePreparationEnabled && lines.length > maxPreparationLinesPerRequest)) return;
    run(order, { orderId: order.orderId, operationId: operationId(order.orderId), lines });
  };

  return (
    <>
      <PortalPageHeader title={t('orders.preparation.title')} />
      <div className={classes.preparationWorkspace}>
        <PreparationQueue criteria={criteria} selectedId={selectedId} onCriteriaChange={setCriteria} onSelect={select} />
        <PreparationDetail
          orderId={selectedId}
          busy={selectedId !== null && pendingOrderIds.has(selectedId)}
          error={error}
          onPrepareLine={prepareLine}
          onPrepareAll={prepareAll}
          onViewOrder={setViewing}
          onShowPrepared={() => setCriteria({ ...criteria, tab: 'prepared', page: 1 })}
        />
      </div>
      {!livePreparationEnabled && <OrderDetailDialog orderId={viewing} onClose={() => setViewing(null)} from="preparation" guard={{ draftLines: 0, confirming: false }} />}
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
