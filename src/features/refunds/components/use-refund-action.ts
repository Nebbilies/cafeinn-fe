'use client';

import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { RefundError } from '../api/refund-error';
import { refundErrorKey } from '../api/refunds.queries';
import type { RefundRequest } from '../schemas/refund.schema';

/**
 * One write button's sending rules (BL-060): a synchronous guard against double clicks, one request
 * id per user action that is kept after a network error and dropped once the server answered, and
 * the refusal as text, with the amounts some codes carry.
 */
export function useRefundAction() {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const sending = useRef(false);
  const requestId = useRef<string | null>(null);
  const [error, setError] = useState<{ text: string; code: string | null } | null>(null);
  const reset = () => { requestId.current = null; setError(null); };
  const run = (send: (requestId: string) => Promise<RefundRequest>, onDone: (request: RefundRequest) => void) => {
    if (sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    send(requestId.current)
      .then((request) => { requestId.current = null; onDone(request); })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError) requestId.current = null;
        const code = caught instanceof ApiError ? caught.code : null;
        const amount = caught instanceof RefundError ? caught.available ?? caught.refundable : undefined;
        setError({ text: t(refundErrorKey(caught), amount === undefined ? {} : { amount: formatMoney(amount) }), code });
      })
      .finally(() => { sending.current = false; });
  };
  return { run, error, reset };
}
