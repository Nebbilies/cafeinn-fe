'use client';

import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { estimateSelection, formatLocalDate, formatTimeRange, type LocalDate } from '../room-schedule';
import classes from './room-booking.module.css';

export type BookingSlot = {
  room: { id: number; code: string; name: string; capacity: number; hourlyRate: number; minimumDurationMinutes?: number };
  date: LocalDate;
  start: string;
  end: string;
  minutes: number;
  /** The server's price for exactly this range (V4); the client preview is only a fallback. */
  estimate?: { amount: number } | null;
};

/** Room title and date/time/estimate rows shared by KH08, KH09 and BH09. */
export function BookingSlotSummary({ slot, showCapacity = false }: { slot: BookingSlot; showCapacity?: boolean }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  // B10/D45: allowed, but billing uses the room minimum.
  const { amount, belowMinimum: short } = estimateSelection({ ...slot.room, estimate: slot.estimate }, slot.minutes);
  const rows: [string, string][] = [
    [t('roomBookings.fields.date'), formatLocalDate(slot.date)],
    [t('roomBookings.fields.time'), formatTimeRange(slot.start, slot.end)],
    ...(showCapacity ? [
      [t('roomBookings.fields.capacity'), t('roomBookings.fields.capacityValue', { count: slot.room.capacity })],
      [t('roomBookings.fields.referenceRate'), t('roomBookings.fields.perHour', { amount: formatMoney(slot.room.hourlyRate) })],
    ] as [string, string][] : []),
    [t('roomBookings.fields.estimate'), formatMoney(amount)],
  ];
  return (
    <>
      <div>
        <Text component="h2" fz="xl" fw={600}>{slot.room.name}</Text>
        <Text size="sm" c="dimmed">{slot.room.code}</Text>
      </div>
      <dl className={classes.fields}>
        {rows.map(([label, value], index) => (
          <div key={label} className={classes.field}>
            <dt className={classes.fieldLabel}>{index < 2 && <CafeIcon name={index === 0 ? 'calendar' : 'clock'} />}{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {short && <Text size="sm" className={classes.warning} role="status">{t('roomBookings.belowMinimumNotice', { minutes: slot.room.minimumDurationMinutes })}</Text>}
    </>
  );
}
