'use client';

import { useRef, useState } from 'react';
import { Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { refundErrorKey } from '../api/refunds.queries';
import { useApproveRefund, useRejectRefund, useWithdrawRefund } from '../hooks/use-refund-mutations';
import { useRefundRequest } from '../hooks/use-refund-request';
import { basisError, decisionState } from '../refund-view';
import type { RefundRequest } from '../schemas/refund.schema';
import { RefundTextField } from './refund-reason-field';
import { RefundRequestDetail } from './refund-request-detail';
import { useRefundAction } from './use-refund-action';
import classes from './refunds.module.css';

type Decision = 'approve' | 'reject' | 'withdraw';

/** AD05 detail: the facts, a basis, and "Duyệt yêu cầu", "Từ chối" or "Rút yêu cầu" as the server allows. */
export function RefundDecisionDialog({ requestId, onClose, onDone }: { requestId: number | null; onClose: () => void; onDone: (text: string) => void }) {
  const { t } = useTranslation('refunds');
  return (
    <Modal opened={requestId !== null} onClose={onClose} size={640} centered title={t('list.title')} closeButtonProps={{ 'aria-label': t('close') }}>
      {requestId !== null && <DecisionBody key={requestId} id={requestId} onClose={onClose} onDone={onDone} />}
    </Modal>
  );
}

function DecisionBody({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: (text: string) => void }) {
  const { t } = useTranslation('refunds');
  const query = useRefundRequest(id);
  if (query.isError && !query.data) {
    return (
      <Stack gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(refundErrorKey(query.error))}</Text>
        <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('retry')}</Button>
      </Stack>
    );
  }
  if (!query.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
  return <DecisionForm request={query.data} onClose={onClose} onDone={onDone} />;
}

function DecisionForm({ request, onClose, onDone }: { request: RefundRequest; onClose: () => void; onDone: (text: string) => void }) {
  const { t } = useTranslation('refunds');
  const accountId = useQuery(sessionQuery).data?.id;
  const approve = useApproveRefund();
  const reject = useRejectRefund();
  const withdraw = useWithdrawRefund();
  const { run, error, reset } = useRefundAction();
  const [basis, setBasis] = useState('');
  const [checked, setChecked] = useState(false);
  const state = decisionState(request, accountId);
  const pending = approve.isPending || reject.isPending || withdraw.isPending;
  const decides = state.approve || state.reject || state.withdraw;
  const errorKey = basisError(basis);
  // A different decision is a different action: it gets its own request id.
  const lastDecision = useRef<Decision | null>(null);

  const decide = (decision: Decision) => {
    setChecked(true);
    if (errorKey) return;
    if (lastDecision.current !== decision) reset();
    lastDecision.current = decision;
    const mutation = { approve, reject, withdraw }[decision];
    run(
      (requestId) => mutation.mutateAsync({ id: request.id, basis: basis.trim(), requestId }),
      (decided) => { onDone(t(`decision.done.${decision}`, { code: decided.code })); onClose(); },
    );
  };

  return (
    <Stack gap="md">
      <RefundRequestDetail request={request} />
      {(decides || state.ownRequest) && (
        <RefundTextField label={t('decision.basis')} value={basis} disabled={pending || state.ownRequest} errorKey={checked ? errorKey : null}
          onChange={(value) => { setBasis(value); reset(); }} />
      )}
      {state.ownRequest && <Text size="sm" c="dimmed" role="status">{t('decision.ownRequest')}</Text>}
      {error && <Text className={classes.error} role="alert">{error.text}</Text>}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" disabled={pending} onClick={onClose} data-autofocus>{t('back')}</Button>
        {state.withdraw && <Button variant="subtle" color="var(--cafe-status-error)" size="sm" loading={withdraw.isPending} disabled={pending && !withdraw.isPending} onClick={() => decide('withdraw')}>{t('decision.withdraw')}</Button>}
        {(state.reject || state.ownRequest) && (
          <Button variant="default" color="var(--cafe-status-error)" size="sm" loading={reject.isPending} disabled={state.ownRequest || (pending && !reject.isPending)} onClick={() => decide('reject')}>{t('decision.reject')}</Button>
        )}
        {(state.approve || state.ownRequest) && (
          <Button size="sm" loading={approve.isPending} disabled={state.ownRequest || (pending && !approve.isPending)} onClick={() => decide('approve')}>{t('decision.approve')}</Button>
        )}
      </Group>
    </Stack>
  );
}
