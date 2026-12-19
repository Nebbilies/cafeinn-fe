'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Loader, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { apiErrorKey } from '../../api/room-bookings.queries';
import { useFormatDuration } from '../../hooks/use-format-duration';
import { useGridSelection } from '../../hooks/use-grid-selection';
import { useNow } from '../../hooks/use-now';
import { useRoomAvailability, useRoomSlot } from '../../hooks/use-room-availability';
import { useRoomPage } from '../../hooks/use-room-page';
import {
  daySlots, formatLocalDate, isDateInWindow, isLocalDate, isRequestableWindow, maxGuestCount, selectionRange, vietnamDate,
  type LocalDate,
} from '../../room-schedule';
import { RoomDateControls } from '../room-date-controls';
import { RoomGrid, RoomGridLegend, type GridRoom } from '../room-grid';
import { RoomPageControls } from '../room-page-controls';
import { SelectionSummary } from '../selection-summary';
import classes from '../room-booking.module.css';

export const guestRoomsPath = '/rooms';
export const guestLookupPath = '/bookings';

export function parseGuests(value: string | null): number {
  const guests = Number(value);
  return Number.isInteger(guests) && guests >= 1 ? guests : 1;
}

export function roomsHref(date: LocalDate, guests: number, error?: string) {
  const query = new URLSearchParams({ date, guests: String(guests) });
  if (error) query.set('error', error);
  return `${guestRoomsPath}?${query}`;
}

/** KH07 "Đặt phòng": date and guest controls, availability grid and selection summary. State lives in the URL. */
export function GuestRoomsPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  const formatDuration = useFormatDuration();
  const now = useNow();
  const today = vietnamDate(now);
  const dateParam = params.get('date');
  const date = isLocalDate(dateParam) ? dateParam : today;
  const guests = parseGuests(params.get('guests'));
  const returnedError = params.get('error');
  const grid = useGridSelection(`${date}:${guests}`);
  const [roomPage, setRoomPage] = useRoomPage(`${date}:${guests}`);
  // V2: both calendars ask for the largest page the backend allows and page through the rest.
  const availability = useRoomAvailability({ date, guestCount: guests, page: roomPage, pageSize: 50 });

  const data = availability.data?.date === date ? availability.data : undefined;
  const slots = data ? daySlots(data) : [];
  const inWindow = data ? isDateInWindow(date, data.bookingWindow) : true;
  const room = data?.items.find((item) => item.id === grid.selection.selection?.roomId);
  const range = grid.selection.selection && room ? selectionRange(grid.selection.selection, date, slots) : null;
  const window = range && inWindow && isRequestableWindow(date, range.startTime, range.endTime, now)
    ? { startTime: range.startTime, endTime: range.endTime } : null;
  const quote = useRoomSlot({ audience: 'guest', date, guestCount: guests, roomId: room?.id ?? 0, window });
  const price = window && !quote.isError ? quote.data?.room.estimate?.amount : undefined;
  const unavailable = range && (!window || quote.data === null);
  const gridRooms: GridRoom[] = (data?.items ?? []).map((item) => ({ ...item, blocks: [] }));

  const navigate = (nextDate: LocalDate, nextGuests: number) => router.replace(roomsHref(nextDate, nextGuests), { scroll: false });
  const errorKey = grid.selection.error ? `roomBookings.selection.errors.${grid.selection.error}` : returnedError && !grid.selection.anchor ? apiErrorKey(returnedError) : null;

  return (
    <div className={classes.page}>
      <div className={classes.pageHeading}>
        <Text component="h1" className={classes.pageTitle}>{t('roomBookings.guest.title')}</Text>
        <Button component={Link} href={guestLookupPath} variant="default" size="md" className={classes.headingAction}>{t('roomBookings.guest.lookupLink')}</Button>
      </div>
      <RoomDateControls
        date={date}
        range={data?.bookingWindow ?? null}
        guests={guests}
        maxGuests={Math.max(guests, data ? maxGuestCount(data.items) : guests)}
        size="guest"
        onDateChange={(value) => navigate(value, guests)}
        onGuestsChange={(value) => navigate(date, value)}
      />
      {availability.isError && !data ? (
        <div className={classes.stateBox} role="alert">
          <Text size="sm">{t('roomBookings.grid.error')}</Text>
          <Button variant="default" size="md" onClick={() => availability.refetch()}>{t('roomBookings.grid.retry')}</Button>
        </div>
      ) : !data ? (
        <div className={classes.stateBox}><Loader size="sm" aria-label={t('roomBookings.grid.loading')} /></div>
      ) : !inWindow ? (
        <div className={classes.stateBox} role="alert">
          <Text size="sm">{t('roomBookings.guest.outsideWindow', { first: formatLocalDate(data.bookingWindow.firstDate), last: formatLocalDate(data.bookingWindow.lastDate) })}</Text>
          <Button variant="default" size="md" onClick={() => navigate(data.bookingWindow.firstDate, guests)}>{t('roomBookings.guest.backToToday')}</Button>
        </div>
      ) : data.items.length === 0 ? (
        <div className={classes.stateBox}><Text size="sm">{t('roomBookings.grid.noRooms', { count: guests })}</Text></div>
      ) : (
        <>
          <RoomGrid
            variant="guest"
            date={date}
            hours={data}
            rooms={gridRooms}
            now={now}
            selection={grid.selection}
            label={t('roomBookings.grid.label', { date: formatLocalDate(date) })}
            onCellSelect={(cell, cells) => grid.select(cell, { cells })}
          />
          <RoomPageControls pagination={data.pagination} onPageChange={setRoomPage} />
          <RoomGridLegend variant="guest" />
        </>
      )}
      <SelectionSummary
        selection={range && room ? { ...range, room } : null}
        amount={price}
        pricePending={Boolean(window && quote.isPending)}
        retryPrice={window && quote.isError && <Button variant="subtle" size="compact-sm" onClick={() => void quote.refetch()}>{t('roomBookings.grid.retry')}</Button>}
        note={range && room && range.minutes < room.minimumDurationMinutes
          ? t('roomBookings.selection.minimumCharge', { duration: formatDuration(room.minimumDurationMinutes) }) : undefined}
        errorKey={unavailable ? 'roomBookings.selection.errors.RANGE_UNAVAILABLE' : quote.isError ? 'roomBookings.selection.priceError' : errorKey}
        actions={range && room ? (
          <>
            <Button variant="default" size="md" onClick={grid.clear}>{t('roomBookings.selection.clear')}</Button>
            {price === undefined ? <Button size="md" disabled>{t('roomBookings.selection.continue')}</Button> : <Button
              size="md"
              component={Link}
              href={`${guestRoomsPath}/${room.id}?${new URLSearchParams({ date, start: range.startTime, end: range.endTime, guests: String(guests) })}`}
            >
              {t('roomBookings.selection.continue')}
            </Button>}
          </>
        ) : null}
      />
    </div>
  );
}
