'use client';

import { useState } from 'react';
import { Button, Group, Loader, Modal, SegmentedControl, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { PaymentMethod } from '@/features/payments/schemas/payment.schema';
import { OpenShiftLink } from '@/features/shifts';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { refundErrorKey } from '../api/refunds.queries';
import { useExecuteRefund } from '../hooks/use-refund-mutations';
import { useRefundRequest } from '../hooks/use-refund-request';
import { executionChoices } from '../refund-view';
import type { RefundRequest } from '../schemas/refund.schema';
import { RefundRequestDetail } from './refund-request-detail';
import { RefundResultForm } from './refund-result-form';
import { useRefundAction } from './use-refund-action';
import classes from './refunds.module.css';

/**
 * The sales side of one request: its facts, "Hoàn tiền" (cash or a manual transfer, D21) and
 * "Ghi kết quả" for a transfer in progress. The dialog can be closed and resumed (F13).
 */
export function RefundExecutionDialog({ requestId, onClose, onDone }: { requestId: number | null; onClose: () => void; onDone: (text: string) => void }) {
  const { t } = useTranslation('refunds');
  return (
    <Modal opened={requestId !== null} onClose={onClose} size={640} centered title={t('list.salesTitle')} closeButtonProps={{ 'aria-label': t('close') }}>
      {requestId !== null && <ExecutionBody key={requestId} id={requestId} onClose={onClose} onDone={onDone} />}
    </Modal>
  );
}

function ExecutionBody({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: (text: string) => void }) {
  const { t } = useTranslation('refunds');
  const query = useRefundRequest(id);
  const [note, setNote] = useState<string | null>(null);
  if (query.isError && !query.data) {
    return (
      <Stack gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(refundErrorKey(query.error))}</Text>
        <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('retry')}</Button>
      </Stack>
    );
  }
  if (!query.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
  const request = query.data;
  const actions = request.allowedActions;
  return (
    <Stack gap="md">
      <RefundRequestDetail request={request} />
      {note && <Text size="sm" role="status">{note}</Text>}
      {actions.includes('EXECUTE') && <Execute request={request} onDone={(text, done) => { onDone(text); setNote(done.status === 'COMPLETED' ? text : t('execution.transferStarted')); }} />}
      {actions.includes('RECORD_RESULT') && <RefundResultForm request={request} onDone={(text) => { onDone(text); setNote(text); }} />}
      <Group justify="flex-end" className={classes.dialogFooter}>
        <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('close')}</Button>
      </Group>
    </Stack>
  );
}

function Execute({ request, onDone }: { request: RefundRequest; onDone: (text: string, request: RefundRequest) => void }) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const execute = useExecuteRefund();
  const { run, error, reset } = useRefundAction();
  const choices = executionChoices(request);
  const [method, setMethod] = useState<PaymentMethod>(choices.defaultMethod);
  const submit = () => run(
    (requestId) => execute.mutateAsync({ id: request.id, method, requestId }),
    (done) => onDone(done.status === 'COMPLETED' ? t('execution.cashDone', { amount: formatMoney(done.amount) }) : t('execution.transferStarted'), done),
  );
  return (
    <Stack gap="sm">
      <dl className={classes.facts}>
        <dt>{t('execution.amount')}</dt><dd><strong>{formatMoney(request.amount)}</strong></dd>
        <dt>{t('execution.originalMethod')}</dt><dd>{t(`methods.${request.payment.method}`)}</dd>
      </dl>
      <SegmentedControl aria-label={t('execution.method')} value={method} disabled={execute.isPending}
        onChange={(value) => { setMethod(value as PaymentMethod); reset(); }}
        data={choices.methods.map((value) => ({ value, label: t(`methods.${value}`) }))} />
      {method === 'BANK_TRANSFER' && <Text size="xs" c="dimmed">{t('execution.noAccount')}</Text>}
      {error && <Text className={classes.error} role="alert">{error.text}{error.code === 'SHIFT_NOT_OPEN' && <> <OpenShiftLink /></>}</Text>}
      <Group justify="flex-end">
        <Button size="sm" loading={execute.isPending} onClick={submit}>{method === 'CASH' ? t('execution.confirmCash') : t('execution.startTransfer')}</Button>
      </Group>
    </Stack>
  );
}
