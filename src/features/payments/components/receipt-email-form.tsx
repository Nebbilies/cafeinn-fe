'use client';

import { useRef, useState } from 'react';
import { Button, Group, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { paymentErrorKey } from '../api/payments.queries';
import { useIssueReceipt } from '../hooks/use-issue-receipt';
import { validateReceiptEmail } from '../payment-view';

/** R6: the address is asked for on each send and kept after a failure (D17). */
export function ReceiptEmailForm({ orderId, paymentId, onSent }: { orderId: number; paymentId: number; onSent: (email: string) => void }) {
  const { t } = useTranslation('payments');
  const issue = useIssueReceipt();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);
  const requestId = useRef<string | null>(null);

  const send = () => {
    if (sending.current) return;
    const invalid = validateReceiptEmail(email);
    if (invalid) { setError(t(invalid)); return; }
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    const address = email.trim();
    issue.mutateAsync({ orderId, paymentId, channel: 'EMAIL', email: address, requestId: requestId.current })
      .then(() => { requestId.current = null; setFailed(false); onSent(address); })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError) requestId.current = null;
        setFailed(true);
        setError(t(paymentErrorKey(caught)));
      })
      .finally(() => { sending.current = false; });
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); send(); }} noValidate>
      <Group align="flex-start" gap="sm" wrap="nowrap">
        <TextInput
          flex={1}
          type="email"
          label={t('receipt.email.label')}
          placeholder="khach@example.com"
          autoComplete="off"
          value={email}
          maxLength={120}
          onChange={(event) => { setEmail(event.currentTarget.value); setError(null); requestId.current = null; }}
          error={error}
          disabled={issue.isPending}
          data-autofocus
        />
        <Button type="submit" mt={24} loading={issue.isPending}>{failed ? t('receipt.retry') : t('receipt.email.send')}</Button>
      </Group>
    </form>
  );
}
