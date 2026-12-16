'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { closeShiftMutation, openShiftMutation } from '../api/shifts.queries';

/** Opens the next shift and accepts the handover. The caller keeps one request id per user action. */
export function useOpenShift() {
  return useMutation(openShiftMutation(useQueryClient()));
}

/** Closes the open shift with the counted cash and the confirmed backlog. */
export function useCloseShift() {
  return useMutation(closeShiftMutation(useQueryClient()));
}
