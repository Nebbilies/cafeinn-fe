import { Badge, Button, Card, Group, Modal, Stack, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { useAttendance, useHistory, type Reception } from '../hooks/use-admissions';
import type { Attendance } from '../api/admissions.api';
import { ReadState, ReceptionPagination, SearchForm, useReceptionList } from './reception-list';

export function AttendanceHistory({ desk, open }: { desk: Reception; open: (id: number) => void }) {
  const { t, i18n } = useTranslation('admissions');
  const list = useReceptionList();
  const result = useHistory(desk, list.page, list.size, list.search);
  if (result.isSuccess && result.isFetchedAfterMount && result.fetchStatus === 'idle') {
    const last = Math.max(1, result.data.pagination.totalPages);
    if (list.page > last) list.setPage(last);
  }
  return <Stack>
    <SearchForm label={t('historySearch')} onSearch={list.find} />
    <ReadState query={result} />
    {result.isSuccess && <>
      {!result.data.items.length && <Text>{t('emptyHistory')}</Text>}
      {result.data.items.map(row => <Card key={row.attendanceId} withBorder>
        <Group justify="space-between"><Stack gap={2}>
          <Text fw={600}>{row.contactName ?? t('attendance', { id: row.attendanceId })}</Text>
          <Text size="sm">{[row.bookingCode ?? t('direct'), row.phone, formatEventTime(row.createdAt, i18n.language)].filter(Boolean).join(' · ')}</Text>
        </Stack><Group><Badge>{t('arrivedCount', { count: row.arrivedGuestCount })}</Badge>
          <Button variant="light" onClick={() => open(row.attendanceId)}>{t('view')}</Button></Group></Group>
      </Card>)}
      <ReceptionPagination list={list} result={result.data} label={t('history')} />
    </>}
  </Stack>;
}

export function AttendanceDialog({ desk, id, close, append }: {
  desk: Reception; id: number; close: () => void; append?: (row: Attendance) => void;
}) {
  const { t, i18n } = useTranslation('admissions');
  const money = useFormatMoney();
  const result = useAttendance(desk, id);
  const data = result.isSuccess ? result.data : undefined;
  const batches = data?.checkIns ?? [];
  const complete = batches.length > 0 && batches.every(batch => batch.surcharge !== null);
  const totals = batches.reduce((sum, { surcharge }) => surcharge ? {
    amount: sum.amount + surcharge.amount, collected: sum.collected + surcharge.collectedAmount,
    remaining: sum.remaining + surcharge.remainingAmount,
  } : sum, { amount: 0, collected: 0, remaining: 0 });
  return <Modal opened onClose={close} title={t('attendance', { id })} size="lg" centered>
    <ReadState query={result} />
    {data && <Stack>
      <Text fw={600}>{[data.contactName, data.phone, data.bookingCode].filter(Boolean).join(' · ')}</Text>
      <Text>{t('arrivedCount', { count: data.arrivedGuestCount })}</Text>
      <Text fw={600}>{complete ? t('totals', { amount: money(totals.amount), paid: money(totals.collected), due: money(totals.remaining) }) : t('incomplete')}</Text>
      {batches.map(batch => <Card withBorder key={batch.id}><Stack gap="xs">
        <Title order={3} size="h5">{t('batch', { id: batch.id, count: batch.guestCount })}</Title>
        <Text size="sm">{formatEventTime(batch.createdAt, i18n.language)}</Text>
        {batch.metadata ? <Text>{[t('source.' + batch.metadata.source), batch.metadata.representativeName,
          batch.metadata.employeeId && t('employee', { id: batch.metadata.employeeId }),
          batch.metadata.diningTableId && t('tableId', { id: batch.metadata.diningTableId })].filter(Boolean).join(' · ')}</Text> : <Text>{t('missingMetadata')}</Text>}
        {batch.surcharge ? <>
          <Text>{t('price', { amount: money(batch.surcharge.unitPrice) })}</Text>
          <Text>{t('totals', { amount: money(batch.surcharge.amount), paid: money(batch.surcharge.collectedAmount), due: money(batch.surcharge.remainingAmount) })}</Text>
          {batch.surcharge.orderId && <Text>{t('orderId', { id: batch.surcharge.orderId })}</Text>}
        </> : <Text>{t('missingSurcharge')}</Text>}
      </Stack></Card>)}
      {!data.bookingCode && append && <Button onClick={() => append(data)}>{t('append')}</Button>}
    </Stack>}
  </Modal>;
}
