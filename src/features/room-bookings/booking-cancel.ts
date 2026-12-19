/** The backend refuses a cancellation without a reason of 1 to 255 characters (B7). */
export const maxCancelReasonLength = 255;

/** Translation keys under `roomBookings.cancel.quickReasons`: the texts staff pick most often. */
export const quickCancelReasonKeys = ['customerCancelled', 'bookedByMistake'] as const;

/** The trimmed reason, or null when it is empty or too long. */
export function cancelReasonOf(value: string): string | null {
  const reason = value.trim();
  return reason.length >= 1 && reason.length <= maxCancelReasonLength ? reason : null;
}

/**
 * Where focus lands when the cancel dialog opens: the reason field when there is one, otherwise the
 * dialog's own first control. The button that cancels never takes it, so one Enter cannot cancel.
 */
export function cancelDialogInitialFocus(withReason: boolean): 'reason' | 'default' {
  return withReason ? 'reason' : 'default';
}
