'use client';

import { Badge } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { refundStatusView } from '../refund-view';
import type { RefundRequest } from '../schemas/refund.schema';

/** D15/D20 status label of a request. */
export function RefundStatusBadge({ request }: { request: Pick<RefundRequest, 'status' | 'processing'> }) {
  const { t } = useTranslation('refunds');
  const status = refundStatusView(request);
  return <Badge color={status.color} variant="light" tt="none">{t(status.key)}</Badge>;
}
