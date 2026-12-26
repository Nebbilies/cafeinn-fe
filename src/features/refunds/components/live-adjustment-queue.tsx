'use client';

import { Alert, Anchor, Button, Group, Modal, Pagination, Paper, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { decideLiveAdjustment, listLiveAdjustments, readLiveAdjustment } from '../api/refunds-live.api';
import { useLiveRefundWrite } from '../hooks/use-live-refund-write';
import { LiveFinanceStatus } from './live-finance-status';
import classes from './live-finance.module.css';

type DecisionIssue = { kind: 'exceeds' | 'refused' | 'unknown'; needsRead: boolean };
const permission = 'refunds.approve';
const detailOptions = (generation: string, id: number) => queryOptions({
  queryKey: ['charge-adjustments-live', generation, 'detail', id],
  queryFn: ({ signal }) => readLiveAdjustment(id, signal),
  retry: false,
});

export function LiveAdjustmentQueue({ generation, review }: { generation: string; review: boolean }) {
  const { t } = useTranslation('refunds');
  const money = useFormatMoney();
  const client = useQueryClient();
  const { busy, run, current } = useLiveRefundWrite();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number>();
  const [basis, setBasis] = useState('');
  const [issues, setIssues] = useState<Partial<Record<number, DecisionIssue>>>({});
  const query = useQuery({ queryKey: ['charge-adjustments-live', generation, 'list', page],
    queryFn: ({ signal }) => listLiveAdjustments(page, signal) });
  const detail = useQuery({ ...detailOptions(generation, selected ?? 0), enabled: selected !== undefined });
  const row = detail.data;
  const issue = selected === undefined ? undefined : issues[selected];
  const lastPage = Math.max(1, query.data?.pagination.totalPages ?? 1);
  const canDecide = review && row?.status === 'PENDING_APPROVAL' && !detail.isError && !issue?.needsRead;

  async function readAgain(id: number, previous?: DecisionIssue) {
    try {
      const options = detailOptions(generation, id);
      if (previous?.needsRead) await client.cancelQueries({ queryKey: options.queryKey, exact: true });
      await client.fetchQuery(options);
      if (previous && current(permission)) {
        setIssues((all) => ({ ...all, [id]: previous.kind === 'unknown' ? undefined : { ...previous, needsRead: false } }));
      }
    } catch {
      // Keep the pending result and let the reviewer request the same record again.
    }
  }

  async function decide(decision: 'approve' | 'reject') {
    if (!row || !canDecide || detail.isFetching || !basis.trim() || (decision === 'approve' && issue?.kind === 'exceeds')) return;
    const id = row.id;
    try {
      const result = await run(permission, (stillAllowed) => {
        if (stillAllowed()) return decideLiveAdjustment(id, decision, basis.trim());
        return Promise.resolve(undefined);
      });
      if (result && current(permission)) {
        client.setQueryData(detailOptions(generation, id).queryKey, result);
        setIssues((all) => ({ ...all, [id]: undefined }));
      }
    } catch (error) {
      if (!current(permission)) return;
      const kind = error instanceof ApiError && error.code === 'CHARGE_ADJUSTMENT_EXCEEDS_UNCOLLECTED'
        ? 'exceeds'
        : error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408
          ? 'refused' : 'unknown';
      const next = { kind, needsRead: true } as const;
      setIssues((all) => ({ ...all, [id]: next }));
      await readAgain(id, next);
    }
  }

  return <Paper withBorder className={classes.panel}><Stack>
    <Title order={2} size="h5" className={classes.title}><CafeIcon name="pencil" />{t('live.adjustments')}</Title>
    {query.isPending && <Text role="status">{t('loading')}</Text>}
    {query.isError && <Alert color="error">{t('live.loadError')} <Button onClick={() => void query.refetch()}>{t('retry')}</Button></Alert>}
    {query.data?.items.length === 0 && <Text>{t('live.empty')}</Text>}
    {Boolean(query.data?.items.length) && <Table className={classes.table}>
      <Table.Thead><Table.Tr>
        <Table.Th>{t('live.request')}</Table.Th><Table.Th>{t('detail.source')}</Table.Th>
        <Table.Th>{t('live.amount')}</Table.Th><Table.Th>{t('live.status')}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>{query.data?.items.map((item) => <Table.Tr key={item.id}>
        <Table.Td><Anchor component="button" className={classes.code}
          onClick={() => { setSelected(item.id); setBasis(''); }}>#{item.id}</Anchor>
          <Text size="xs" c="dimmed">{item.orderCode}</Text>
          <Text size="xs" c="dimmed" className={classes.mobileSource}>{t(`live.sourceKind.${item.source}`)}</Text></Table.Td>
        <Table.Td>{t(`live.sourceKind.${item.source}`)}</Table.Td>
        <Table.Td>{money(item.reductionAmount)}</Table.Td>
        <Table.Td><LiveFinanceStatus status={item.status} /></Table.Td>
      </Table.Tr>)}</Table.Tbody>
    </Table>}
    {lastPage > 1 && <Pagination total={lastPage} value={Math.min(page, lastPage)} onChange={setPage} />}
    {query.data && page > lastPage && <Button onClick={() => setPage(lastPage)}>{t('live.lastPage')}</Button>}
    {selected !== undefined && <Modal key={selected} opened onClose={() => { if (!busy) setSelected(undefined); }}
      withCloseButton={!busy} closeOnClickOutside={!busy} closeOnEscape={!busy}
      title={`${t('live.adjustments')} #${selected}`}
      classNames={{ content: classes.modal, body: classes.modalBody }}>
      <Stack>
        {detail.isPending && <Text role="status">{t('loading')}</Text>}
        {(detail.isError || issue?.needsRead) && <Alert color="warning" role="status">
          {t(issue?.needsRead ? 'live.unconfirmed' : 'live.loadError')}
          <Group mt="xs"><Button variant="default" loading={detail.isFetching} onClick={() => void readAgain(selected, issue)}>
            {t('live.readAgain')}</Button></Group>
        </Alert>}
        {row && <>
          <Group className={classes.summary}>
            <Text fw={600} className={classes.amount}>{money(row.reductionAmount)}</Text>
            <LiveFinanceStatus status={row.status} />
          </Group>
          <dl className={classes.facts}>
            <div><dt>{t('detail.order')}</dt><dd>{row.orderCode}</dd></div>
            <div><dt>{t('detail.source')}</dt><dd>{t(`live.sourceKind.${row.source}`)} #{row.roomRentalId ?? row.eventSurchargeId}</dd></div>
            <div><dt>{t('detail.reason')}</dt><dd>{row.reason}</dd></div>
            {row.approvalBasis && <>
              <div><dt>{t('detail.decidedBy')}</dt><dd>{row.reviewerName}</dd></div>
              <div><dt>{t('detail.basis')}</dt><dd>{row.approvalBasis}</dd></div>
            </>}
          </dl>
          {row.status === 'PENDING_APPROVAL' && issue && !issue.needsRead && <Alert color="warning">
            {t(issue.kind === 'exceeds' ? 'live.adjustmentExceeds' : 'live.refused')}
          </Alert>}
          {canDecide && <>
            <TextInput label={t('live.reason')} value={basis} maxLength={255} onChange={(event) => setBasis(event.currentTarget.value)} />
            <Group>
              <Button className={classes.cta} disabled={!basis.trim() || busy || detail.isFetching || issue?.kind === 'exceeds'}
                onClick={() => void decide('approve')}>{t('live.approve')}</Button>
              <Button className={classes.cta} variant="default" disabled={!basis.trim() || busy || detail.isFetching}
                onClick={() => void decide('reject')}>{t('live.reject')}</Button>
            </Group>
          </>}
        </>}
      </Stack>
    </Modal>}
  </Stack></Paper>;
}
