'use client';

import { useTranslation } from 'react-i18next';

/** "2 giờ", "30 phút", "1 giờ 30 phút" for a selected duration. */
export function useFormatDuration() {
  const { t } = useTranslation();
  return (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return t('roomBookings.duration.minutes', { count: rest });
    if (rest === 0) return t('roomBookings.duration.hours', { count: hours });
    return t('roomBookings.duration.hoursMinutes', { hours, minutes: rest });
  };
}
