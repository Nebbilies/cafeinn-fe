import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptedFor, closeEvidence, readPreviewChange } from '../src/features/shifts/live-shift-result.ts';
import { ApiError } from '../src/shared/api/api-error.ts';
import type { HandoverPreview } from '../src/features/shifts/schemas/shift-live.schema.ts';

test('handover and close evidence are bound to the requested shift', () => {
  const preview = {
    acceptedHandover: { receivingShiftId: 2 },
    previousReconciliation: { shift: { id: 1 }, countedCash: 0, difference: 0 },
  } as HandoverPreview;
  assert.equal(acceptedFor(preview, 2)?.receivingShiftId, 2);
  assert.equal(acceptedFor(preview, 1), null);
  assert.equal(closeEvidence(preview, 1)?.countedCash, 0);
  assert.equal(closeEvidence(preview, 2), null);
});

test('malformed preview conflict does not replace the active shift data', () => {
  const error = new ApiError(409, 'SHIFT_PREVIEW_CHANGED', { details: { operation: 'CLOSE', preview: { revision: 'bad' } } });
  assert.equal(readPreviewChange(error), null);
});
