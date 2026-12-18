'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Group, Loader, Modal, Portal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { tableOrdersQueryOptions } from '@/features/orders';
import { RequestRefundButton } from '@/features/refunds';
import { TableReleaseDialog, type TableReleaseTarget } from '@/features/orders/components/table-release-dialog';
import type { TableBoardFilters } from '@/features/orders/table-sales-navigation';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { issueReceipt } from '../api/payments.api';
import { paymentErrorKey, paymentKeys, retryReceiptOnce, sameSession, sessionGeneration } from '../api/payments.queries';
import { useIssueReceipt } from '../hooks/use-issue-receipt';
import { usePaymentSummary } from '../hooks/use-payment-summary';
import { paymentMethodKey, receiptTitleKey } from '../payment-view';
import type { PaymentMethod, Receipt } from '../schemas/payment.schema';
import { ReceiptDocument } from './receipt-document';
import { ReceiptEmailForm } from './receipt-email-form';
import printClasses from './receipt-print.module.css';

export type ReceiptTarget = { orderId: number; paymentId: number; method: PaymentMethod };

type ReceiptDialogProps = {
  target: ReceiptTarget | null;
  boardFilters?: TableBoardFilters;
  onClose: () => void;
  onMessage: (text: string) => void;
};

/** BH06 "Biên lai" (R1–R6). Opening it issues the receipt as a VIEW: the first issue or a reprint (D8, D15). */
export function ReceiptDialog({ target, boardFilters, onClose, onMessage }: ReceiptDialogProps) {
  const { t } = useTranslation('payments');
  const [release, setRelease] = useState<{ orderId: number; target: TableReleaseTarget } | null>(null);
  const activeRelease = release && release.orderId === target?.orderId ? release.target : null;
  return (
    <>
      <Modal opened={target !== null && activeRelease === null} onClose={onClose} size={640} centered
        keepMounted title={t(receiptTitleKey(target?.method ?? null))} closeButtonProps={{ 'aria-label': t('close') }}>
        {/* A new key per opening: each opening is one VIEW request with its own request id. */}
        {target && <ReceiptBody key={target.paymentId} target={target} onMessage={onMessage}
          onRelease={(value) => setRelease({ orderId: target.orderId, target: value })} />}
      </Modal>
      {activeRelease && <TableReleaseDialog target={activeRelease} boardFilters={boardFilters} onClose={() => setRelease(null)} onReleased={onMessage} />}
    </>
  );
}

function ReceiptBody({ target, onMessage, onRelease }: {
  target: ReceiptTarget;
  onMessage: (text: string) => void;
  onRelease: (value: TableReleaseTarget) => void;
}) {
  const { t } = useTranslation('payments');
  const client = useQueryClient();
  const [requestId] = useState(() => crypto.randomUUID());
  // The VIEW issue is a query so that closing BH06 before it loads aborts it and issues nothing (D8).
  const view = useQuery({
    queryKey: [...paymentKeys.all, 'receipt-view', target.paymentId, requestId],
    queryFn: async ({ signal }) => {
      const generation = sessionGeneration(client);
      const { receipt } = await issueReceipt(target.paymentId, { channel: 'VIEW', requestId }, signal);
      if (sameSession(client, generation)) client.setQueryData(paymentKeys.receipt(target.orderId), receipt); // B7
      return receipt;
    },
    retry: retryReceiptOnce,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (view.isError) {
    return (
      <Stack gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(paymentErrorKey(view.error))}</Text>
        <Button variant="default" size="sm" onClick={() => view.refetch()}>{t('receipt.retry')}</Button>
      </Stack>
    );
  }
  if (!view.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
  return <ReceiptView receipt={view.data} orderId={target.orderId} onMessage={onMessage} onRelease={onRelease} />;
}

function ReceiptView({ receipt, orderId, onMessage, onRelease }: {
  receipt: Receipt;
  orderId: number;
  onMessage: (text: string) => void;
  onRelease: (value: TableReleaseTarget) => void;
}) {
  const { t } = useTranslation('payments');
  const { t: tableText } = useTranslation('tables');
  const print = useIssueReceipt();
  const [printError, setPrintError] = useState<string | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const sending = useRef(false);
  const requestId = useRef<string | null>(null);
  // B6: BH06 may close while PRINT runs; the print copy is gone then, so the browser must not print.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  const table = receipt.order.table;
  const session = useQuery(sessionQuery);
  const tableOrders = useQuery(tableOrdersQueryOptions(table?.id ?? null, session.data));
  const currentVisit = tableOrders.data?.table.visitId;
  const receiptVisit = tableOrders.data?.orders.find((order) => order.id === orderId)?.visitId;
  const currentTableVisit = table && currentVisit != null && currentVisit === receiptVisit
    ? { tableId: table.id, code: table.code, visitId: currentVisit } : null;
  const served = tableOrders.data?.blockers.every((order) => order.pendingUnits === 0);

  // R5: the server records the print first; the browser print dialog opens only after that.
  const printReceipt = () => {
    if (sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setPrintError(null);
    print.mutateAsync({ orderId, paymentId: receipt.paymentId, channel: 'PRINT', requestId: requestId.current })
      .then(() => {
        requestId.current = null;
        onMessage(t('receipt.printed', { code: receipt.code }));
        if (open.current) window.print();
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError) requestId.current = null;
        setPrintError(caught instanceof ApiError && caught.code === 'PRINT_NOT_RECORDED' ? t('apiErrors.PRINT_NOT_RECORDED') : t(paymentErrorKey(caught)));
      })
      .finally(() => { sending.current = false; });
  };

  return (
    <Stack gap="md">
      <ReceiptDocument receipt={receipt} />
      {/* The print copy (D14): hidden on screen, the only thing on paper. */}
      <Portal><div className={printClasses.printCopy} aria-hidden><ReceiptDocument receipt={receipt} /></div></Portal>
      <CompletedRefunds orderId={orderId} />
      {currentTableVisit && (
        <Alert color="var(--cafe-status-info)" variant="light" icon={<CafeIcon name="info" size={18} />} p="xs" title={t('receipt.tableBusy')}>
          <Text size="sm">{t('receipt.tableBusyText', { code: currentTableVisit.code })}{served && <> {t('receipt.served')}</>}</Text>
        </Alert>
      )}
      {printError && (
        <Group gap="sm" role="alert">
          <Text size="sm" c="var(--cafe-status-error)">{printError}</Text>
          <Button size="xs" variant="default" onClick={printReceipt}>{t('receipt.retry')}</Button>
        </Group>
      )}
      {emailOpen && (
        <ReceiptEmailForm
          orderId={orderId}
          paymentId={receipt.paymentId}
          onSent={(email) => { setEmailOpen(false); onMessage(t('receipt.email.sent', { email })); }}
        />
      )}
      <Group justify="flex-end" gap="xs">
        {currentTableVisit && (
          <Button variant="subtle" size="xs" disabled={print.isPending}
            onClick={() => { if (!sending.current) onRelease(currentTableVisit); }}>{tableText('sales.releaseReceipt')}</Button>
        )}
        <RequestRefundButton target={{ kind: 'ORDER', orderId }} size="xs" variant="subtle" />
      </Group>
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={() => setEmailOpen(true)} disabled={emailOpen}>{t('receipt.email.open')}</Button>
        <Button size="sm" loading={print.isPending} onClick={printReceipt}>{t('receipt.print')}</Button>
      </Group>
    </Stack>
  );
}

/** D10/F16: completed refunds are shown on screen below the receipt, outside the print copy. */
function CompletedRefunds({ orderId }: { orderId: number }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const completed = usePaymentSummary(orderId).data?.refunds.filter((refund) => refund.status === 'COMPLETED') ?? [];
  if (completed.length === 0) return null;
  return (
    <Stack gap={4}>
      <Text size="sm" fw={600}>{t('receipt.refunds.title')}</Text>
      {completed.map((refund) => (
        <Text key={refund.id} size="sm">
          {t('receipt.refunds.row', { code: refund.code, amount: formatMoney(refund.amount), method: refund.method ? t(paymentMethodKey(refund.method)) : '–' })}
        </Text>
      ))}
    </Stack>
  );
}
