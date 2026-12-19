'use client';

import { ActionIcon, Group, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { addDays, isLocalDate, type BookingWindow, type LocalDate } from '../room-schedule';
import classes from './room-booking.module.css';

type RoomDateControlsProps = {
  date: LocalDate;
  /** Dates the control may move to; staff can browse any date, so they pass `null`. */
  range: BookingWindow | null;
  guests: number;
  maxGuests: number;
  size: 'guest' | 'staff';
  onDateChange: (date: LocalDate) => void;
  onGuestsChange: (guests: number) => void;
};

/** Previous/next day, date picker and guest stepper (KH07, BH08). */
export function RoomDateControls({ date, range, guests, maxGuests, size, onDateChange, onGuestsChange }: RoomDateControlsProps) {
  const { t } = useTranslation();
  const control = size === 'guest' ? 44 : 36;
  const previous = addDays(date, -1);
  const next = addDays(date, 1);
  const canGo = (target: LocalDate) => !range || (target >= range.firstDate && target <= range.lastDate);

  return (
    <div className={classes.controls}>
      <Group gap={8} wrap="nowrap">
        <ActionIcon variant="default" size={control} w={52} aria-label={t('roomBookings.controls.previousDay')} disabled={!canGo(previous)} onClick={() => onDateChange(previous)}>
          <CafeIcon name="chevron-left" />
        </ActionIcon>
        <TextInput
          type="date"
          className={classes.dateInput}
          size={size === 'guest' ? 'md' : 'sm'}
          aria-label={t('roomBookings.controls.date')}
          value={date}
          min={range?.firstDate}
          max={range?.lastDate}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (isLocalDate(value) && canGo(value)) onDateChange(value);
          }}
        />
        <ActionIcon variant="default" size={control} w={52} aria-label={t('roomBookings.controls.nextDay')} disabled={!canGo(next)} onClick={() => onDateChange(next)}>
          <CafeIcon name="chevron-right" />
        </ActionIcon>
      </Group>
      <Group gap={8} wrap="nowrap" className={classes.guestStepper}>
        <Text size="sm" className={classes.guestCount} aria-live="polite"><CafeIcon name="users" />{t('roomBookings.guests', { count: guests })}</Text>
        <ActionIcon variant="default" size={control} aria-label={t('roomBookings.controls.fewerGuests')} disabled={guests <= 1} onClick={() => onGuestsChange(guests - 1)}>
          <CafeIcon name="minus" />
        </ActionIcon>
        <ActionIcon variant="default" size={control} aria-label={t('roomBookings.controls.moreGuests')} disabled={guests >= maxGuests} onClick={() => onGuestsChange(guests + 1)}>
          <CafeIcon name="plus" />
        </ActionIcon>
      </Group>
    </div>
  );
}
