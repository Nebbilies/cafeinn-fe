'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { releaseTable } from '../api/orders.api';
import { orderKeys, tableOrdersQueryOptions } from '../api/orders.queries';
import type { TableOrders } from '../schemas/order.schema';
import { tableOrderPath, type TableBoardFilters } from '../table-sales-navigation';

export type TableReleaseTarget = { tableId: number; visitId: number; code: string };

export function TableReleaseDialog({ target, boardFilters, onClose, onReleased }: {
  target: TableReleaseTarget;
  boardFilters?: TableBoardFilters;
  onClose: () => void;
  onReleased: (message: string) => void;
}) {
  const { t } = useTranslation('tables');
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const detailOptions = tableOrdersQueryOptions(target.tableId, session.data);
  const generation = detailOptions.queryKey[3];
  const mayRelease = generation !== null;
  const detail = useQuery(detailOptions);
  const sending = useRef(false);
  const mutation = useMutation({
    mutationFn: () => releaseTable(target.tableId, target.visitId),
    onSuccess: (result, submittedGeneration: string) => {
      const current = client.getQueryData(sessionQuery.queryKey);
      if (!current?.permissions.includes('sales.manage')) return;
      const sameSession = current.sessionGeneration === submittedGeneration;
      const released = result.status === 'RELEASED';
      if (!sameSession && !released) return;
      const queryKey = orderKeys.tableOrders(target.tableId, current.sessionGeneration);
      if (sameSession && released) {
        client.setQueryData<TableOrders>(queryKey, (previous) => {
          if (!previous || previous.table.visitId !== target.visitId) return previous;
          return { ...previous, table: { ...previous.table, occupancy: 'VACANT', visitId: null, latestPaidOrder: null }, blockers: [] };
        });
      }
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: orderKeys.contexts });
      if (!released) return;
      void client.invalidateQueries({ queryKey: orderKeys.open({ serviceType: 'DINE_IN', tableId: target.tableId }) });
      if (!sameSession) return;
      onReleased(t('sales.released', { code: target.code }));
      onClose();
    },
  });
  const result = mutation.variables === generation ? mutation.data : undefined;
  const stale = result?.status === 'STALE_VISIT' || (detail.data !== undefined && detail.data.table.visitId !== target.visitId);
  const blockers = !stale && detail.data ? detail.data.blockers : [];
  const latestBlockers = result?.status === 'BLOCKED' && (detail.isFetching || detail.isError) ? result.blockers : blockers;
  const confirm = () => {
    if (generation === null || !detail.data || stale || latestBlockers.length || sending.current) return;
    sending.current = true;
    mutation.mutate(generation, { onSettled: () => { sending.current = false; } });
  };

  return (
    <Modal opened centered onClose={onClose} title={t('sales.releaseTitle', { code: target.code })}
      closeOnEscape={!mutation.isPending} closeOnClickOutside={!mutation.isPending} closeButtonProps={{ 'aria-label': t('close'), disabled: mutation.isPending }}>
      <Stack>
        <Text>{t('sales.guestsLeft')}</Text>
        {!mayRelease && <Alert color="error" role="alert">{t('errors.FORBIDDEN')}</Alert>}
        {mayRelease && detail.isPending && <Text role="status">{t('loading')}</Text>}
        {stale && <Alert color="yellow" role="status">{t('sales.stale')}</Alert>}
        {(detail.isError || mutation.isError) && (
          <Alert color="error" role="alert">
            {t('errors.generic')}
            {detail.isError && <Button variant="subtle" size="compact-sm" onClick={() => detail.refetch()}>{t('retry')}</Button>}
          </Alert>
        )}
        {latestBlockers.length > 0 && (
          <Stack component="ul" m={0} ps="lg" gap={4} aria-live="polite">
            {latestBlockers.map((order) => (
              <Text component="li" key={order.id}>
                <Link href={tableOrderPath(target.tableId, order.id, boardFilters)}>{order.code}</Link>
                {' — '}{[
                  order.unpaid ? t('sales.paymentUnresolved') : '',
                  order.pendingUnits > 0 ? t('sales.pending', { count: order.pendingUnits }) : '',
                ].filter(Boolean).join(', ')}
              </Text>
            ))}
          </Stack>
        )}
        <Group justify="flex-end">
          <Button variant="default" data-autofocus disabled={mutation.isPending} onClick={onClose}>{t('cancel')}</Button>
          <Button disabled={!mayRelease || detail.isError || !detail.data || stale || latestBlockers.length > 0}
            loading={mutation.isPending} onClick={confirm}>{t('sales.release')}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
