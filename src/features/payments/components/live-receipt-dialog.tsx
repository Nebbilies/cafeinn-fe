'use client';

import { Alert, Button, Checkbox, Group, Modal, Portal, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { liveReceiptEmail, liveReceiptPrint } from '@/shared/config/env';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { sessionQuery, readStaffIdentity } from '../../auth/api/auth.api';
import { isCurrentSession } from '../../auth/api/session-scope';
import { livePaymentKeys } from '../api/payments-live.queries';
import { deliverLiveReceipt, requestLiveReceipt, type ReceiptTarget } from '../api/receipt-live.api';
import { liveReceiptEmailLimit, liveReceiptRecipient, type LiveReceipt } from '../schemas/receipt-live.schema';
import classes from './receipt-print.module.css';

function deliveryPending(receiptId: number) {
  try { return Boolean(localStorage.getItem(`cafeinn.receipt.delivery.${receiptId}`)); }
  catch { return true; }
}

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
  const [email, setEmail] = useState('');
  const [deliveryBlocked, setDeliveryBlocked] = useState(false);
  const [verified, setVerified] = useState(false);
  const [copy, setCopy] = useState(false);
  const [printed, setPrinted] = useState<LiveReceipt>();
  const guard = useRef(false);
  const current = () => Boolean(actor && isCurrentSession(client, actor.id, actor.sessionGeneration, 'sales.manage'));
  const receipt = query.data;
  const unresolvedDelivery = receipt && (deliveryBlocked || deliveryPending(receipt.receiptId));
  const missing = query.error instanceof ApiError && query.error.code === 'RECEIPT_NOT_FOUND';

  async function act(channel?: 'PRINT' | 'EMAIL') {
    if (!actor || !current() || guard.current || (!channel && !canIssue) || (channel && (!receipt || !verified
      || (channel === 'PRINT' ? !liveReceiptPrint : !liveReceiptEmail)))) return;
    const recipient = channel === 'EMAIL' && email.length <= liveReceiptEmailLimit
      ? liveReceiptRecipient.safeParse(email).data : undefined;
    if (channel === 'EMAIL' && !recipient) return;
    let deliveryStarted = false;
    guard.current = true;
    setPending(true);
    setNotice(undefined);
    setVerified(false);
    try {
      const identity = await readStaffIdentity(new AbortController().signal);
      if (!current() || identity.id !== actor.id || identity.sessionId !== actor.sessionId
        || !identity.permissions.includes('sales.manage')) return;
      if (!channel) {
        const issued = await requestLiveReceipt(target, 'POST');
        if (current()) client.setQueryData(queryKey, issued);
        return;
      }
      if (!receipt || (channel === 'EMAIL' && !recipient)) return;
      const payload = channel === 'PRINT' ? { channel } as const : { channel: 'EMAIL' as const, recipient: recipient ?? '' };
      const marker = `cafeinn.receipt.delivery.${receipt.receiptId}`;
      const dispatch = async () => {
        if (!current()) return;
        if (localStorage.getItem(marker)) {
          setDeliveryBlocked(true);
          setNotice('liveReceipt.unconfirmed');
          return;
        }
        localStorage.setItem(marker, 'pending');
        deliveryStarted = true;
        const delivered = await deliverLiveReceipt(target, receipt.receiptId, { ...payload, ...(copy ? { copyKind: 'COPY' } : {}) });
        localStorage.removeItem(marker);
        return delivered;
      };
      const delivery = navigator.locks
        ? await navigator.locks.request(marker, { ifAvailable: true }, (lock) => lock ? dispatch() : undefined)
        : await dispatch();
      if (!delivery) return;
      if (!current()) return;
      setNotice(channel === 'PRINT' ? 'liveReceipt.ready' : 'liveReceipt.sent');
      if (channel === 'PRINT' && liveReceiptPrint === 'browser') setPrinted(delivery.receipt);
    } catch {
      if (!current()) return;
      if (deliveryStarted) setDeliveryBlocked(true);
      setNotice(channel ? (deliveryStarted ? 'liveReceipt.unconfirmed' : 'apiErrors.generic') : 'liveReceipt.readback');
      if (!channel) await query.refetch();
    } finally {
      guard.current = false;
      setPending(false);
    }
  }

  function document(value: LiveReceipt) {
    return <Stack gap="xs">
      <Text fw={600}>{value.documentLabel} · {value.transactionCode} · {value.copyKind}</Text>
      <Text>{new Date(value.issuedAt).toLocaleString()}</Text>
      <Text>{t('liveReceipt.transactionTime', { time: new Date(value.transactionCreatedAt).toLocaleString() })}</Text>
      <Text>{t(`method.${value.payment.method}`)}</Text>
      {value.payment.method === 'CASH' ? <>
        {value.payment.cashTendered !== null && <Text>{t('receipt.cashReceived')}: {money(value.payment.cashTendered)}</Text>}
        {value.payment.change !== null && <Text>{t('receipt.change')}: {money(value.payment.change)}</Text>}
      </> : <>
        {value.payment.transferContent !== null && <Text>{t('qr.content')}: {value.payment.transferContent}</Text>}
        {value.payment.bankReference !== null && <Text>{t('receipt.bankReference')}: {value.payment.bankReference}</Text>}
      </>}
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

  return <Modal opened withCloseButton={!pending} onClose={() => { if (!guard.current) close(); }} title={t('receipt.view')} closeOnClickOutside={!pending} closeOnEscape={!pending}>
    <Stack>
      {query.isPending && <Text>{t('live.loading')}</Text>}
      {query.isError && !missing && <Button onClick={() => void query.refetch()}>{t('receipt.retry')}</Button>}
      {missing && (canIssue ? <Button loading={pending} onClick={() => void act()}>{t('liveReceipt.issue')}</Button>
        : <Alert>{t('apiErrors.RECEIPT_NOT_FOUND')}</Alert>)}
      {(notice || unresolvedDelivery) && <Alert>{t(notice ?? 'liveReceipt.unconfirmed')}</Alert>}
      {receipt && document(receipt)}
      {receipt && (liveReceiptPrint || liveReceiptEmail) && <>
        <Text size="sm">{t('liveReceipt.verify')}</Text>
        <Checkbox checked={verified} disabled={pending} onChange={(event) => setVerified(event.currentTarget.checked)}
          label={t('liveReceipt.checked')} />
        <Checkbox checked={copy} disabled={!verified || pending} onChange={(event) => setCopy(event.currentTarget.checked)}
          label={t('liveReceipt.copy')} />
        {liveReceiptEmail && <TextInput type="email" maxLength={liveReceiptEmailLimit} label={t('receipt.email.label')} value={email}
          onChange={(event) => setEmail(event.currentTarget.value)} />}
        <Group>
          {liveReceiptPrint && <Button disabled={Boolean(unresolvedDelivery) || !verified || pending || printed !== undefined} onClick={() => void act('PRINT')}>{t('receipt.print')}</Button>}
          {liveReceiptEmail && <Button disabled={Boolean(unresolvedDelivery) || !verified || pending || email.length > liveReceiptEmailLimit || !liveReceiptRecipient.safeParse(email).success}
            onClick={() => void act('EMAIL')}>{t('receipt.email.send')}</Button>}
          {printed && <Button onClick={() => { if (current()) { window.print(); setPrinted(undefined); } }}>{t('liveReceipt.printDialog')}</Button>}
        </Group>
        {printed && <Portal><div className={classes.printCopy}>{document(printed)}</div></Portal>}
      </>}
    </Stack>
  </Modal>;
}
