'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Anchor, Button, Paper, Table, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { PortalPageHeader } from '@/features/portal';
import { liveOrdersEnabled } from '@/shared/config/env';
import { parsePositiveId } from '@/shared/utils/url-id';
import { tableOrdersQueryOptions } from '../api/orders.queries';
import { vietnamClock } from '../order-time';
import { tableAvailable, tableBoardFilters, tableBoardPath, tableOrderPath, withTableBoardFilters } from '../table-sales-navigation';
import { OrderDetailDialog } from './order-detail-dialog';
import classes from './table-sales.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

export function TableOrdersPage({ tableId }: { tableId: number }) {
  const { t } = useTranslation('tables');
  const { t: paymentText } = useTranslation('payments');
  const params = useSearchParams();
  const router = useRouter();
  const filters = tableBoardFilters(params);
  const selection = params.get('order');
  const orderId = parsePositiveId(selection);
  const session = useQuery(sessionQuery);
  const query = useQuery(tableOrdersQueryOptions(liveOrdersEnabled ? null : tableId, session.data));
  const data = query.data;
  const selected = data?.orders.find((order) => order.id === orderId);
  // The table's order history has no live endpoint yet: the board is the way back while live.
  const boardHref = tableBoardPath(filters);
  useEffect(() => {
    if (liveOrdersEnabled) router.replace(boardHref);
  }, [boardHref, router]);
  if (liveOrdersEnabled) return null;

  return (
    <>
      <PortalPageHeader title={data ? t('sales.tableOrders', { code: data.table.code }) : t('sales.orders')} actions={
        <>
          <Button component={Link} href={tableBoardPath(filters)} variant="default" size="sm">{t('sales.board')}</Button>
          {data && tableAvailable(data.table) && (
            <Button component={Link} href={withTableBoardFilters(`/portal/sales?table=${tableId}`, filters)} size="sm">
              {t(data.table.openOrder ? 'sales.resume' : data.table.latestPaidOrder ? 'sales.addMore' : 'sales.start')}
            </Button>
          )}
        </>
      } />
      <div className={classes.workspace}>
        <Paper withBorder className={classes.browser}>
          {query.isPending && <Text role="status">{t('loading')}</Text>}
          {query.isError && <Alert color="error" role="alert">{t('errors.generic')} <Button size="compact-sm" variant="subtle" onClick={() => query.refetch()}>{t('retry')}</Button></Alert>}
          {data && (
            <>
              {selection !== null && !selected && <Alert color="yellow" role="alert">{t('sales.missingOrder')}</Alert>}
              <Table.ScrollContainer minWidth={650} type="native" className={tableStyles.scroll}>
                <Table stickyHeader className={`${tableStyles.list} ${classes.table}`} aria-label={t('sales.tableOrders', { code: data.table.code })}>
                  <Table.Thead><Table.Tr>
                    {[t('sales.order'), t('sales.created'), t('sales.payment'), t('sales.preparation'), t('occupancy')].map((heading) => <Table.Th key={heading}>{heading}</Table.Th>)}
                  </Table.Tr></Table.Thead>
                  <Table.Tbody>
                    {data.orders.map((order) => (
                      <Table.Tr key={order.id}>
                        <Table.Td><Anchor component={Link} href={tableOrderPath(tableId, order.id, filters)}>{order.code}</Anchor></Table.Td>
                        <Table.Td>{vietnamClock(order.createdAt, true)}</Table.Td>
                        <Table.Td>{paymentText('state.' + order.paymentState)}</Table.Td>
                        <Table.Td>{t(order.pendingUnits > 0 ? 'sales.pending' : 'sales.prepared', { count: order.pendingUnits })}</Table.Td>
                        <Table.Td>{t(order.visitId !== null && order.visitId === data.table.visitId ? 'sales.currentVisit' : 'sales.history')}</Table.Td>
                      </Table.Tr>
                    ))}
                    {data.orders.length === 0 && <Table.Tr><Table.Td colSpan={5} className={classes.empty}>{t('empty')}</Table.Td></Table.Tr>}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </>
          )}
        </Paper>
      </div>
      <OrderDetailDialog orderId={selected?.id ?? null} from="table-orders" boardFilters={filters}
        onClose={() => router.replace(tableOrderPath(tableId, undefined, filters))} guard={{ draftLines: 0, confirming: false }} />
    </>
  );
}
