'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { orderErrorKey } from '../../api/orders.queries';
import { usePrepareItems, type PrepareItemsInput } from '../../hooks/use-prepare-items';
import { selectedOrderFromUrl } from '../../preparation-view';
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
  // The disabled state renders a tick after mutate(), so a fast double click would send a second
  // operation for units the first one already prepared; this guard drops it synchronously.
  const inFlight = useRef(false);
  const error = prepare.error && prepare.variables?.orderId === selectedId ? t(orderErrorKey(prepare.error)) : null;

  const select = (orderId: number) => {
    prepare.reset();
    router.replace(`${preparationPath}?order=${orderId}`, { scroll: false });
  };

  // One operation id per click; the hook's single retry reuses it (R15).
  const run = (input: PrepareItemsInput) => {
    if (inFlight.current) return;
    inFlight.current = true;
    prepare.mutate(input, {
      onSettled: () => { inFlight.current = false; },
      onSuccess: ({ order, alreadyProcessed }) => setToast({
        id: Date.now(),
        text: t(alreadyProcessed ? 'orders.preparation.toast.repeated' : 'orders.preparation.toast.prepared', { code: order.code }),
      }),
    });
  };
  const prepareLine = (order: PreparationOrder, item: { id: number }, quantity: number) => run({ orderId: order.orderId, operationId: crypto.randomUUID(), lines: [{ orderItemId: item.id, quantity }] });
  const prepareAll = (order: PreparationOrder) => run({ orderId: order.orderId, operationId: crypto.randomUUID(), all: true });

  return (
    <>
      <PortalPageHeader title={t('orders.preparation.title')} />
      <div className={classes.preparationWorkspace}>
        <PreparationQueue criteria={criteria} selectedId={selectedId} onCriteriaChange={setCriteria} onSelect={select} />
        <PreparationDetail
          orderId={selectedId}
          busy={prepare.isPending}
          error={error}
          onPrepareLine={prepareLine}
          onPrepareAll={prepareAll}
          onViewOrder={setViewing}
          onShowPrepared={() => setCriteria({ ...criteria, tab: 'prepared' })}
        />
      </div>
      <OrderDetailDialog orderId={viewing} onClose={() => setViewing(null)} />
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
