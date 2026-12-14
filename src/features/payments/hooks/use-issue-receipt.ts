'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { issueReceipt } from '../api/payments.api';
import { paymentKeys, retryReceiptOnce, sessionScopedMutation } from '../api/payments.queries';
import type { ReceiptChannel } from '../schemas/payment.schema';

export type IssueReceiptInput = { orderId: number; paymentId: number; channel: ReceiptChannel; email?: string; requestId: string };

/**
 * POST /payments/:id/receipt (R1–R6): retried once after a network error with the same request id.
 * A result that returns after the session ended writes nothing (PR #15 B7).
 */
export function useIssueReceipt() {
  const client = useQueryClient();
  return useMutation(sessionScopedMutation(client, {
    mutationFn: ({ paymentId, channel, email, requestId }: IssueReceiptInput) => issueReceipt(paymentId, { channel, email, requestId }),
    retry: retryReceiptOnce,
    onSuccess: ({ receipt }, { orderId }) => {
      client.setQueryData(paymentKeys.receipt(orderId), receipt);
      void client.invalidateQueries({ queryKey: paymentKeys.summary(orderId) });
    },
  }));
}
