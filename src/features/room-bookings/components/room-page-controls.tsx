'use client';

import { Pagination } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { pageNavigation } from '../room-availability-view';
import classes from './room-booking.module.css';

type Props = {
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
  onPageChange: (page: number) => void;
};

/** Page controls under the availability grid; hidden while every room fits on one page (V2). */
export function RoomPageControls({ pagination, onPageChange }: Props) {
  const { t } = useTranslation();
  const navigation = pageNavigation(pagination);
  if (!navigation) return null;
  return (
    <nav className={classes.roomPages} aria-label={t('roomBookings.grid.pages')}>
      <Pagination value={navigation.page} total={navigation.total} onChange={onPageChange} size="sm" />
    </nav>
  );
}
