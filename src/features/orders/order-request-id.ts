import { ApiError } from '../../shared/api/api-error.ts';
import type { NewOrderLine } from './schemas/order.schema.ts';
import type { PosContext } from './pos-view.ts';

/**
 * One request id per confirmed draft snapshot (BL-058). If the response does not confirm whether
 * the write succeeded, reuse the id for the same context and lines so the backend can replay it.
 */
export function createRequestIdKeeper(newId: () => string = () => crypto.randomUUID()) {
  let current: { fingerprint: string; requestId: string } | null = null;
  return {
    /** The id to send for this snapshot. */
    take(context: PosContext, lines: readonly NewOrderLine[]): string {
      const fingerprint = JSON.stringify([context, lines]);
      if (current?.fingerprint !== fingerprint) current = { fingerprint, requestId: newId() };
      return current.requestId;
    },
    /** A success or a definitive rejection ends this attempt. */
    settle(error?: unknown) {
      if (error === undefined || (
        error instanceof ApiError && error.status >= 400 && error.status < 500
        && error.status !== 408 && error.status !== 429
      )) current = null;
    },
  };
}
