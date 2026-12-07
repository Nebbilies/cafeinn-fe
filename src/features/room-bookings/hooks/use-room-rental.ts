'use client';

import { useQuery } from '@tanstack/react-query';
import { checkoutPreviewQueryOptions, moveOptionsQueryOptions, roomRentalQueryOptions } from '../api/room-rentals.queries';

/** One rental for BH10 (in use, checked out or completed). */
export function useRoomRental(id: number | null) {
  return useQuery({ ...roomRentalQueryOptions(id ?? 0), enabled: id !== null });
}

/** Transfer targets, fetched only while the transfer dialog is open. */
export function useMoveOptions(id: number | null, open: boolean) {
  return useQuery({ ...moveOptionsQueryOptions(id ?? 0), enabled: id !== null && open });
}

/** Checkout preview, fetched only while the checkout dialog shows it (informative, D11). */
export function useCheckoutPreview(id: number | null, open: boolean) {
  return useQuery({ ...checkoutPreviewQueryOptions(id ?? 0), enabled: id !== null && open });
}
