'use client';

import { useId, useState } from 'react';
import { Badge, Button, Group, Text, type ButtonProps } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import type { Payment } from '@/features/payments/schemas/payment.schema';
import { refundEntryState, refundStatusView } from '../refund-view';
import { RefundRequestDialog, type RefundDialogTarget } from './refund-request-dialog';

/**
 * "Đề nghị điều chỉnh" (BH06, order detail, BH05Reconcile). Without `refunds.request` it is disabled
 * and says why (F1); it opens BH07 itself, so the screens that show it need no refund state.
 */
export function RequestRefundButton({ target, size = 'sm', variant = 'default' }: {
  target: RefundDialogTarget; size?: ButtonProps['size']; variant?: ButtonProps['variant'];
}) {
  const { t } = useTranslation('refunds');
  const entry = refundEntryState(useQuery(sessionQuery).data?.permissions);
  const [open, setOpen] = useState(false);
  // The synchronous guard is in the dialog; opening twice shows one dialog.
  const reasonId = useId();
  return (
    <>
      <Group gap="xs" wrap="nowrap">
        {entry.reasonKey && <Text id={reasonId} size="xs" c="dimmed">{t(entry.reasonKey)}</Text>}
        <Button size={size} variant={variant} disabled={entry.disabled} aria-describedby={entry.reasonKey ? reasonId : undefined} onClick={() => setOpen(true)}>
          {t('request.open')}
        </Button>
      </Group>
      <RefundRequestDialog target={open ? target : null} onClose={() => setOpen(false)} />
    </>
  );
}

/** BH05Reconcile (F20): the open request's code and status instead of the button, once one exists. */
export function CollectionRefundAction({ payment, orderId }: { payment: Payment; orderId: number | null }) {
  const { t } = useTranslation('refunds');
  if (payment.refundRequest) {
    const status = refundStatusView({ status: payment.refundRequest.status, processing: payment.refundRequest.status === 'FAILED' });
    return (
      <Group gap="xs" role="status">
        <Text size="sm">{t('request.existing', { code: payment.refundRequest.code })}</Text>
        <Badge color={status.color} variant="light" tt="none">{t(status.key)}</Badge>
      </Group>
    );
  }
  return <RequestRefundButton target={{ kind: 'COLLECTION', payment, orderId }} />;
}
