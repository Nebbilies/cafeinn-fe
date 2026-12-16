import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import { orderKeys } from '../../orders/index.ts';
import { paymentKeys, sessionScopedMutation } from '../../payments/index.ts';
import type { CloseShiftInput, OpenShiftInput } from '../schemas/shift.schema.ts';
import { ShiftError } from './shift-error.ts';
import { closeShift, getClosingPreview, getLatestClosedShift, getOpeningPreview, openShift } from './shifts.api.ts';

const all = ['private', 'cashier-shifts'] as const;

export const shiftKeys = {
  /** Also the prefix of the current shift, whose query belongs to the orders feature. */
  all,
  openingPreview: [...all, 'opening-preview'] as const,
  closingPreview: (shiftId: number) => [...all, 'closing-preview', shiftId] as const,
  latestClosed: [...all, 'latest-closed'] as const,
};

/** The handover as it is when BH01 opens; confirming accepts that backlog. */
export function openingPreviewQueryOptions() {
  return queryOptions({ queryKey: shiftKeys.openingPreview, queryFn: ({ signal }) => getOpeningPreview(signal), staleTime: 0, retry: false });
}

/** Sales go on while the drawer is counted, so BH11 follows the server; typed values stay in the form. */
export function closingPreviewQueryOptions(shiftId: number) {
  return queryOptions({
    queryKey: shiftKeys.closingPreview(shiftId), queryFn: ({ signal }) => getClosingPreview(signal), staleTime: 0, retry: false, refetchInterval: 15_000,
  });
}

export function latestClosedShiftQueryOptions() {
  return queryOptions({ queryKey: shiftKeys.latestClosed, queryFn: ({ signal }) => getLatestClosedShift(signal), staleTime: 60_000 });
}

const knownErrorCodes = new Set([
  'SHIFT_NOT_OPEN', 'SHIFT_ALREADY_OPEN', 'SHIFT_HANDOVER_CHANGED', 'SHIFT_ALREADY_CLOSED', 'SHIFT_TOTALS_CHANGED', 'BACKLOG_NOT_CONFIRMED',
  'SHIFT_CLOSE_FAILED', 'EXPLANATION_REQUIRED', 'VALIDATION_ERROR', 'FORBIDDEN',
]);

/** Every error code that has its own message (the i18n test checks both languages). */
export const shiftErrorCodes: readonly string[] = [...knownErrorCodes];

/** Key in the `shifts` namespace for a shift error; unknown codes get the generic text. */
export function shiftErrorKey(error: unknown): string {
  return error instanceof ApiError && knownErrorCodes.has(error.code) ? `apiErrors.${error.code}` : 'apiErrors.generic';
}

/**
 * A shift change moves every gate: the current shift, the previews and BH05's blockers. Not awaited.
 * The previews are only marked stale: one of them no longer applies, and reading it would fail.
 */
function refreshAfterShift(client: QueryClient) {
  void client.invalidateQueries({ queryKey: shiftKeys.all, refetchType: 'none' });
  void client.invalidateQueries({ queryKey: orderKeys.shift });
  void client.invalidateQueries({ queryKey: shiftKeys.latestClosed });
  void client.invalidateQueries({ queryKey: paymentKeys.all });
}

const changedElsewhere = new Set(['SHIFT_ALREADY_OPEN', 'SHIFT_HANDOVER_CHANGED', 'SHIFT_ALREADY_CLOSED', 'SHIFT_NOT_OPEN']);

/** The situation the server sends with a refusal goes straight to the screen (S4, S8, S10). */
function refreshAfterError(client: QueryClient, error: unknown) {
  if (!(error instanceof ShiftError)) return;
  if (error.current) client.setQueryData(orderKeys.shift, { shift: error.current });
  if (changedElsewhere.has(error.code)) refreshAfterShift(client);
  if (error.openingPreview) client.setQueryData(shiftKeys.openingPreview, error.openingPreview);
  if (error.closingPreview) client.setQueryData(shiftKeys.closingPreview(error.closingPreview.shift.id), error.closingPreview);
}

/** POST /cashier-shifts. No optimistic update and no automatic retry, like every money action. */
export function openShiftMutation(client: QueryClient) {
  return sessionScopedMutation(client, {
    mutationFn: (input: OpenShiftInput) => openShift(input),
    onSuccess: (opened) => {
      client.setQueryData(orderKeys.shift, opened);
      refreshAfterShift(client);
    },
    onError: (error) => refreshAfterError(client, error),
  });
}

/** POST /cashier-shifts/:id/closure. */
export function closeShiftMutation(client: QueryClient) {
  return sessionScopedMutation(client, {
    mutationFn: ({ shiftId, ...body }: CloseShiftInput & { shiftId: number }) => closeShift(shiftId, body),
    onSuccess: (shift) => {
      client.setQueryData(shiftKeys.latestClosed, { shift });
      client.setQueryData(orderKeys.shift, { shift: null });
      refreshAfterShift(client);
    },
    onError: (error) => refreshAfterError(client, error),
  });
}
