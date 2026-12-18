import { Alert, Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { listPageSizes, ListPagination, summarizeListPage } from '@/shared/ui/list-pagination';
import { ambiguousWrite, refreshBookings } from '../api/booking-queries';
import type { BookingPage, Receipt, StaffBooking } from '../schemas/booking.schema';
import { BookingSummary } from './booking-summary';

type Props = {
  scope: QueryKey; staff?: boolean;
  bookingAction?: (booking: StaffBooking) => ReactNode;
  list: (page: number, pageSize: number, signal: AbortSignal) => Promise<BookingPage>;
  cancel: (code: string, reason: string) => Promise<Receipt['booking']>;
  resend: (code: string) => Promise<Pick<Receipt, 'deliveryStatus'>>;
};
type Action = { kind: 'cancel' | 'resend'; code: string };
export function BookingResults({ scope, staff, list, cancel, resend, bookingAction }: Props) {
  const { t } = useTranslation('bookings');
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const result = useQuery({ queryKey: [...scope, page, pageSize], queryFn: ({ signal }) => list(page, pageSize, signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: true,
    refetchInterval: ({ state }) => {
      const now = Date.now();
      const deadlines = (state.data?.items ?? []).map(row => Date.parse(row.holdUntil) - now).filter(delay => delay > 0);
      return Math.min(30_000, ...deadlines.map(delay => delay + 1));
    } });
  const data = result.data;
  if (data && result.isSuccess && result.isFetchedAfterMount && result.fetchStatus === 'idle' &&
      page > Math.max(1, data.pagination.totalPages)) setPage(Math.max(1, data.pagination.totalPages));
  const mutate = useMutation({
    retry: false, gcTime: 0, networkMode: 'always',
    mutationFn: async (target: Action) => {
      if (target.kind === 'resend') return 'delivery.' + (await resend(target.code)).deliveryStatus;
      await cancel(target.code, reason.trim());
      return 'cancelled';
    },
  });
  function confirm() {
    if (!action || mutate.isPending) return;
    mutate.mutate(action, {
      onSuccess: key => { setMessage(key); setAction(null); refreshBookings(client); },
      onError: error => {
        const code = error instanceof ApiError ? error.code : 'generic';
        setMessage(ambiguousWrite(error) ? 'actionUnknown' : 'errors.' + code);
        setAction(null);
        refreshBookings(client);
      },
    });
  }
  function select(kind: Action['kind'], code: string) {
    setReason(''); setMessage(''); setAction({ kind, code });
  }
  return <Stack>
    {message && <Alert role="status">{t([message, 'errors.generic'])}</Alert>}
    {result.isPending && <Text role="status">{t('loading')}</Text>}
    {result.isError && <Alert color="error" role="alert">
      {t(result.error instanceof ApiError ? ['errors.' + result.error.code, 'readError'] : 'readError')}
      <Button variant="subtle" onClick={() => void result.refetch()}>{t('retry')}</Button></Alert>}
    {data && !result.isError && <>
      {!data.items.length && <Text>{t('empty')}</Text>}
      {data.items.map(row => <Stack key={row.bookingCode} gap="xs">
        <BookingSummary booking={row} deliveryStatus={row.deliveryStatus} />
        <Group>
          {staff && 'bookingId' in row && bookingAction?.(row)}
          {row.canCancel && <Button variant="light" color="error" onClick={() => select('cancel', row.bookingCode)}>{t('cancel')}</Button>}
          {['HELD', 'PARTIALLY_ARRIVED'].includes(row.status) && row.deliveryStatus !== 'NO_EMAIL' &&
            <Button variant="light" onClick={() => select('resend', row.bookingCode)}>{t('resend')}</Button>}
        </Group>
      </Stack>)}
      <ListPagination label={t('lookup')} summary={summarizeListPage(data.pagination, data.items.length)} pageSize={pageSize}
        pageSizes={listPageSizes} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
    </>}
    <Modal opened={!!action} centered title={t(action?.kind ?? 'cancel')} onClose={() => { if (!mutate.isPending) setAction(null); }}>
      {action && <Stack><Text>{action.code}</Text>
        {action.kind === 'resend' && <Text>{t('resendNote')}</Text>}
        {staff && action.kind === 'cancel' && <Textarea required maxLength={255} label={t('reason')} value={reason}
          onChange={event => setReason(event.currentTarget.value)} />}
        <Button loading={mutate.isPending} disabled={staff && action.kind === 'cancel' && !reason.trim()} onClick={confirm}>{t('confirm')}</Button>
      </Stack>}
    </Modal>
  </Stack>;
}
