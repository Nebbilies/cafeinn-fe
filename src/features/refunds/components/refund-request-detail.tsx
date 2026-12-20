'use client';

import type { ReactNode } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatRefundTime, netAmount, refundStatusView, sourceView } from '../refund-view';
import type { RefundRequest } from '../schemas/refund.schema';
import { RefundStatusBadge } from './refund-status-badge';
import classes from './refunds.module.css';

/** The facts of one request, shared by AD05 and the sales list (Behavior "Approving" 2, "Executing" 6). */
export function RefundRequestDetail({ request }: { request: RefundRequest }) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const status = refundStatusView(request);
  const { refund, decision, sourceAmounts } = request;
  const source = sourceView(request.source);
  const collection: Row[] = [
    [t('detail.order'), request.order?.code ?? t('list.noOrder')],
    [t('detail.collection'), request.payment.code],
    [t('detail.method'), t(`methods.${request.payment.method}`)],
    [t('detail.shift'), request.payment.shift.code],
    [t('detail.source'), source.key ? <>{t(source.key)}{source.detail && <Text size="xs" c="dimmed">{source.detail}</Text>}</> : source.detail],
    [t('detail.sourceCollected'), formatMoney(sourceAmounts.collected)],
    [t('detail.sourceRefunded'), formatMoney(sourceAmounts.refunded)],
    [t('detail.sourceHeld'), formatMoney(sourceAmounts.held)],
  ];
  const requested: Row[] = [
    [t('detail.reason'), request.reason],
    [t('detail.requestedBy'), request.requestedBy.name],
    [t('detail.requestedAt'), formatRefundTime(request.requestedAt)],
  ];
  const outcome: Row[] = [];
  if (decision) {
    outcome.push([t('detail.decidedBy'), decision.by.name], [t('detail.basis'), decision.basis], [t('detail.decidedAt'), formatRefundTime(decision.at)]);
  }
  if (refund) {
    outcome.push([t('detail.refundMethod'), t(`methods.${refund.method}`)], [t('detail.refundShift'), refund.shift.code]);
    if (refund.completedAt) outcome.push([t('detail.refundTime'), formatRefundTime(refund.completedAt)]);
    if (refund.bankReference) outcome.push([t('detail.bankReference'), refund.bankReference]);
  }
  if (request.status === 'COMPLETED') {
    outcome.push(
      [t('detail.original'), formatMoney(request.payment.amount)],
      [t('detail.refunded'), formatMoney(request.amount)],
      [t('detail.net'), formatMoney(netAmount(request.payment.amount, request.amount))],
    );
  }
  return (
    <Stack gap="md">
      <Group justify="space-between" gap="sm" align="flex-start" className={classes.requestHeading}>
        <Stack gap={4} align="flex-start">
          <Text component="h2" fw={600}>{t('detail.title', { code: request.code })}</Text>
          <RefundStatusBadge request={request} />
        </Stack>
        <dl className={classes.heroAmount}>
          <dt>{t('detail.amount')}</dt>
          <dd>{formatMoney(request.amount)}</dd>
        </dl>
      </Group>
      {status.noteKey && <Text size="sm" c="dimmed" role="status">{t(status.noteKey)}</Text>}
      <DetailGroup title={t('detail.collection')} rows={collection} />
      <DetailGroup title={t('detail.requestGroup')} rows={requested} />
      {outcome.length > 0 && <DetailGroup title={t('detail.outcomeGroup')} rows={outcome} />}
      {request.items.length > 0 && (
        <Stack gap={2}>
          <Text size="sm" fw={600}>{t('detail.items')}</Text>
          {request.items.map((item) => (
            <Text key={item.orderItemId} size="sm">{t('detail.itemLine', { name: item.name, prepared: item.preparedQuantity, unprepared: item.unpreparedQuantity })}</Text>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

type Row = [string, ReactNode];

function DetailGroup({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <Stack component="section" gap="xs" className={classes.detailGroup}>
      <Text component="h3" size="sm" fw={600}>{title}</Text>
      <dl className={classes.facts}>
        {rows.map(([label, value]) => <div key={label} className={classes.factRow}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </Stack>
  );
}
