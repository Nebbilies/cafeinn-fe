'use client';

import { useCallback, useState } from 'react';
import { useDebouncedValue } from '@mantine/hooks';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Menu, Paper, Select, Table, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { ListPagination, summarizeListPage } from '@/shared/ui/list-pagination';
import tableStyles from '@/shared/ui/data-table.module.css';
import { PortalPageHeader } from '@/features/portal';
import { roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useNow } from '../../hooks/use-now';
import { useRoomBookingList } from '../../hooks/use-room-booking-list';
import { useRoomSchedule } from '../../hooks/use-room-schedule';
import { emptyRoomBookingCriteria } from '../../room-booking-list';
import { formatLocalDate, formatTimeRange, vietnamDate } from '../../room-schedule';
import { roomBookingStatuses, type RoomBooking } from '../../schemas/room-booking.schema';
import { roomBookingPageSizes, roomBookingSorts, type RoomBookingListCriteria } from '../../types/room-booking.types';
import { shortRoomName } from '../room-grid';
import { BookingStatusBadge } from '../booking-status-badge';
import { BookingActionsDialog } from './booking-actions-dialog';
import { bookingStatusKey, rentalActionToast } from '../../rental-view';
import { BookingDetailDialog } from './booking-detail-dialog';
import { RoomRentalDialog } from './room-rental-dialog';
import { roomSchedulePath } from './room-schedule-page';
import classes from './staff.module.css';

const allValue = 'all';

/** BH08Bookings "Danh sách lượt đặt": server-side search, filters, sort and pagination. */
export function RoomBookingsListPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const now = useNow(60_000);
  const [criteria, setCriteria] = useState<RoomBookingListCriteria>(emptyRoomBookingCriteria);
  // B14: the request carries the trimmed text (≤ 100 characters) once typing pauses; the input shows what was typed.
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search, 300);
  const request: RoomBookingListCriteria = { ...criteria, search: debouncedSearch.trim() };
  const [detail, setDetail] = useState<RoomBooking | null>(null);
  const [actionsFor, setActionsFor] = useState<number | null>(null);
  const [rentalFor, setRentalFor] = useState<number | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const list = useRoomBookingList(request);
  // Room filter options come from the schedule endpoint until a room list endpoint is agreed.
  const rooms = useRoomSchedule({ date: vietnamDate(now), guestCount: 1, page: 1, pageSize: 50 }).data?.items ?? [];
  const update = (change: Partial<RoomBookingListCriteria>) => setCriteria((current) => ({ ...current, page: 1, ...change }));
  const changeSearch = (value: string) => { setSearch(value); setCriteria((current) => ({ ...current, page: 1 })); };

  const page = list.data?.pagination;
  const items = list.data?.items ?? [];
  const summary = page ? summarizeListPage(page, items.length) : { page: 1, pageCount: 1, total: 0, start: 0, end: 0 };
  // A page past the end (rows were removed meanwhile) returns the last page instead of an empty one.
  if (page && page.totalPages > 0 && criteria.page > page.totalPages) setCriteria((current) => ({ ...current, page: page.totalPages }));

  const openBooking = (booking: RoomBooking) => {
    if (booking.status === 'HELD') setActionsFor(booking.id);
    else if (booking.status === 'CHECKED_IN' && booking.rental) setRentalFor(booking.rental.id); // BH10 for the rental
    else setDetail(booking);
  };

  return (
    <>
      <PortalPageHeader
        title={t('roomBookings.list.title')}
        actions={(
          <>
            <Button component={Link} href={roomSchedulePath} variant="default" size="sm">{t('roomBookings.list.scheduleLink')}</Button>
            <Button component={Link} href={roomSchedulePath} size="sm" leftSection={<CafeIcon name="plus" />}>{t('roomBookings.staff.assist')}</Button>
          </>
        )}
      />
      <div className={classes.workspace}>
        <Paper withBorder radius="md" className={classes.browser}>
          <div className={classes.toolbar}>
            <Menu position="bottom-start" withinPortal>
              <Menu.Target>
                <Button variant="default" size="sm" rightSection={<CafeIcon name="chevron-down" />}>{t('roomBookings.list.sort')}</Button>
              </Menu.Target>
              <Menu.Dropdown>
                {roomBookingSorts.map((option) => (
                  <Menu.Item key={option} onClick={() => update({ sort: option })} aria-current={option === criteria.sort || undefined} fw={option === criteria.sort ? 600 : undefined}>
                    {t(`roomBookings.list.sortOptions.${option}`)}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
            <div className={classes.toolbarSpacer} />
            <Select
              className={classes.select}
              size="sm"
              aria-label={t('roomBookings.fields.status')}
              allowDeselect={false}
              value={criteria.status ?? allValue}
              data={[{ value: allValue, label: t('roomBookings.list.allStatuses') }, ...roomBookingStatuses.map((value) => ({ value, label: t(`roomBookings.status.${value}`) }))]}
              onChange={(value) => update({ status: roomBookingStatuses.find((status) => status === value) ?? null })}
            />
            <Select
              className={classes.select}
              size="sm"
              aria-label={t('roomBookings.fields.room')}
              allowDeselect={false}
              value={criteria.roomId === null ? allValue : String(criteria.roomId)}
              data={[{ value: allValue, label: t('roomBookings.list.allRooms') }, ...rooms.map((room) => ({ value: String(room.id), label: `${room.code} · ${shortRoomName(room.name)}` }))]}
              onChange={(value) => update({ roomId: !value || value === allValue ? null : Number(value) })}
            />
            <TextInput
              className={classes.search}
              size="sm"
              type="search"
              value={search}
              maxLength={100}
              placeholder={t('roomBookings.list.search')}
              aria-label={t('roomBookings.list.search')}
              onChange={(event) => changeSearch(event.currentTarget.value)}
            />
          </div>

          <Table.ScrollContainer minWidth={900} type="native" className={tableStyles.scroll}>
            <Table stickyHeader className={`${tableStyles.list} ${classes.table}`} aria-busy={list.isFetching}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th className={classes.colCode}>{t('roomBookings.list.columns.code')}</Table.Th>
                  <Table.Th className={classes.colRoom}>{t('roomBookings.list.columns.room')}</Table.Th>
                  <Table.Th className={classes.colTime}>{t('roomBookings.list.columns.time')}</Table.Th>
                  <Table.Th>{t('roomBookings.list.columns.contact')}</Table.Th>
                  <Table.Th className={classes.colGuests}>{t('roomBookings.list.columns.guests')}</Table.Th>
                  <Table.Th className={classes.colStatus}>{t('roomBookings.list.columns.status')}</Table.Th>
                  <Table.Th className={classes.colActions}>{t('roomBookings.list.columns.actions')}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {list.isError && !list.data ? (
                  <Table.Tr>
                    <Table.Td colSpan={7} className={classes.empty} role="alert">
                      <Text size="sm" mb="sm">{t(roomBookingErrorKey(list.error))}</Text>
                      <Button variant="default" size="sm" onClick={() => list.refetch()}>{t('roomBookings.grid.retry')}</Button>
                    </Table.Td>
                  </Table.Tr>
                ) : !list.data ? (
                  <Table.Tr><Table.Td colSpan={7} className={classes.empty}>{t('roomBookings.loading')}</Table.Td></Table.Tr>
                ) : items.length === 0 ? (
                  <Table.Tr><Table.Td colSpan={7} className={classes.empty}>{t('roomBookings.list.empty')}</Table.Td></Table.Tr>
                ) : items.map((booking) => (
                  <Table.Tr key={booking.id}>
                    <Table.Td className={classes.colCode}>{booking.bookingCode}</Table.Td>
                    <Table.Td className={classes.colRoom}><div className={classes.cellText}>{shortRoomName(booking.roomName)}</div><span className={classes.secondary}>{booking.roomCode}</span></Table.Td>
                    <Table.Td className={classes.colTime}>
                      {formatLocalDate(vietnamDate(new Date(booking.expectedCheckinAt)))}
                      <span className={classes.secondary}>{formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)}</span>
                    </Table.Td>
                    <Table.Td>
                      <div className={classes.cellText} title={booking.contactName}>{booking.contactName}</div>
                      <span className={classes.secondary}>{booking.phone}</span>
                    </Table.Td>
                    <Table.Td className={classes.colGuests}>{booking.guestCount}</Table.Td>
                    <Table.Td className={classes.colStatus}><BookingStatusBadge status={booking.status} label={t(bookingStatusKey(booking))} /></Table.Td>
                    <Table.Td className={classes.colActions}>
                      <Button variant="default" size="sm" px={8} leftSection={<CafeIcon name="eye" />} onClick={() => openBooking(booking)} aria-label={t('roomBookings.list.detailFor', { code: booking.bookingCode })}>
                        {t('roomBookings.list.detail')}
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <ListPagination
            summary={summary}
            pageSize={criteria.pageSize}
            pageSizes={roomBookingPageSizes}
            label={t('roomBookings.list.paginationLabel')}
            onPageChange={(value) => setCriteria((current) => ({ ...current, page: value }))}
            onPageSizeChange={(value) => update({ pageSize: value })}
          />
        </Paper>
      </div>

      <BookingDetailDialog booking={detail} onClose={() => setDetail(null)} />
      <BookingActionsDialog
        bookingId={actionsFor}
        onClose={() => setActionsFor(null)}
        onDone={(action, booking) => {
          setActionsFor(null);
          setToast({ id: Date.now(), text: t(action === 'cancelled' ? 'roomBookings.cancelledToast' : 'roomBookings.noShowToast', { code: booking.bookingCode }) });
        }}
        onCheckedIn={(rental) => {
          setActionsFor(null);
          setRentalFor(rental.id);
          setToast({ id: Date.now(), tone: 'success', text: t('roomBookings.rental.checkIn.toast', { room: rental.room.code }) });
        }}
      />
      <RoomRentalDialog
        rentalId={rentalFor}
        onClose={() => setRentalFor(null)}
        onStartAction={closeToast}
        onViewSchedule={() => router.push(roomSchedulePath)}
        onDone={(action, rental) => {
          const toast = rentalActionToast(action, rental);
          setRentalFor(rental.id);
          setToast({ id: Date.now(), tone: 'success', text: t(toast.key, toast.values) });
        }}
      />
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
