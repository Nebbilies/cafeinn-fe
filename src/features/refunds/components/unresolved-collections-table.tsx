'use client';

import Link from 'next/link';
import { Button, Table, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { paymentPath } from '@/features/payments';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { collectionAmount } from '../refund-view';
import type { UnresolvedCollection } from '../schemas/refund.schema';
import { CollectionRefundAction } from './request-refund-button';
import classes from './refunds.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

/** *Cần đối soát* (F20, Behavior "Executing" 7): collections with or without an order; a full refund or BH05. */
export function UnresolvedCollectionsTable({ items }: { items: UnresolvedCollection[] }) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  return (
    <Table.ScrollContainer minWidth={760} type="native">
      <Table verticalSpacing="sm" className={tableStyles.table}>
        <Table.Thead>
          <Table.Tr>
            {(['payment', 'order', 'reason', 'amount', 'action'] as const).map((column) => (
              <Table.Th key={column} className={column === 'amount' ? classes.money : undefined}>{t(`unresolved.columns.${column}`)}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map(({ payment, order, reason, refundable }) => (
            <Table.Tr key={payment.id}>
              <Table.Td fw={600}>{payment.code}</Table.Td>
              <Table.Td>{order?.code ?? <Text span size="sm" c="dimmed">{t('list.noOrder')}</Text>}</Table.Td>
              <Table.Td>{t(`collectionReasons.${reason}`)}</Table.Td>
              <Table.Td className={classes.money}>{formatMoney(collectionAmount(payment))}</Table.Td>
              <Table.Td>
                {refundable || payment.refundRequest
                  ? <CollectionRefundAction payment={payment} orderId={order?.id ?? null} />
                  : order && <Button component={Link} href={paymentPath(order.id)} variant="default" size="xs">{t('unresolved.toPayment')}</Button>}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
