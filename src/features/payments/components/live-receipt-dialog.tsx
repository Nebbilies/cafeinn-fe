'use client';

import { Alert, Button, Modal, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { sessionQuery, readStaffIdentity } from '../../auth/api/auth.api';
import { isCurrentSession } from '../../auth/api/session-scope';
import { livePaymentKeys } from '../api/payments-live.queries';
import { requestLiveReceipt, type ReceiptTarget } from '../api/receipt-live.api';
import type { LiveReceipt } from '../schemas/receipt-live.schema';

export function LiveReceiptDialog({ target, canIssue, close }: { target: ReceiptTarget; canIssue: boolean; close: () => void }) {
  const { t } = useTranslation('payments');
  const money = useFormatMoney();
  const client = useQueryClient();
  const actor = useQuery(sessionQuery).data;
  const queryKey = [...livePaymentKeys.session(actor?.sessionGeneration ?? ''), 'receipt', target.transactionId, target.orderId, target.rentalId ?? null];
  const allowed = Boolean(actor?.permissions.includes('sales.manage'));
  const query = useQuery({ queryKey, enabled: allowed, retry: false,
    queryFn: ({ signal }) => requestLiveReceipt(target, 'GET', signal) });
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();
  const guard = useRef(false);
  const current = () => Boolean(actor && isCurrentSession(client, actor.id, actor.sessionGeneration, 'sales.manage'));
  const receipt = query.data;
  const missing = query.error instanceof ApiError && query.error.code === 'RECEIPT_NOT_FOUND';

  async function act() {
    if (!actor || !current() || guard.current || !canIssue) return;
    guard.current = true;
    setPending(true);
    setNotice(undefined);
    try {
      const identity = await readStaffIdentity(new AbortController().signal);
      if (!current() || identity.id !== actor.id || identity.sessionId !== actor.sessionId
        || !identity.permissions.includes('sales.manage')) return;
      const issued = await requestLiveReceipt(target, 'POST');
      if (current()) client.setQueryData(queryKey, issued);
    } catch {
      if (!current()) return;
      setNotice('liveReceipt.readback');
      await query.refetch();
    } finally {
      guard.current = false;
      setPending(false);
    }
  }

  function document(value: LiveReceipt) {
    return <Stack gap="xs">
      <Text fw={600}>{value.documentLabel} · {value.transactionCode} · {value.copyKind}</Text>
      <Text>{new Date(value.issuedAt).toLocaleString()}</Text>
      <Text>{t(`method.${value.payment.method}`)}</Text>
      {value.groups.items.map((group) => <div key={group.orderId}>
        <Text fw={600}>{group.orderCode} · {t('live.items')} · {money(group.allocatedAmount)}</Text>
        {group.lines.map((line) => <Text key={line.orderItemId}>{line.menuItemName} × {line.quantity} · {money(line.lineTotal)}</Text>)}
      </div>)}
      {value.groups.surcharges.map((line) => <Text key={line.eventSurchargeId}>{t('live.surcharge')} · {money(line.allocatedAmount)}</Text>)}
      {value.groups.roomCharges.map((line) => <Text key={line.roomRentalId}>{line.roomName} · {money(line.allocatedAmount)}</Text>)}
      {value.groups.discounts.map((line) => <Text key={line.code}>{line.label} · {money(line.amount)}</Text>)}
      <Text fw={700}>{money(value.totals.transactionAmount)}</Text>
      <Text size="sm">{value.disclaimer}</Text>
    </Stack>;
  }

  return <Modal opened onClose={close} title={t('receipt.view')} closeOnClickOutside={!pending} closeOnEscape={!pending}>
    <Stack>
      {query.isPending && <Text>{t('live.loading')}</Text>}
      {query.isError && !missing && <Button onClick={() => void query.refetch()}>{t('receipt.retry')}</Button>}
      {missing && (canIssue ? <Button loading={pending} onClick={() => void act()}>{t('liveReceipt.issue')}</Button>
        : <Alert>{t('apiErrors.RECEIPT_NOT_FOUND')}</Alert>)}
      {notice && <Alert>{t(notice)}</Alert>}
      {receipt && document(receipt)}
    </Stack>
  </Modal>;
}
