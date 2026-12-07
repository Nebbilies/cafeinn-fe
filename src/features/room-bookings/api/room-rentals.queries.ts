import { queryOptions } from '@tanstack/react-query';
import { getCheckoutPreview, getMoveOptions, getRoomRental } from './staff-room-rentals.api.ts';

export const roomRentalKeys = {
  all: ['private', 'room-rentals'] as const,
  detail: (id: number) => [...roomRentalKeys.all, 'detail', id] as const,
  moveOptions: (id: number) => [...roomRentalKeys.all, 'move-options', id] as const,
  checkoutPreview: (id: number) => [...roomRentalKeys.all, 'checkout-preview', id] as const,
};

/** An in-use rental is refetched so that the server's `overstay` flag appears without user action. */
export const rentalDetailRefreshMs = 30_000;

export function roomRentalQueryOptions(id: number) {
  return queryOptions({
    queryKey: roomRentalKeys.detail(id),
    queryFn: ({ signal }) => getRoomRental(id, signal),
    staleTime: 15_000,
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === 'IN_USE' ? rentalDetailRefreshMs : false),
  });
}

// Move options and the checkout preview depend on the current time and room states: always
// fetch them fresh when their dialog opens, and drop them as soon as it closes.
const dialogCache = { staleTime: 0, gcTime: 0, retry: false } as const;

export function moveOptionsQueryOptions(id: number) {
  return queryOptions({ queryKey: roomRentalKeys.moveOptions(id), queryFn: ({ signal }) => getMoveOptions(id, signal), ...dialogCache });
}

/** The preview time is taken when it is fetched, so it is refreshed while the dialog stays open. */
export const checkoutPreviewRefreshMs = 30_000;

export function checkoutPreviewQueryOptions(id: number) {
  return queryOptions({
    queryKey: roomRentalKeys.checkoutPreview(id),
    queryFn: ({ signal }) => getCheckoutPreview(id, signal),
    ...dialogCache,
    refetchInterval: checkoutPreviewRefreshMs,
  });
}
