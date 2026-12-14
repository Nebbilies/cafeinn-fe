import { parsePositiveId } from '../../shared/utils/url-id.ts';
import { vietnamClock } from './order-time.ts';
import type { OrderItem } from './schemas/order.schema.ts';
import type { PreparationOrderSummary } from './schemas/preparation.schema.ts';

// Pure view model for the preparation queue (BH04). Times come from the server (R17); the screen
// only counts the elapsed time locally between refreshes.

const pad = (value: number) => String(value).padStart(2, '0');

/** "05:20", or "1:05:20" past an hour. A send time ahead of the device clock counts as 00:00. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${pad(minutes)}:${pad(seconds % 60)}`;
}

/** Advance the latest server time by the elapsed time on the device. */
export function preparationClockTime(now: number, receivedAt: number, serverTime?: string) {
  if (!serverTime || receivedAt <= 0) return now;
  return Date.parse(serverTime) + Math.max(0, now - receivedAt);
}

export type WaitView = { elapsed: string; deadline: string; sentAt: string; overdue: boolean };

/** R17: the wait of the oldest pending line; overdue from the deadline on. Null when nothing waits. */
export function waitView({ oldestPendingAt, deadlineAt, now }: { oldestPendingAt: string | null; deadlineAt: string | null; now: number }): WaitView | null {
  if (oldestPendingAt === null || deadlineAt === null) return null;
  return {
    elapsed: formatElapsed(now - Date.parse(oldestPendingAt)),
    deadline: vietnamClock(deadlineAt),
    sentAt: vietnamClock(oldestPendingAt, true),
    overdue: now >= Date.parse(deadlineAt),
  };
}

/** "Gọi 3 · Đã làm 1 · Hủy 0 · Còn 2" (D9). */
export function lineProgress(item: Pick<OrderItem, 'quantity' | 'preparedQuantity' | 'cancelledQuantity' | 'remainingQuantity'>) {
  return { ordered: item.quantity, prepared: item.preparedQuantity, cancelled: item.cancelledQuantity, remaining: item.remainingQuantity };
}

/** Choices of "Chọn số lượng": 1 … remaining (R13). */
export function prepareQuantityOptions(item: Pick<OrderItem, 'remainingQuantity'>): number[] {
  return Array.from({ length: Math.max(0, item.remainingQuantity) }, (_, index) => index + 1);
}

/** "Bàn B01", "P02 · Phòng Lá", "Mang đi". */
export function preparationLocationView(item: Pick<PreparationOrderSummary, 'serviceType' | 'location'>): { key: string; values: Record<string, string> } {
  if (item.location !== null && item.serviceType === 'DINE_IN') return { key: 'orders.location.table', values: { code: item.location } };
  if (item.location !== null && item.serviceType === 'STUDY_ROOM') return { key: 'orders.location.roomText', values: { label: item.location } };
  return { key: `orders.location.${item.serviceType}`, values: {} };
}

/** The selected order in `?order=<id>`. */
export function selectedOrderFromUrl(params: { get(name: string): string | null }): number | null {
  return parsePositiveId(params.get('order'));
}
