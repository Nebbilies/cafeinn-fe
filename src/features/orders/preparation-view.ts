import { parsePositiveId } from '../../shared/utils/url-id.ts';
import { vietnamClock } from './order-time.ts';
import type { OrderItem } from './schemas/order.schema.ts';
import type { PreparationOrderSummary, PrepareRequest } from './schemas/preparation.schema.ts';

// Pure view model for the preparation queue (BH04). Times come from the server (R17); the screen
// only counts the elapsed time locally between refreshes.

/** Advance the latest server time by the elapsed time on the device. */
export function preparationClockTime(now: number, receivedAt: number, serverTime?: string) {
  if (!serverTime || receivedAt <= 0) return now;
  return Date.parse(serverTime) + Math.max(0, now - receivedAt);
}

export type WaitView = { elapsedMinutes: number; overdueMinutes: number; deadline: string; overdue: boolean };

/** R17: the wait of the oldest pending line; overdue from the deadline on. Null when nothing waits. */
export function waitView({ oldestPendingAt, deadlineAt, now }: { oldestPendingAt: string | null; deadlineAt: string | null; now: number }): WaitView | null {
  if (oldestPendingAt === null || deadlineAt === null) return null;
  const deadlineMs = Date.parse(deadlineAt);
  return {
    elapsedMinutes: Math.max(0, Math.floor((now - Date.parse(oldestPendingAt)) / 60_000)),
    overdueMinutes: Math.max(0, Math.floor((now - deadlineMs) / 60_000)),
    deadline: vietnamClock(deadlineAt),
    overdue: now >= deadlineMs,
  };
}

/** Choices of "Chọn số lượng": 1 … remaining (R13). */
export function prepareQuantityOptions(item: Pick<OrderItem, 'remainingQuantity'>): number[] {
  return Array.from({ length: Math.max(0, item.remainingQuantity) }, (_, index) => index + 1);
}

/** The live API caps explicit line writes at 100 lines per operation. */
export const maxPreparationLinesPerRequest = 100;

/** Mark only the quantities shown when the employee clicks, so later rounds stay pending. */
export function pendingPreparationLines(items: readonly Pick<OrderItem, 'id' | 'remainingQuantity'>[]): PrepareRequest['lines'] {
  return items
    .filter((item) => item.remainingQuantity > 0)
    .map((item) => ({ orderItemId: item.id, quantity: item.remainingQuantity }));
}

/** Room codes and names arrive in a single location field. */
export function preparationLocationView(item: Pick<PreparationOrderSummary, 'serviceType' | 'location'>): { key: string; values: Record<string, string>; roomCode?: string } {
  if (item.location !== null && item.serviceType === 'DINE_IN') return { key: 'orders.location.table', values: { code: item.location } };
  if (item.location !== null && item.serviceType === 'STUDY_ROOM') {
    const separator = ' · ';
    const splitAt = item.location.indexOf(separator);
    if (splitAt > 0 && splitAt + separator.length < item.location.length) {
      return {
        key: 'orders.location.roomText',
        values: { label: item.location.slice(splitAt + separator.length) },
        roomCode: item.location.slice(0, splitAt),
      };
    }
    return { key: 'orders.location.roomText', values: { label: item.location } };
  }
  return { key: `orders.location.${item.serviceType}`, values: {} };
}

/** The selected order in `?order=<id>`. */
export function selectedOrderFromUrl(params: { get(name: string): string | null }): number | null {
  return parsePositiveId(params.get('order'));
}
