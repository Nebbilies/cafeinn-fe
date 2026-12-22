'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Loader, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useSingleFlightState } from '@/shared/hooks/use-single-flight';
import { parsePositiveId } from '@/shared/utils/url-id';
import { PortalPageHeader } from '@/features/portal';
import { apiErrorCode, rentalDataErrorCodes, rentalWriteErrorKey, roomBookingErrorKey, slotErrorCodes } from '../../api/room-bookings.queries';
import { isSelectionStillFree, useGridSelection } from '../../hooks/use-grid-selection';
import { useFormatDuration } from '../../hooks/use-format-duration';
import { useNow } from '../../hooks/use-now';
import { useCreateStaffBooking } from '../../hooks/use-room-booking-mutations';
import { useWalkInRoomRental } from '../../hooks/use-room-rental-mutations';
import { useRoomPage } from '../../hooks/use-room-page';
import { useRoomSlot } from '../../hooks/use-room-availability';
import { useRoomSchedule } from '../../hooks/use-room-schedule';
import { cellStatesOf, contactsOf } from '../../room-availability-view';
import {
  daySlots, estimateSelection, formatLocalDate, formatTimeRange, isDateInWindow, maxGuestCount, selectionRange, vietnamDate,
  type LocalDate,
} from '../../room-schedule';
import type { BusyInterval, RoomScheduleRoom } from '../../schemas/room-booking.schema';
import type { BookingContact } from '../booking-contact-form';
import type { BookingSlot } from '../booking-slot-summary';
import { RoomDateControls } from '../room-date-controls';
import { RoomGrid, RoomGridLegend, type GridBlock, type GridRoom } from '../room-grid';
import { RoomPageControls } from '../room-page-controls';
import { SelectionSummary } from '../selection-summary';
import { AssistedBookingDialog } from './assisted-booking-dialog';
import { liveRoomsEnabled } from '@/shared/config/env';
import { rentalActionToast, walkInEstimateMinutes, walkInSelectionButtons } from '../../rental-view';
import { BookingActionsDialog } from './booking-actions-dialog';
import { RoomRentalDialog } from './room-rental-dialog';
import { ShiftClosedAction, useResultGate } from './rental-dialog-parts';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { ContactsPanel } from './contacts-panel';
import classes from './staff.module.css';

export const roomBookingListPath = '/portal/study-room-bookings/list';
export const roomSchedulePath = '/portal/study-room-bookings';

/**
 * BH08 "Lịch phòng học": the day's grid with booking codes and rentals, contacts of the day's
 * held bookings, staff-assisted booking (BH09) and the held-booking actions (BH10).
 */
export function RoomSchedulePage() {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const formatDuration = useFormatDuration();
  const now = useNow();
  const [date, setDate] = useState<LocalDate>(() => vietnamDate(new Date()));
  const [guests, setGuests] = useState(1);
  const [dialog, setDialog] = useState<'booking' | 'walkIn' | null>(null);
  // Fixed when the walk-in dialog opens: the form is keyed by the slot start, and the clock ticks.
  const [walkInStart, setWalkInStart] = useState<string | null>(null);
  // Each opening of the walk-in dialog is its own session (it sets a new start).
  const walkInGate = useResultGate(dialog === 'walkIn' ? walkInStart : null);
  const [actionsFor, setActionsFor] = useState<number | null>(null);
  const params = useSearchParams();
  const router = useRouter();
  // `?rental=<id>` from the POS "Quay lại lượt thuê" (BL-058): BH10 opens on that rental.
  const [rentalFor, setRentalFor] = useState<number | null>(() => parsePositiveId(params.get('rental')));
  const [pageError, setPageError] = useState<string | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const grid = useGridSelection(`${date}:${guests}`);
  const [roomPage, setRoomPage] = useRoomPage(`${date}:${guests}`);
  const schedule = useRoomSchedule({ date, guestCount: guests, page: roomPage, pageSize: 50 });
  const { run: singleFlight, busy } = useSingleFlightState();
  const createBooking = useCreateStaffBooking();
  const walkIn = useWalkInRoomRental();
  const closeToast = useCallback(() => setToast(null), []);

  // The parameter is read once; dropping it keeps a reload from reopening BH10.
  useEffect(() => {
    if (params.has('rental')) router.replace(roomSchedulePath, { scroll: false });
  }, [params, router]);

  const data = schedule.data?.date === date ? schedule.data : undefined;
  const hours = data ?? null;
  const slots = hours ? daySlots(hours) : [];
  const selectedRoom = data?.items.find((room) => room.id === grid.selection.selection?.roomId);
  const range = grid.selection.selection && data ? selectionRange(grid.selection.selection, date, slots) : null;
  const stale = Boolean(range && data && !isSelectionStillFree(grid.selection, selectedRoom && cellStatesOf(selectedRoom.slots, now, { allowCurrentCell: true })));
  const inWindow = data ? isDateInWindow(date, data.bookingWindow) : false;
  // The current cell starts a walk-in in both modes; live staff bookings may start there too (B6, D25),
  // while the fixture keeps it for walk-ins.
  const { walkIn: walkInAllowed, onlyWalkIn: walkInOnly } = walkInSelectionButtons(liveRoomsEnabled, grid.selection.selection?.walkInOnly === true);
  const window = range && !stale && inWindow && !walkInOnly
    ? { startTime: range.startTime, endTime: range.endTime } : null;
  const quote = useRoomSlot({ audience: 'staff', date, guestCount: guests, roomId: selectedRoom?.id ?? 0, window });
  const estimate = window && !quote.isError ? quote.data?.room.estimate : undefined;
  const canBook = Boolean(estimate && !stale);
  const canWalkIn = Boolean(range && selectedRoom && !stale && walkInAllowed);

  const errorKey = grid.selection.error
    ? `roomBookings.selection.errors.${grid.selection.error}`
    : stale || (window && quote.data === null) ? 'roomBookings.selection.errors.RANGE_UNAVAILABLE'
      : range && data && !inWindow ? 'roomBookings.staff.outsideWindow'
        : window && quote.isError ? 'roomBookings.selection.priceError' : pageError;

  const slot: BookingSlot | null = dialog && range && selectedRoom
    ? { room: selectedRoom, date, ...range, estimate, ...(dialog === 'walkIn' && walkInStart ? { start: walkInStart, minutes: walkInEstimateMinutes(range.minutes, selectedRoom.minimumDurationMinutes) } : {}) }
    : null;

  const changeDate = (value: LocalDate) => { setDate(value); setPageError(null); };
  const changeGuests = (value: number) => { setGuests(value); setPageError(null); };

  const blockFor = (block: BusyInterval, index: number): GridBlock => {
    const time = formatTimeRange(block.startsAt, block.endsAt);
    if (block.status === 'HELD' && block.bookingId !== undefined) {
      const bookingId = block.bookingId;
      return {
        key: `booking-${bookingId}`,
        start: block.startsAt,
        end: block.endsAt,
        tone: 'held',
        label: block.bookingCode ?? '',
        description: t('roomBookings.staff.heldBlock', { code: block.bookingCode, name: block.contactName, time }),
        onClick: () => { createBooking.reset(); walkIn.reset(); setActionsFor(bookingId); },
      };
    }
    const status = block.status === 'IN_USE' ? t('roomBookings.legend.in-use') : t('roomBookings.legend.awaiting');
    const bookingCode = block.status === 'IN_USE' ? block.bookingCode : undefined;
    const label = bookingCode ?? status;
    const rentalId = block.rentalId;
    return {
      key: rentalId === undefined ? `${block.kind}-${index}-${block.startsAt}` : `rental-${rentalId}`,
      start: block.startsAt,
      end: block.endsAt,
      tone: block.status === 'IN_USE' ? 'in-use' : 'awaiting',
      label,
      secondaryLabel: bookingCode ? status : undefined,
      description: [bookingCode, status, block.contactName, time].filter(Boolean).join(', '),
      onClick: rentalId === undefined ? undefined : () => { createBooking.reset(); walkIn.reset(); setRentalFor(rentalId); },
    };
  };
  const gridRooms: GridRoom[] = (data?.items ?? []).map((room: RoomScheduleRoom) => ({ ...room, blocks: room.busyIntervals.map(blockFor) }));

  const submitBooking = (contact: BookingContact) => {
    if (!range || !selectedRoom) return;
    // A second click in the same tick is ignored until the request has finished.
    void singleFlight(() => createBooking.mutateAsync({ roomId: selectedRoom.id, date, startTime: range.startTime, endTime: range.endTime, ...contact }).then(
      (booking) => {
        setDialog(null);
        grid.clear();
        createBooking.reset();
        // B4: the price is advisory and locked at check-in.
        setToast({ id: Date.now(), text: t('roomBookings.bookedEstimateToast', { code: booking.bookingCode, amount: formatMoney(booking.estimate.amount) }) });
      },
      (error) => {
        const code = apiErrorCode(error);
        if (code && slotErrorCodes.has(code) && code !== 'ROOM_CAPACITY_EXCEEDED') {
          // The slot is gone: back to the refreshed grid with the reason.
          setDialog(null);
          grid.clear();
          setPageError(roomBookingErrorKey(error));
          createBooking.reset();
        }
        // Other errors (including BOOKING_CONFLICT, B9) keep the dialog open; the user retries by hand.
      },
    ));
  };

  const submitWalkIn = (contact: BookingContact) => {
    if (!range || !selectedRoom) return;
    void singleFlight(() => walkIn.mutateAsync(
      { roomId: selectedRoom.id, expectedCheckoutAt: range.end, contactName: contact.contactName, phone: contact.phone, guestCount: contact.guestCount },
    ).then(
      // A late answer for a walk-in dialog that is closed (or reopened) leaves the screen alone.
      walkInGate.guard((rental: RoomRental) => {
        setDialog(null);
        grid.clear();
        walkIn.reset();
        setRentalFor(rental.id);
        setToast({ id: Date.now(), tone: 'success', text: t('roomBookings.rental.walkIn.toast', { room: rental.room.code }) });
      }),
      walkInGate.guard((error: unknown) => {
        const code = apiErrorCode(error);
        if (code === 'INVALID_TIME_RANGE' || code === 'ROOM_UNAVAILABLE' || (code && rentalDataErrorCodes.has(code))) {
          // The room or the current cell is no longer free: back to the refreshed grid.
          setDialog(null);
          grid.clear();
          setPageError(roomBookingErrorKey(error));
          walkIn.reset();
        }
        // An unknown outcome (N12) keeps the dialog open while the grid refresh is requested.
      }),
    ));
  };

  return (
    <>
      <PortalPageHeader
        title={t('roomBookings.staff.scheduleTitle')}
        actions={(
          <>
            <Button component={Link} href={roomBookingListPath} variant="default" size="sm">{t('roomBookings.staff.listLink')}</Button>
            <Button variant="default" size="sm" disabled={!canWalkIn} onClick={() => { walkIn.reset(); setWalkInStart(new Date().toISOString()); setDialog('walkIn'); }}>
              {t('roomBookings.rental.walkIn.action')}
            </Button>
            <Button size="sm" leftSection={<CafeIcon name="plus" />} disabled={!canBook} onClick={() => { createBooking.reset(); setDialog('booking'); }}>
              {t('roomBookings.staff.assist')}
            </Button>
          </>
        )}
      />
      <div className={classes.workspace}>
        <Paper withBorder radius="md" className={classes.calendar}>
          <RoomDateControls
            date={date}
            range={null}
            guests={guests}
            maxGuests={data ? maxGuestCount(data.items) : Math.max(guests, 1)}
            size="staff"
            onDateChange={changeDate}
            onGuestsChange={changeGuests}
          />
          {schedule.isError && !data ? (
            <Stack className={classes.state} gap="sm" align="flex-start" role="alert">
              <Text size="sm">{t('roomBookings.grid.error')}</Text>
              <Button variant="default" size="sm" onClick={() => schedule.refetch()}>{t('roomBookings.grid.retry')}</Button>
            </Stack>
          ) : !data ? (
            <Stack className={classes.state} gap="sm" align="center"><Loader size="sm" aria-label={t('roomBookings.grid.loading')} /></Stack>
          ) : data.items.length === 0 ? (
            <Text size="sm" c="dimmed" className={classes.state}>{t('roomBookings.grid.noRooms', { count: guests })}</Text>
          ) : (
            <RoomGrid
              variant="staff"
              date={date}
              hours={data}
              rooms={gridRooms}
              now={now}
              selection={grid.selection}
              allowCurrentCell
              label={t('roomBookings.grid.label', { date: formatLocalDate(date) })}
              onCellSelect={(cell, cells) => {
                setPageError(null);
                grid.select(cell, { cells });
              }}
            />
          )}
          {data && <RoomPageControls pagination={data.pagination} onPageChange={setRoomPage} />}
          <RoomGridLegend variant="staff" />
          {data && <ContactsPanel contacts={contactsOf(data.items)} />}
        </Paper>
        <SelectionSummary
          selection={range && selectedRoom ? { ...range, room: selectedRoom } : null}
          amount={walkInOnly && range && selectedRoom ? estimateSelection(selectedRoom, range.minutes).amount : estimate?.amount}
          pricePending={Boolean(window && quote.isPending)}
          retryPrice={window && quote.isError && <Button variant="subtle" size="compact-sm" onClick={() => void quote.refetch()}>{t('roomBookings.grid.retry')}</Button>}
          note={walkInOnly ? t('roomBookings.rental.walkIn.onlyWalkIn') : range && selectedRoom && range.minutes < selectedRoom.minimumDurationMinutes
            ? t('roomBookings.selection.minimumCharge', { duration: formatDuration(selectedRoom.minimumDurationMinutes) }) : undefined}
          errorKey={errorKey}
          actions={<Button variant="default" size="sm" onClick={grid.clear}>{t('roomBookings.selection.clear')}</Button>}
        />
      </div>

      <AssistedBookingDialog
        slot={slot}
        guestCount={guests}
        walkIn={dialog === 'walkIn'}
        submitting={busy || (dialog === 'walkIn' ? walkIn.isPending : createBooking.isPending)}
        error={(() => {
          if (dialog === 'walkIn') return walkIn.error ? t(rentalWriteErrorKey(walkIn.error)) : null;
          return createBooking.error ? t(roomBookingErrorKey(createBooking.error)) : null;
        })()}
        errorAction={dialog === 'walkIn' && <ShiftClosedAction error={walkIn.error} />}
        onClose={() => setDialog(null)}
        onSubmit={dialog === 'walkIn' ? submitWalkIn : submitBooking}
      />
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
