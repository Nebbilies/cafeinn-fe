'use client';

import { Anchor, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatRefundTime, sourceView } from '../refund-view';
import type { RefundRequest } from '../schemas/refund.schema';
import { RefundStatusBadge } from './refund-status-badge';
import classes from './refunds.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

/** AD05 and the sales list: one row per request; the code opens its detail. */
export function RefundRequestTable({ items, onOpen }: { items: RefundRequest[]; onOpen: (id: number) => void }) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  return (
    <Table.ScrollContainer minWidth={820} type="native">
      <Table verticalSpacing="sm" className={tableStyles.table}>
        <Table.Thead>
          <Table.Tr>
            {(['code', 'order', 'source', 'amount', 'requestedBy', 'requestedAt', 'status'] as const).map((column) => (
              <Table.Th key={column} className={column === 'amount' ? classes.money : undefined}>{t(`list.columns.${column}`)}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((request) => (
            <Table.Tr key={request.id}>
              <Table.Td>
                <Anchor component="button" type="button" fw={600} aria-label={t('list.open', { code: request.code })} onClick={() => onOpen(request.id)}>{request.code}</Anchor>
              </Table.Td>
              <Table.Td>{request.order?.code ?? <Text span size="sm" c="dimmed">{t('list.noOrder')}</Text>}</Table.Td>
              <Table.Td><SourceCell source={request.source} /></Table.Td>
              <Table.Td className={classes.money}>{formatMoney(request.amount)}</Table.Td>
              <Table.Td>{request.requestedBy.name}</Table.Td>
              <Table.Td>{formatRefundTime(request.requestedAt)}</Table.Td>
              <Table.Td><RefundStatusBadge request={request} /></Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

function SourceCell({ source }: { source: RefundRequest['source'] }) {
  const { t } = useTranslation('refunds');
  const { key, detail } = sourceView(source);
  return <>{key === null ? detail : t(key)}{key !== null && detail && <Text size="xs" c="dimmed">{detail}</Text>}</>;
}
