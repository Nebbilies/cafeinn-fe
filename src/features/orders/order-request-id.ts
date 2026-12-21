import { ApiError } from '../../shared/api/api-error.ts';
import type { NewOrderLine } from './schemas/order.schema.ts';
import type { PosContext } from './pos-view.ts';

/**
 * One request id per confirmed draft snapshot (BL-058). A confirmation after a lost answer (a network error)
 * with the same context and lines sends the same id, so the backend replays the first request instead of
 * creating a second round. A changed draft, a success or an answer from the server starts a new id.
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
    /** After a success or an answer from the server, the next confirmation is a new request. */
    settle(error?: unknown) {
      if (error === undefined || error instanceof ApiError) current = null;
    },
  };
}
