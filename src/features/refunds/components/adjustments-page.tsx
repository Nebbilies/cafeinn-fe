'use client';

import { liveRefundsEnabled } from '@/shared/config/env';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { RefundDecisionDialog } from './refund-decision-dialog';
import { RefundList } from './refund-list';
import { useRefundFilters } from './use-refund-filters';

/** `/portal/adjustments` (AD05, `refunds.approve`): newest first, "Chờ duyệt" by default. */
export function AdjustmentsPage() {
  const { t } = useTranslation('refunds');
  const { filters, navigate } = useRefundFilters('PENDING_APPROVAL', liveRefundsEnabled ? { source: 'fixture' } : {});
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const show = (text: string) => setToast((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
  return (
    <>
      <PortalPageHeader title={t('list.title')} context={t('list.context')} />
      <RefundList scope="approve" filters={filters} onChange={(next) => navigate(next)} />
      <RefundDecisionDialog requestId={filters.request} onClose={() => navigate({ ...filters, request: null })} onDone={show} />
      <FeedbackToast message={toast} onClose={() => setToast(null)} />
    </>
  );
}
