'use client';

import { Alert, Anchor, Button, Checkbox, Group, Modal, Pagination, Paper, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { SalesRefundsPage } from './sales-refunds-page';
import { AdjustmentsPage } from './adjustments-page';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { canAccessSection } from '@/features/portal/portal-navigation';
import { PortalPageHeader } from '@/features/portal';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { LiveAdjustmentQueue } from './live-adjustment-queue';
import { LiveFinanceStatus } from './live-finance-status';
import classes from './live-finance.module.css';
import { listLiveRefunds, readLiveRefund, executeLiveBankRefund, reconcileLiveRefund } from '../api/refunds-live.api';
import { liveRefundKey, useLiveRefundWrite } from '../hooks/use-live-refund-write';
import { refundPreparationVerified } from '../refund-cancellation-evidence';
import { refundStatus } from '../schemas/refund-live.schema';
import { useRefundFilters } from './use-refund-filters';

export function LiveRefundsPage({ review = false }: { review?: boolean }) {
  const { t } = useTranslation('refunds');
  const { actor } = useLiveRefundWrite();
  const params = useSearchParams();
  const fixtureAllowed = actor?.permissions.includes(review ? 'refunds.approve' : 'sales.manage');
  if (params.get('source') === 'fixture') {
    if (!fixtureAllowed) return <Alert role="alert">{t('live.denied')}</Alert>;
    return <>
      <Anchor component={Link} href={review ? '/portal/adjustments' : '/portal/sales/refunds'}>{t('live.backLive')}</Anchor>
      {review ? <AdjustmentsPage /> : <SalesRefundsPage />}
    </>;
  }
  if (!actor?.permissions.some((permission) => permission === 'refunds.request' || permission === 'refunds.approve')) {
    return <Alert>{t('live.denied')}
      {fixtureAllowed && <Anchor component={Link} href="/portal/sales/refunds?source=fixture">{t('live.fixture')}</Anchor>}
    </Alert>;
  }
  if (review && !actor.permissions.includes('refunds.approve')) return null;
  return <Stack key={actor.sessionGeneration}>
    <PortalPageHeader title={t(review ? 'list.title' : 'list.salesTitle')} />
    <Stack className={classes.workspace}>
      <Group className={classes.links}>
        {fixtureAllowed && <Anchor component={Link} href={`${review ? '/portal/adjustments' : '/portal/sales/refunds'}?source=fixture`}>{t('live.fixture')}</Anchor>}
        {!review && actor.permissions.includes('refunds.approve') && canAccessSection(actor, 'payment-reconciliation') && <Anchor component={Link}
          href="/portal/payment-reconciliation">{t('list.tabs.unresolved')}</Anchor>}
      </Group>
      <LiveRefundQueue generation={actor.sessionGeneration} review={review} />
      <LiveAdjustmentQueue generation={actor.sessionGeneration} review={review} />
    </Stack>
  </Stack>;
}

function LiveRefundQueue({ generation, review }: { generation: string; review: boolean }) {
  const { t } = useTranslation('refunds');
  const money = useFormatMoney();
  const { filters, navigate } = useRefundFilters('ALL');
  const query = useQuery({
    queryKey: [...liveRefundKey(generation), 'list', filters.page, filters.status],
    queryFn: ({ signal }) => listLiveRefunds(filters.page, filters.status, signal),
  });
  const maxPage = Math.max(1, query.data?.pagination.totalPages ?? 1);
  if (query.data && filters.page > maxPage) {
    return <Button onClick={() => navigate({ ...filters, page: maxPage })}>{t('live.lastPage')}</Button>;
  }
  return <Paper withBorder className={classes.panel}>
    <Stack>
      <div className={classes.toolbar}>
        <Title order={2} size="h5" className={classes.title}><CafeIcon name="receipt" />{t('live.refundQueue')}</Title>
        <Select className={classes.filter} label={t('live.status')} value={filters.status} allowDeselect={false}
          data={['ALL', ...refundStatus.options].map((value) => ({ value, label: t(value === 'ALL' ? 'live.all' : `status.${value}`) }))}
          onChange={(value) => {
            const status = refundStatus.safeParse(value);
            navigate({ ...filters, page: 1, status: status.success ? status.data : 'ALL' });
          }} />
      </div>
      {query.isPending && <Text>{t('loading')}</Text>}
      {query.isError && <Alert>{t('live.loadError')} <Button onClick={() => void query.refetch()}>{t('retry')}</Button></Alert>}
      {query.data && query.data.items.length > 0 && <Table className={classes.table}>
        <Table.Thead><Table.Tr>
          <Table.Th>{t('live.request')}</Table.Th><Table.Th>{t('detail.source')}</Table.Th>
          <Table.Th>{t('live.amount')}</Table.Th><Table.Th>{t('live.status')}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>{query.data.items.map((row) => <Table.Tr key={row.id}>
          <Table.Td>
            <Anchor component="button" className={classes.code} onClick={() => navigate({ ...filters, request: row.id })}>#{row.id}</Anchor>
            <Text size="xs" c="dimmed">{row.targetSource.orderCode}</Text>
            <Text size="xs" c="dimmed" className={classes.mobileSource}>{t(`live.sourceKind.${row.targetSource.kind}`)}</Text>
          </Table.Td>
          <Table.Td>{t(`live.sourceKind.${row.targetSource.kind}`)}</Table.Td>
          <Table.Td>{money(row.amount)}</Table.Td>
          <Table.Td><LiveFinanceStatus status={row.status === 'APPROVED' && row.originalCollection.method === 'BANK_TRANSFER'
            && row.refundTransactionId ? 'PENDING_RECONCILIATION' : row.status} /></Table.Td>
        </Table.Tr>)}</Table.Tbody>
      </Table>}
      {query.data?.items.length === 0 && <Text>{t('live.empty')}</Text>}
      {maxPage > 1 && <Pagination total={maxPage} value={filters.page} onChange={(page) => navigate({ ...filters, page })} />}
    </Stack>
    {filters.request !== null && <LiveRefundDetail key={filters.request} id={filters.request} generation={generation}
      review={review} close={() => navigate({ ...filters, request: null })} />}
  </Paper>;
}

const bankAttemptSchema = z.strictObject({ id: z.int().positive(), requestKey: z.uuid() });
function readBankAttempt(key: string, id: number) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const attempt = bankAttemptSchema.safeParse(JSON.parse(raw));
    return attempt.success && attempt.data.id === id ? attempt.data : undefined;
  } catch { return undefined; }
}

function LiveRefundDetail({ id, generation, review, close }: { id: number; generation: string; review: boolean; close: () => void }) {
  const { t } = useTranslation('refunds');
  const money = useFormatMoney();
  const client = useQueryClient();
  const { actor, run, busy, current: ownsSession } = useLiveRefundWrite();
  const [notice, setNotice] = useState<string>();
  const [verified, setVerified] = useState(false);
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [shiftId, setShiftId] = useState<number | null>();
  const scope = actor?.sessionId ?? actor?.loginMarker;
  const attemptKey = scope && actor ? `cafeinn.bank-refund.${actor.id}.${scope}.${id}` : null;
  const attempt = attemptKey ? readBankAttempt(attemptKey, id) : null;
  const query = useQuery({ queryKey: [...liveRefundKey(generation), 'detail', id],
    queryFn: ({ signal }) => readLiveRefund(id, signal), retry: false });
  const row = query.data;
  const evidence = client.getQueryData<Parameters<typeof refundPreparationVerified>[1]>([...liveRefundKey(generation), 'cancellation', id]);
  const preparationOK = row ? refundPreparationVerified(row, evidence) : false;
  const executeGrant = actor?.permissions.includes('refunds.request') ? 'refunds.request'
    : actor?.permissions.includes('sales.manage') ? 'sales.manage' : undefined;
  const canStage = Boolean(attemptKey) && row?.status === 'APPROVED' && !row.refundTransactionId && preparationOK && !review
    && row.originalCollection.method === 'BANK_TRANSFER' && Boolean(executeGrant);
  // The backend leaves an approved bank refund linked only while the refund transaction
  // is pending. Reconciliation finalizes that link. Preparation evidence gates new execution.
  const canReconcile = row?.status === 'APPROVED' && Boolean(row.refundTransactionId) && review
    && row.originalCollection.method === 'BANK_TRANSFER' && actor?.permissions.includes('refunds.approve');
  const pendingBank = row?.status === 'APPROVED' && row.originalCollection.method === 'BANK_TRANSFER' && Boolean(row.refundTransactionId);
  const canRecover = Boolean(attempt && !review && executeGrant && row?.refundTransactionId
    && ['APPROVED', 'COMPLETED'].includes(row.status) && row.originalCollection.method === 'BANK_TRANSFER');
  async function submit(outcome?: 'SUCCEEDED' | 'FAILED', recover = false) {
    const grant = outcome ? 'refunds.approve' : executeGrant;
    if (!grant || (!outcome && !attemptKey) || (recover ? !canRecover : !verified || (outcome ? !canReconcile : !canStage))) return;
    setVerified(false);
    setNotice(undefined);
    try {
      const result = await run(grant, async (stillAllowed) => {
        async function operate() {
          const current = await readLiveRefund(id, new AbortController().signal);
          if (!stillAllowed() || current.originalCollection.method !== 'BANK_TRANSFER'
            || current.originalCollection.kind !== 'COLLECTION' || current.originalCollection.status !== 'SUCCEEDED') return;
          if (outcome) {
            if (!current.refundTransactionId || current.status !== 'APPROVED' || current.refundTransactionId !== row?.refundTransactionId) {
              throw new Error('Refund transaction changed');
            }
            return reconcileLiveRefund(id, outcome === 'SUCCEEDED' ? { outcome, bankReference: reference.trim() }
              : { outcome, reason: reason.trim() }, current.refundTransactionId);
          }
          if (!attemptKey) return;
          const stored = readBankAttempt(attemptKey, id);
          if (stored === undefined || (recover && (!stored || !current.refundTransactionId || current.refundTransactionId !== row?.refundTransactionId))) {
            throw new Error('Refund recovery requires a verified attempt');
          }
          // A replay of an existing transaction cannot authorize a fresh payout.
          const linked = current.refundTransactionId;
          if (linked ? (!recover || !['APPROVED', 'COMPLETED'].includes(current.status))
            : (current.status !== 'APPROVED' || !refundPreparationVerified(current, evidence))) throw new Error('Refund changed');
          const payload = stored ?? { id, requestKey: crypto.randomUUID() };
          const record = JSON.stringify(payload);
          localStorage.setItem(attemptKey, record);
          const result = await executeLiveBankRefund(id, payload.requestKey, linked ?? undefined);
          if (stillAllowed() && localStorage.getItem(attemptKey) === record) localStorage.removeItem(attemptKey);
          return result;
        }
        return navigator.locks && attemptKey
          ? navigator.locks.request(attemptKey, { ifAvailable: true }, (lock) => lock ? operate() : undefined)
          : operate();
      });
      if (result && ownsSession(grant)) { setShiftId(result.refundTransaction.receivedInShiftId); setNotice('live.ledgerOnly'); }
    } catch {
      if (ownsSession(grant)) setNotice('live.unconfirmed');
    }
  }
  return <Modal opened onClose={close} title={`${t('live.request')} #${id}`} closeOnClickOutside={!busy} closeOnEscape={!busy}
    classNames={{ content: classes.modal, body: classes.modalBody }}>
    <Stack>
      {query.isPending && <Text>{t('loading')}</Text>}
      {query.isError && <Alert>{t('live.loadError')} <Button onClick={() => void query.refetch()}>{t('retry')}</Button></Alert>}
      {notice && <Alert>{t(notice)}{shiftId ? ` #${shiftId}` : ''}</Alert>}
      {row && <>
        <Group className={classes.summary}>
          <Text fw={600} size="lg" className={classes.amount}>{money(row.amount)}</Text>
          <LiveFinanceStatus status={pendingBank ? 'PENDING_RECONCILIATION' : row.status} />
        </Group>
        <Stack gap="xs" className={classes.block}>
          <Title order={3} size="h6" className={classes.title}><CafeIcon name="receipt" />{t('live.originalCollection')}</Title>
          <dl className={classes.facts}>
            <div><dt>{t('detail.order')}</dt><dd>{row.targetSource.orderCode ?? row.targetSource.orderId ?? '—'}</dd></div>
            <div><dt>{t('detail.source')}</dt><dd>{t(`live.sourceKind.${row.targetSource.kind}`)}
              {(row.targetSource.roomRentalId ?? row.targetSource.eventSurchargeId) !== null && <> #{row.targetSource.roomRentalId ?? row.targetSource.eventSurchargeId}</>}</dd></div>
            <div><dt>{t('detail.collection')}</dt><dd>#{row.originalCollection.transactionId}</dd></div>
            <div><dt>{t('detail.method')}</dt><dd>{t(`method.${row.originalCollection.method}`, { ns: 'payments' })}</dd></div>
            <div><dt>{t('detail.reason')}</dt><dd>{row.reason}</dd></div>
            {row.requestedBy && <div><dt>{t('detail.requestedBy')}</dt><dd>{row.requestedBy.fullName}</dd></div>}
            {row.reviewer && <div><dt>{t('detail.decidedBy')}</dt><dd>{row.reviewer.fullName}</dd></div>}
            {row.approvalBasis && <div><dt>{t('detail.basis')}</dt><dd>{row.approvalBasis}</dd></div>}
          </dl>
        </Stack>
        {Boolean(row.returnedItems?.length) && <Stack gap="xs" className={classes.block}>
          <Title order={3} size="h6" className={classes.title}><CafeIcon name="menu-book" />{t('live.returnedItems')}</Title>
          <dl className={classes.facts}>{row.returnedItems?.map((item) => <div key={item.orderItemId}>
            <dt>{t('live.orderItem', { id: item.orderItemId })}</dt><dd>{t('live.units', { quantity: item.quantity })}</dd>
          </div>)}</dl>
        </Stack>}
        <Stack gap="xs" className={classes.block}>
          <Title order={3} size="h6">{t('live.refundBalance')}</Title>
          <dl className={classes.facts}>
            <div><dt>{t('live.completedAmount')}</dt><dd>{money(row.balance.completedRefundAmount)}</dd></div>
            <div><dt>{t('live.reserved')}</dt><dd>{money(row.balance.reservedRefundAmount)}</dd></div>
            <div><dt>{t('live.refundable')}</dt><dd>{money(row.balance.refundableAmount)}</dd></div>
          </dl>
        </Stack>
        {row.refundTransactionId && <Text>{t('live.ledgerOnly')} #{row.refundTransactionId}</Text>}
        {!preparationOK && <Alert>{t('live.preparationGate')}</Alert>}
        {review && (row.status === 'PENDING_APPROVAL' || row.status === 'FAILED') &&
          <Alert>{t(row.requestedBy?.id === actor?.id ? 'live.selfDecision' : 'live.f6')}</Alert>}
        {row.status === 'APPROVED' && row.originalCollection.method === 'CASH' && <Alert>{t('live.f21')}</Alert>}
        {pendingBank && <Alert>{t('live.bankHandoff')}</Alert>}
        {pendingBank && !review && actor?.permissions.includes('refunds.approve') &&
          <Anchor component={Link} href={`/portal/adjustments?request=${id}`}>{t('list.title')}</Anchor>}
        {canRecover && <Button disabled={busy} onClick={() => void submit(undefined, true)}>{t('live.retrySame')}</Button>}
        {!attemptKey && !review && !row.refundTransactionId && row.status === 'APPROVED'
          && row.originalCollection.method === 'BANK_TRANSFER' && Boolean(executeGrant) && <Alert>{t('live.bankSessionRequired')}</Alert>}
        {attempt === undefined && !review && <Alert>{t('live.unconfirmed')}</Alert>}
        {(canStage || canReconcile) && <Checkbox checked={verified} disabled={busy}
          onChange={(event) => setVerified(event.currentTarget.checked)} label={t('live.verifyPayout')} />}
        {canStage && <Button disabled={!verified || busy} onClick={() => void submit()}>{t('live.stage')}</Button>}
        {canReconcile && <>
          <TextInput maxLength={100} value={reference} onChange={(event) => setReference(event.currentTarget.value)} label={t('live.reference')} />
          <Button disabled={!verified || !reference.trim() || busy} onClick={() => void submit('SUCCEEDED')}>{t('live.recordSuccess')}</Button>
          <TextInput maxLength={255} value={reason} onChange={(event) => setReason(event.currentTarget.value)} label={t('live.reason')} />
          <Button variant="default" disabled={!verified || !reason.trim() || busy} onClick={() => void submit('FAILED')}>{t('live.recordFailure')}</Button>
        </>}
      </>}
    </Stack>
  </Modal>;
}
