import { Alert, Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { listPageSizes, ListPagination, summarizeListPage } from '@/shared/ui/list-pagination';
import { ambiguousWrite, refreshBookings } from '../api/booking-queries';
import type { BookingPage, Receipt, StaffBooking } from '../schemas/booking.schema';
import { finishAttempt, isResending, subscribeAttempts, withResendAttempt } from '../api/pending-attempt';
import { usePendingAttempt } from '../hooks/use-pending-attempt';
import { BookingSummary } from './booking-summary';
import classes from './event-bookings.module.css';

type Props = {
  scope: QueryKey; staffId?: number;
  bookingAction?: (booking: StaffBooking) => ReactNode;
  list: (page: number, pageSize: number, signal: AbortSignal) => Promise<BookingPage>;
  cancel: (code: string, reason: string) => Promise<Receipt['booking']>;
  resend: (code: string) => Promise<{ deliveryStatus: NonNullable<Receipt['deliveryStatus']> }>;
};
type Resend = { kind: 'resend'; code: string; key: string; previous: string | null; attemptId: string };
type Action = { kind: 'cancel'; code: string } | Resend;

function BookingRow({ row, staffId, select, bookingAction }: {
  row: BookingPage['items'][number]; staffId?: number; select: (action: Action) => void;
  bookingAction?: Props['bookingAction'];
}) {
  const { t } = useTranslation('bookings');
  const code = row.bookingCode;
  const key = `cafeinn.booking.resend.${staffId ?? 'guest'}.${code}`;
  const previous = usePendingAttempt(key);
  const sending = useSyncExternalStore(subscribeAttempts, () => isResending(key), () => false);
  const eligible = ['HELD', 'PARTIALLY_ARRIVED'].includes(row.status) && row.deliveryStatus !== 'NO_EMAIL';
  const arrivalAction = staffId && 'bookingId' in row ? bookingAction?.(row) : null;
  return <BookingSummary booking={row} deliveryStatus={row.deliveryStatus} showDelivery={!previous}>
    {previous && !sending && <Alert role="status" color="warning" icon={<CafeIcon name="info" />}>{t('resendUnknown')}</Alert>}
    {(arrivalAction || row.canCancel || eligible) && <Group gap="xs">
      {arrivalAction}
      {row.canCancel && <Button variant="subtle" color="error" onClick={() => select({ kind: 'cancel', code })}>{t('cancel')}</Button>}
      {eligible && <Button variant="light" loading={sending} onClick={() => select({ kind: 'resend', code, key, previous, attemptId: crypto.randomUUID() })}>
        {t(previous && !sending ? 'separateResend' : 'resend')}</Button>}
    </Group>}
  </BookingSummary>;
}
export function BookingResults({ scope, staffId, list, cancel, resend, bookingAction }: Props) {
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
  const pagination = data && summarizeListPage(data.pagination, data.items.length);
  if (data && result.isSuccess && result.isFetchedAfterMount && result.fetchStatus === 'idle' &&
      page > Math.max(1, data.pagination.totalPages)) setPage(Math.max(1, data.pagination.totalPages));
  const mutate = useMutation({
    retry: false, gcTime: 0, networkMode: 'always',
    mutationFn: async (target: Action) => {
      if (target.kind === 'resend') {
        const { key, attemptId, previous } = target;
        return withResendAttempt(key, attemptId, previous, async () => {
          try {
            const receipt = await resend(target.code);
            if (receipt.deliveryStatus !== 'UNCERTAIN') {
              finishAttempt(key, attemptId, receipt.deliveryStatus === 'FAILED' ? previous : null);
            }
            return 'delivery.' + receipt.deliveryStatus;
          } catch (error) {
            if (!ambiguousWrite(error)) finishAttempt(key, attemptId, previous);
            throw error;
          }
        });
      }
      await cancel(target.code, reason.trim());
      return 'cancelled';
    },
    onSettled: () => refreshBookings(client),
  });
  function confirm() {
    if (!action || mutate.isPending) return;
    mutate.mutate(action, {
      onSuccess: key => {
        setMessage(key); setAction(null);
      },
      onError: (error, target) => {
        const code = error instanceof ApiError ? error.code : 'generic';
        if (ambiguousWrite(error)) setMessage(target.kind === 'resend' ? 'resendUnknown' : 'actionUnknown');
        else setMessage('errors.' + code);
        setAction(null);
      },
    });
  }
  function select(target: Action) {
    setReason(''); setMessage(''); setAction(target);
  }
  return <Stack>
    {message && (message !== 'resendUnknown' || result.isError || !data?.items.some(row => row.bookingCode === mutate.variables?.code)) &&
      <Alert role="status">{t([message, 'errors.generic'])}</Alert>}
    {result.isPending && <Text role="status">{t('loading')}</Text>}
    {result.isError && <Alert color="error" role="alert">
      {t(result.error instanceof ApiError ? ['errors.' + result.error.code, 'readError'] : 'readError')}
      <Button variant="subtle" onClick={() => void result.refetch()}>{t('retry')}</Button></Alert>}
    {data && !result.isError && <>
      {!data.items.length && <Text>{t('empty')}</Text>}
      {data.items.map(row => <BookingRow key={row.bookingCode} row={row} staffId={staffId} select={select} bookingAction={bookingAction} />)}
      {pagination && pagination.total > listPageSizes[0] && <ListPagination label={t('lookup')} summary={pagination} pageSize={pageSize}
        pageSizes={listPageSizes} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />}
      {pagination && pagination.total > 0 && pagination.total <= listPageSizes[0] &&
        <Text size="sm" c="dimmed" aria-live="polite">{t('common:shared.pagination.summary', pagination)}</Text>}
    </>}
    <Modal opened={!!action} centered title={t(action?.kind === 'resend' ? 'resend' : 'cancel')}
      closeButtonProps={{ 'aria-label': t('common:auth.closeDialog'), disabled: mutate.isPending }}
      onClose={() => { if (!mutate.isPending) setAction(null); }}>
      {action && <Stack><Text fw={600} className={classes.bookingCode}>{action.code}</Text>
        {action.kind === 'resend' && <Text>{t(action.previous ? 'separateResendNote' : 'resendNote')}</Text>}
        {!!staffId && action.kind === 'cancel' && <Textarea required maxLength={255} label={t('reason')} value={reason}
          onChange={event => setReason(event.currentTarget.value)} />}
        <Button className={classes.primaryAction} color={action.kind === 'cancel' ? 'error' : undefined}
          loading={mutate.isPending} disabled={!!staffId && action.kind === 'cancel' && !reason.trim()} onClick={confirm}>{t('confirm')}</Button>
      </Stack>}
    </Modal>
  </Stack>;
}
