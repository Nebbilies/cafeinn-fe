'use client';

import type { ReactNode } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatRefundTime, netAmount, refundStatusView, sourceKindKey } from '../refund-view';
import type { RefundRequest } from '../schemas/refund.schema';
import { RefundStatusBadge } from './refund-status-badge';
import classes from './refunds.module.css';

/** The facts of one request, shared by AD05 and the sales list (Behavior "Approving" 2, "Executing" 6). */
export function RefundRequestDetail({ request }: { request: RefundRequest }) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  const status = refundStatusView(request);
  const { refund, decision, sourceAmounts } = request;
  type Row = [string, ReactNode];
  const rows: Row[] = [
    [t('detail.order'), request.order?.code ?? t('list.noOrder')],
    [t('detail.collection'), request.payment.code],
    [t('detail.method'), t(`methods.${request.payment.method}`)],
    [t('detail.shift'), request.payment.shift.code],
    [t('detail.source'), `${t(sourceKindKey(request.source.kind))}: ${request.source.label}`],
    [t('detail.sourceCollected'), formatMoney(sourceAmounts.collected)],
    [t('detail.sourceRefunded'), formatMoney(sourceAmounts.refunded)],
    [t('detail.sourceHeld'), formatMoney(sourceAmounts.held)],
    [t('detail.amount'), <strong key="amount">{formatMoney(request.amount)}</strong>],
    [t('detail.reason'), request.reason],
    [t('detail.requestedBy'), request.requestedBy.name],
    [t('detail.requestedAt'), formatRefundTime(request.requestedAt)],
  ];
  if (decision) {
    rows.push([t('detail.decidedBy'), decision.by.name], [t('detail.basis'), decision.basis], [t('detail.decidedAt'), formatRefundTime(decision.at)]);
  }
  if (refund) {
    rows.push([t('detail.refundMethod'), t(`methods.${refund.method}`)], [t('detail.refundShift'), refund.shift.code]);
    if (refund.completedAt) rows.push([t('detail.refundTime'), formatRefundTime(refund.completedAt)]);
    if (refund.bankReference) rows.push([t('detail.bankReference'), refund.bankReference]);
  }
  if (request.status === 'COMPLETED') {
    rows.push(
      [t('detail.original'), formatMoney(request.payment.amount)],
      [t('detail.refunded'), formatMoney(request.amount)],
      [t('detail.net'), formatMoney(netAmount(request.payment.amount, request.amount))],
    );
  }
  return (
    <Stack gap="sm">
      <Group gap="sm">
        <Text fw={600}>{t('detail.title', { code: request.code })}</Text>
        <RefundStatusBadge request={request} />
      </Group>
      {status.noteKey && <Text size="sm" c="dimmed">{t(status.noteKey)}</Text>}
      <dl className={classes.facts}>
        {rows.map(([label, value]) => <div key={label} className={classes.factRow}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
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
