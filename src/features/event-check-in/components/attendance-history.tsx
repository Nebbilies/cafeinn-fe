import { useSyncExternalStore } from 'react';
import { Badge, Button, Group, Modal, Stack, Table, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { useAttendance, useHistory, type Reception } from '../hooks/use-admissions';
import type { Attendance } from '../api/admissions.api';
import { admissionReference, admissionReferences, subscribeAdmissionReferences } from '../admission-references';
import { ReadState, ReceptionPagination, SearchForm, useReceptionList } from './reception-list';
import classes from './reception.module.css';

export function AttendanceHistory({ desk, open }: { desk: Reception; open: (id: number, reference?: string) => void }) {
  const { t, i18n } = useTranslation('admissions');
  const list = useReceptionList();
  const result = useHistory(desk, list.page, list.size, list.search);
  const saved = useSyncExternalStore(subscribeAdmissionReferences, () => admissionReferences(desk.programId), () => '');
  const reference = admissionReference.safeParse(list.search).data?.toLowerCase();
  if (result.isSuccess && result.isFetchedAfterMount && result.fetchStatus === 'idle') {
    const last = Math.max(1, result.data.pagination.totalPages);
    if (list.page > last) list.setPage(last);
  }
  const rows = result.data?.items.map(row => ({
    id: row.attendanceId,
    guest: <Stack gap={4}>
      <Text fw={600}>{row.contactName ?? row.bookingCode ?? t('direct')}</Text>
      {row.contactName && <Text size="sm" c="dimmed">{row.bookingCode ?? t('direct')}</Text>}
      {row.phone && <Group gap={6} c="dimmed"><CafeIcon name="phone" /><Text size="sm">{row.phone}</Text></Group>}
    </Stack>,
    time: <Group gap={6} c="dimmed" wrap="nowrap" align="flex-start">
      <CafeIcon name="clock" /><Text component="time" dateTime={row.createdAt} size="sm">{formatEventTime(row.createdAt, i18n.language)}</Text>
    </Group>,
    status: <Badge color="success" variant="light">{t('arrivedCount', { count: row.arrivedGuestCount })}</Badge>,
    action: <Button variant="light" leftSection={<CafeIcon name="eye" />}
      onClick={() => open(row.attendanceId, reference)}>{t(reference ? 'originalReceipt' : 'view')}</Button>,
  }));
  return <Stack>
    <SearchForm key={list.search} initialSearch={list.search} label={t('historySearch')} onSearch={list.find} />
    {saved && <Stack gap="xs">
      <Text fw={600} size="sm">{t('savedReferences')}</Text>
      <Group gap="xs">{saved.split(',').map(id => <Button key={id} className={classes.referenceButton}
        size="compact-sm" variant="light" onClick={() => list.find(id)}>{id}</Button>)}</Group>
    </Stack>}
    <ReadState query={result} />
    {result.isSuccess && <>
      {rows?.length ? <>
        <Table visibleFrom="md" aria-label={t('history')} verticalSpacing="sm" withRowBorders>
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col">{t('historyGuest')}</Table.Th>
              <Table.Th scope="col">{t('historyTime')}</Table.Th>
              <Table.Th scope="col">{t('historyStatus')}</Table.Th>
              <Table.Th scope="col" ta="end">{t('historyActions')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>{rows.map(row => <Table.Tr key={row.id}>
            <Table.Td>{row.guest}</Table.Td>
            <Table.Td>{row.time}</Table.Td>
            <Table.Td>{row.status}</Table.Td>
            <Table.Td ta="end">{row.action}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </Table>
        <Stack component="ul" hiddenFrom="md" className={classes.rows} gap={0}>{rows.map(row => <li key={row.id} className={classes.row}>
          <Stack gap={4}>{row.guest}{row.time}</Stack>
          <Group gap="sm">{row.status}{row.action}</Group>
        </li>)}</Stack>
      </> : <Stack align="flex-start" gap="xs">
        <Text>{t(reference ? 'receiptPending' : 'emptyHistory')}</Text>
        {reference && <Button variant="subtle" onClick={() => void result.refetch()}>{t('retry')}</Button>}
      </Stack>}
      <ReceptionPagination list={list} result={result.data} label={t('history')} />
    </>}
  </Stack>;
}

function SurchargeAmounts({ amount, collected, due }: { amount: number; collected: number; due: number }) {
  const { t } = useTranslation('admissions');
  const money = useFormatMoney();
  return <dl className={classes.facts + ' ' + classes.amounts}>
    <div><dt>{t('totalCharge')}</dt><dd><strong>{money(amount)}</strong></dd></div>
    <div><dt>{t('collected')}</dt><dd>{money(collected)}</dd></div>
    <div><dt>{t('due')}</dt><dd><strong>{money(due)}</strong></dd></div>
  </dl>;
}

export function AttendanceDialog({ desk, id, reference, close, onReconciled, append }: {
  desk: Reception; id: number; reference?: string; close: () => void; onReconciled: (reference: string) => void;
  append?: (row: Attendance) => void;
}) {
  const { t, i18n } = useTranslation('admissions');
  const money = useFormatMoney();
  const result = useAttendance(desk, id);
  const data = result.isSuccess ? result.data : undefined;
  const batches = data?.checkIns ?? [];
  const visibleBatches = reference ? batches.filter(batch => batch.operation?.operationId === reference) : batches;
  const complete = batches.length > 0 && batches.every(batch => batch.surcharge !== null);
  const totals = batches.reduce((sum, { surcharge }) => surcharge ? {
    amount: sum.amount + surcharge.amount, collected: sum.collected + surcharge.collectedAmount,
    remaining: sum.remaining + surcharge.remainingAmount,
  } : sum, { amount: 0, collected: 0, remaining: 0 });
  return <Modal opened onClose={close} title={t('attendance', { id })} size="lg" centered closeButtonProps={{ 'aria-label': t('close') }}>
    <ReadState query={result} />
    {data && <Stack gap="md">
      <Stack gap={4}>
        {data.contactName && <Text fw={600}>{data.contactName}</Text>}
        {data.bookingCode && <Text size="sm" c="dimmed">{data.bookingCode}</Text>}
        {data.phone && <Group gap={6} c="dimmed"><CafeIcon name="phone" /><Text size="sm">{data.phone}</Text></Group>}
        <Badge color="success" variant="light">{t('arrivedCount', { count: data.arrivedGuestCount })}</Badge>
      </Stack>
      {complete ? <SurchargeAmounts amount={totals.amount} collected={totals.collected} due={totals.remaining} />
        : <Text size="sm">{t('incomplete')}</Text>}
      {reference && !visibleBatches.length && <Text>{t('receiptPending')}</Text>}
      <div>{visibleBatches.map(batch => <Stack component="section" className={classes.batch} key={batch.id} gap="xs">
        <Group justify="space-between">
          <Title order={3} size="h5">{t('batchIdentifier', { id: batch.id })}</Title>
          <Group gap={6}><CafeIcon name="users" /><Text size="sm">{t('batchGuests', { count: batch.guestCount })}</Text></Group>
        </Group>
        <Group gap={6} c="dimmed"><CafeIcon name="clock" /><Text size="sm">{formatEventTime(batch.createdAt, i18n.language)}</Text></Group>
        <dl className={classes.facts}>
          {batch.metadata && <>
            <div><dt>{t('arrivalSource')}</dt><dd>{t('source.' + batch.metadata.source)}</dd></div>
            {batch.metadata.representativeName && <div><dt>{t('representativeName')}</dt><dd>{batch.metadata.representativeName}</dd></div>}
            {batch.metadata.employeeId && <div><dt>{t('employeeLabel')}</dt><dd>#{batch.metadata.employeeId}</dd></div>}
            {batch.metadata.diningTableId && <div><dt>{t('tableLabel')}</dt><dd>#{batch.metadata.diningTableId}</dd></div>}
          </>}
          {batch.surcharge && <div><dt>{t('unitPrice')}</dt><dd>{money(batch.surcharge.unitPrice)}</dd></div>}
          {batch.surcharge?.orderId && <div><dt>{t('orderLabel')}</dt><dd>#{batch.surcharge.orderId}</dd></div>}
        </dl>
        {!batch.metadata && <Text size="sm">{t('missingMetadata')}</Text>}
        {batch.surcharge ? <>
          <SurchargeAmounts amount={batch.surcharge.amount} collected={batch.surcharge.collectedAmount} due={batch.surcharge.remainingAmount} />
        </> : <Text>{t('missingSurcharge')}</Text>}
        {batch.operation && <details open={reference ? true : undefined}>
          <summary>{t('originalReceipt')}</summary>
          <Stack gap="xs" mt="xs">
            <Text size="sm" className={classes.reference}>{t('operationId', { id: batch.operation.operationId })}</Text>
            <Text size="sm" fw={600}>{t('receiptSeats')}</Text>
            <dl className={classes.facts}>
              <div><dt>{t('arrived')}</dt><dd>{batch.operation.receipt.arrived}</dd></div>
              <div><dt>{t('held')}</dt><dd>{batch.operation.receipt.held}</dd></div>
              <div><dt>{t('remaining')}</dt><dd>{batch.operation.receipt.remaining}</dd></div>
              <div><dt>{t('batchCharge')}</dt><dd>{money(batch.operation.receipt.amount)}</dd></div>
              {batch.operation.receipt.bookingCode && <>
                <div><dt>{t('bookingCode')}</dt><dd>{batch.operation.receipt.bookingCode}</dd></div>
                <div><dt>{t('bookingArrived')}</dt><dd>{batch.operation.receipt.bookingArrivedGuestCount}</dd></div>
                <div><dt>{t('bookingHeld')}</dt><dd>{batch.operation.receipt.bookingHeldGuestCount}</dd></div>
              </>}
            </dl>
          </Stack>
        </details>}
      </Stack>)}</div>
      {reference && visibleBatches.length > 0 && <Button onClick={() => { onReconciled(reference); close(); }}>{t('resolved')}</Button>}
      {!reference && !data.bookingCode && append && <Button className={classes.primaryAction} leftSection={<CafeIcon name="plus" />} onClick={() => append(data)}>{t('append')}</Button>}
    </Stack>}
  </Modal>;
}
