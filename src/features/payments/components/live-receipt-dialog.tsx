'use client';

import { Alert, Button, Checkbox, Group, Modal, Portal, Stack, Text, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { liveReceiptEmail, liveReceiptPrint } from '@/shared/config/env';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { sessionQuery, readStaffIdentity } from '../../auth/api/auth.api';
import { isCurrentSession } from '../../auth/api/session-scope';
import { livePaymentKeys } from '../api/payments-live.queries';
import { deliverLiveReceipt, requestLiveReceipt, type ReceiptTarget } from '../api/receipt-live.api';
import { vietnamDateTime } from '../payment-view';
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
  const visibleNotice = receipt && notice === 'liveReceipt.readback' ? undefined : notice;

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
    return <article className={classes.document}>
      <header className={classes.liveHeading}>
        <div>
          <Text size="sm" className={classes.context}>{t('liveReceipt.documentLabel')}</Text>
          <h2 className={classes.code}>{value.transactionCode}</h2>
        </div>
        <Text size="sm" className={classes.context}>{t(`liveReceipt.copyKind.${value.copyKind}`)}</Text>
      </header>
      <dl className={classes.rows}>
        <div className={classes.row}><dt>{t('liveReceipt.issuedAt')}</dt><dd>{vietnamDateTime(value.issuedAt)}</dd></div>
        <div className={classes.row}><dt>{t('liveReceipt.transactionAt')}</dt><dd>{vietnamDateTime(value.transactionCreatedAt)}</dd></div>
        <div className={classes.row}><dt>{t('method.label')}</dt><dd>{t(`method.${value.payment.method}`)}</dd></div>
        {value.payment.cashTendered !== null && <div className={classes.row}><dt>{t('receipt.cashReceived')}</dt><dd>{money(value.payment.cashTendered)}</dd></div>}
        {value.payment.change !== null && <div className={classes.row}><dt>{t('receipt.change')}</dt><dd>{money(value.payment.change)}</dd></div>}
        {value.payment.transferContent !== null && <div className={classes.row}><dt>{t('qr.content')}</dt><dd>{value.payment.transferContent}</dd></div>}
        {value.payment.bankReference !== null && <div className={classes.row}><dt>{t('receipt.bankReference')}</dt><dd>{value.payment.bankReference}</dd></div>}
      </dl>
      {value.groups.items.map((group) => <section key={group.orderId} className={classes.liveGroup}>
        <Group justify="space-between" gap="xs">
          <Text component="h3" size="sm" fw={700}>{t('live.items')} ({group.orderCode})</Text>
          <Text size="sm" fw={600}>{money(group.allocatedAmount)}</Text>
        </Group>
        {group.lines.length > 0 && <table className={classes.lines} aria-label={t('live.items')}><tbody>
          {group.lines.map((line) => <tr key={line.orderItemId}>
            <td>{line.menuItemName}<span className={classes.meta}>{line.quantity} × {money(line.unitPrice)}</span></td>
            <td className={classes.amount}>{money(line.lineTotal)}</td>
          </tr>)}
        </tbody></table>}
      </section>)}
      <dl className={classes.rows}>
        {value.groups.roomCharges.map((line) => <div key={line.roomRentalId} className={classes.row}><dt>
          {t('live.room')}<span className={classes.meta}>{line.roomName} ({line.roomCode})</span>
        </dt><dd>{money(line.allocatedAmount)}</dd></div>)}
        {value.groups.surcharges.map((line) => <div key={line.eventSurchargeId} className={classes.row}>
          <dt>{t('live.surcharge')}<span className={classes.meta}>{line.orderCode}</span></dt><dd>{money(line.allocatedAmount)}</dd>
        </div>)}
        {value.groups.discounts.map((line) => <div key={line.code} className={classes.row}><dt>{line.label}</dt><dd>{money(line.amount)}</dd></div>)}
        <div className={`${classes.row} ${classes.strong}`}><dt>{t('liveReceipt.total')}</dt><dd>{money(value.totals.transactionAmount)}</dd></div>
      </dl>
      <p className={classes.internal}>{t('receipt.internal')}</p>
    </article>;
  }

  return <Modal opened withCloseButton={!pending} onClose={() => { if (!guard.current) close(); }} title={t('receipt.view')}
    closeOnClickOutside={!pending} closeOnEscape={!pending} classNames={{ content: classes.liveModal, body: classes.liveModalBody }}>
    <Stack>
      {query.isPending && <Text role="status">{t('live.loading')}</Text>}
      {query.isError && !missing && <Button onClick={() => void query.refetch()}>{t('receipt.retry')}</Button>}
      {missing && (canIssue ? <Button loading={pending} onClick={() => void act()}>{t('liveReceipt.issue')}</Button>
        : <Alert color="info" icon={<CafeIcon name="info" />}>{t(target.rentalId ? 'liveReceipt.rentalEvidenceMissing' : 'apiErrors.RECEIPT_NOT_FOUND')}</Alert>)}
      {(visibleNotice || unresolvedDelivery) && <Alert role="status" icon={<CafeIcon name="info" />}
        color={visibleNotice === 'liveReceipt.ready' || visibleNotice === 'liveReceipt.sent' ? 'success' : 'warning'}>
        {t(visibleNotice ?? 'liveReceipt.unconfirmed')}
      </Alert>}
      {receipt && document(receipt)}
      {receipt && (liveReceiptPrint || liveReceiptEmail) && <>
        <Text size="sm" c="dimmed">{t('liveReceipt.verify')}</Text>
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
