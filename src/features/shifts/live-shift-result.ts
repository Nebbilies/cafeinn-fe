import { ApiError } from '../../shared/api/api-error.ts';
import { previewChange, type HandoverPreview, type LiveCloseResult } from './schemas/shift-live.schema.ts';

export function readPreviewChange(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== 'SHIFT_PREVIEW_CHANGED') return null;
  const envelope = error.details;
  if (!envelope || typeof envelope !== 'object' || !('details' in envelope)) return null;
  const parsed = previewChange.safeParse(envelope.details);
  return parsed.success ? parsed.data : null;
}

export function acceptedFor(preview: HandoverPreview | undefined, id: number | undefined) {
  const accepted = preview?.acceptedHandover;
  return accepted && accepted.receivingShiftId === id ? accepted : null;
}

export function closeEvidence(preview: HandoverPreview | undefined, id: number) {
  const result = preview?.previousReconciliation;
  if (!result || result.shift.id !== id || result.countedCash === null || result.difference === null) return null;
  return { ...result, countedCash: result.countedCash, difference: result.difference } satisfies Omit<LiveCloseResult, 'handover'> & {
    handover: LiveCloseResult['handover'] | null;
  };
}
